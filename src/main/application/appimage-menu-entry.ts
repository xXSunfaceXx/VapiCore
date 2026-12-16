import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { readLocalLinuxBuild, readUpdateRelease } from "./update-release";
import { resolveRuntimeUpdateTarget, type UpdateRuntimeInput } from "./update-runtime";

const failure = () => new Error("Cannot install the VapiCore applications menu entry.");

// A fixed Exec keeps user-selected program paths out of the desktop command line.
function linkExecutable(filename: string, target: string) {
  const previous = fs.lstatSync(filename, { throwIfNoEntry: false });
  if (!previous) return fs.symlinkSync(target, filename);
  if (!previous.isSymbolicLink() || previous.uid !== process.getuid?.()) throw failure();
  if (fs.readlinkSync(filename) === target) return;
  const temporary = path.join(path.dirname(filename), `.link-${randomUUID()}`);
  fs.symlinkSync(target, temporary);
  try {
    fs.renameSync(temporary, filename);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

function desktopPath(value: string) {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll(" ", "\\s")
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\r")
    .replaceAll("\t", "\\t");
}

function entryState(filename: string, header: string) {
  const stat = fs.lstatSync(filename, { throwIfNoEntry: false });
  if (!stat) return "missing";
  if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid?.() || stat.size > 64 * 1024)
    return "blocked";
  const fd = fs.openSync(filename, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const buffer = Buffer.alloc(Buffer.byteLength(header));
    return fs.readSync(fd, buffer) === buffer.length && buffer.toString() === header
      ? "installed"
      : "blocked";
  } finally {
    fs.closeSync(fd);
  }
}

function checkDirectory(stat: fs.Stats) {
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o022) !== 0) throw failure();
}

function childDirectory(root: string, name: string) {
  const directory = path.join(root, name);
  fs.mkdirSync(directory, { recursive: true, mode: 0o755 });
  checkDirectory(fs.lstatSync(directory));
  return directory;
}

// link() creates a new name exclusively. rename() replaces only an entry we previously created.
function publish(filename: string, data: string | Buffer, replace: boolean) {
  const temporary = path.join(path.dirname(filename), `.vapicore-${randomUUID()}.tmp`);
  const fd = fs.openSync(temporary, "wx", 0o644);
  try {
    fs.writeFileSync(fd, data);
    if (replace) fs.renameSync(temporary, filename);
    else fs.linkSync(temporary, filename);
  } finally {
    fs.closeSync(fd);
    fs.rmSync(temporary, { force: true });
  }
}

export function createAppImageMenuEntry(input: UpdateRuntimeInput, home: string, iconSource: string) {
  if (input.platform !== "linux" || input.storeBuild) return undefined;
  if (!input.isPackaged || input.defaultApp)
    return {
      state: () => "appimage-required" as const,
      write(): never {
        throw failure();
      }
    };
  if (input.flatpak || input.environment.FLATPAK_ID) return undefined;
  const format = input.environment.APPIMAGE ? "appimage" : "tar";
  const suffix = format === "appimage" ? "AppImage" : "Tar";
  const desktopId = `xyz.vapicore.VapiCore.${suffix}`;
  const header = `[Desktop Entry]\nX-VapiCore-${suffix}-Menu=1\n`;
  const linkName = format === "appimage" ? "VapiCore.AppImage" : "VapiCore";
  const dataHome = input.environment.XDG_DATA_HOME;
  const root = dataHome && path.isAbsolute(dataHome) ? dataHome : path.join(home, ".local", "share");
  const filename = path.join(root, "applications", `${desktopId}.desktop`);
  const installedProgram = () => {
    const release =
      readUpdateRelease(input.resourcesDirectory) ?? readLocalLinuxBuild(input.resourcesDirectory, format);
    if (!release && format === "appimage") throw failure();
    if (release?.build.format !== format) return undefined;
    resolveRuntimeUpdateTarget(input, release);
    const program = format === "appimage" ? input.environment.APPIMAGE : input.executablePath;
    if (!program) throw failure();
    return fs.realpathSync(program);
  };
  return {
    state() {
      try {
        if (!installedProgram()) return undefined;
        return entryState(filename, header);
      } catch {
        return "blocked" as const;
      }
    },
    write() {
      const program = installedProgram();
      if (!program) throw failure();
      const png = fs.readFileSync(iconSource);
      const digest = createHash("sha256").update(png).digest("hex");
      const icon = `${desktopId}-${digest}`;
      fs.mkdirSync(root, { recursive: true, mode: 0o700 });
      checkDirectory(fs.statSync(root));
      childDirectory(root, "applications");
      const previous = entryState(filename, header);
      if (previous === "blocked") throw failure();
      const iconDirectory = ["icons", "hicolor", "512x512", "apps"].reduce(childDirectory, root);
      const iconFile = path.join(iconDirectory, icon + ".png");
      const existing = fs.lstatSync(iconFile, { throwIfNoEntry: false });
      if (!existing) publish(iconFile, png, false);
      else if (!existing.isFile() || existing.size !== png.length || !fs.readFileSync(iconFile).equals(png))
        throw failure();
      const launcher = childDirectory(root, desktopId);
      linkExecutable(path.join(launcher, linkName), program);
      const contents = `${header}Type=Application\nName=VapiCore\nPath=${desktopPath(launcher)}\nExec=/usr/bin/env -- ./${linkName}\nIcon=${icon}\nStartupWMClass=${desktopId}\nTerminal=false\nCategories=Utility;\n`;
      publish(filename, contents, previous === "installed");
      return true as const;
    }
  };
}

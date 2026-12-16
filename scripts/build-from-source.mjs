import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { ensurePrerequisites } from "./build-prerequisites.mjs";
import { sparkleDistribution } from "./build-macos-helper.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
const { version } = require("../package.json");

function run(program, args) {
  const result = spawnSync(program, args, { cwd: root, stdio: "inherit", shell: false });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("Build step failed: " + args[0]);
}

export function prepareSparkle(cache, download = run) {
  fs.mkdirSync(cache, { recursive: true });
  const { url, sha256, size, version } = sparkleDistribution;
  const target = path.join(cache, "Sparkle-" + version + ".tar.xz");
  const verify = (file) => {
    const stat = fs.lstatSync(file);
    if (
      !stat.isFile() ||
      stat.size !== size ||
      createHash("sha256").update(fs.readFileSync(file)).digest("hex") !== sha256
    )
      throw new Error("Invalid Sparkle distribution. Check " + target);
  };
  if (fs.lstatSync(target, { throwIfNoEntry: false })) return verify(target);
  const temp = fs.mkdtempSync(path.join(cache, ".sparkle-"));
  try {
    const archive = path.join(temp, "download");
    download("/usr/bin/curl", [
      "--disable",
      "--proto",
      "=https",
      "--proto-redir",
      "=https",
      "-fsSL",
      "--max-filesize",
      String(size),
      "--max-time",
      "300",
      "--output",
      archive,
      url
    ]);
    verify(archive);
    fs.copyFileSync(archive, target, fs.constants.COPYFILE_EXCL);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

function flatpakWorkspace() {
  const cache = path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache"), "vapicore-build");
  fs.mkdirSync(cache, { recursive: true });
  return fs.realpathSync(cache);
}

function setupFlatpak(work) {
  process.env.TMPDIR = work;
  const installed = process.env.PATH.split(path.delimiter).some((item) => {
    if (!path.isAbsolute(item)) return false;
    try {
      fs.accessSync(path.join(item, "flatpak-builder"), fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
  if (installed) return;
  const launcher = path.join(work, "flatpak-builder");
  fs.copyFileSync(path.join(root, "scripts/flatpak-builder.sh"), launcher, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(launcher, 0o700);
  process.env.PATH = work + path.delimiter + process.env.PATH;
  process.env.VAPICORE_BUILD_CACHE = path.dirname(work);
  process.env.FLATPAK_USER_DIR ||= path.join(
    process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local/share"),
    "flatpak"
  );
}

export function localTarget(format, platform = process.platform) {
  if (format === "portable") {
    if (platform === "win32") return { format: "nsis", unpacked: true };
    if (platform === "linux") return { format: "appimage", unpacked: false };
    throw new Error("No portable ZIP for this operating system.");
  }
  return { format, unpacked: false };
}

const extensions = { appimage: ".AppImage", flatpak: ".flatpak", tar: ".tar.gz", nsis: ".exe", dmg: ".dmg" };
export function selectArtifact({ artifacts, directory }, format) {
  const selected = artifacts.filter(
    (file) => path.dirname(file) === directory && file.endsWith(extensions[format])
  );
  if (selected.length !== 1 || !fs.lstatSync(selected[0]).isFile() || !fs.statSync(selected[0]).size)
    throw new Error("Expected one complete " + format + " file.");
  return selected[0];
}

async function packageBuild(format, work, destination) {
  const { packageLocalDesktop } = await import("./local-desktop-package.mjs");
  const target = localTarget(format);
  const result = await packageLocalDesktop({ ...target, output: path.join(work, "package") });
  const source = target.unpacked
    ? path.join(result.directory, "win-unpacked")
    : selectArtifact(result, target.format);
  if (format === "portable") {
    const { createPortablePackage } = await import("./portable-archive.mjs");
    const { stagePortablePackage } = require("../dist/core/portable-package.cjs");
    const options = { source, destination, version, target: process.platform + "-" + process.arch };
    return (await createPortablePackage(options, stagePortablePackage)).archive;
  }
  fs.mkdirSync(destination, { mode: 0o700 });
  const file = path.join(destination, path.basename(source));
  fs.copyFileSync(source, file, fs.constants.COPYFILE_EXCL);
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  fs.writeFileSync(file + ".sha256", hash.digest("hex") + "  " + path.basename(file) + "\n", { flag: "wx" });
  return file;
}

async function main(args) {
  if (args.length > 1 || !process.env.npm_execpath)
    throw new Error("Usage: npm run build:local -- <format>. See BUILDING.md.");
  const { format, env } = await ensurePrerequisites({ format: args[0] });
  Object.assign(process.env, env);
  console.log("Building VapiCore locally. No publication or official update configuration.");
  run(process.execPath, [path.join(root, "node_modules/electron/install.js")]);
  if (process.platform === "darwin") prepareSparkle(path.join(root, "node_modules/.cache/vapicore"));
  run(process.execPath, [path.join(root, "node_modules/typescript/bin/tsc"), "-p", "tsconfig.build.json"]);
  run(process.execPath, [process.env.npm_execpath, "run", "build:bundle"]);
  const cache = format === "flatpak" ? flatpakWorkspace() : fs.realpathSync(os.tmpdir());
  const work = fs.mkdtempSync(path.join(cache, "vapicore-build-"));
  try {
    if (format === "flatpak") setupFlatpak(work);
    const out = path.join(root, "out");
    fs.mkdirSync(out, { recursive: true });
    const destination = fs.mkdtempSync(path.join(out, "." + format + "-"));
    try {
      const file = await packageBuild(format, work, path.join(destination, "result"));
      const final = path.join(out, path.basename(destination).slice(1));
      fs.renameSync(path.dirname(file), final);
      console.log("Local package and SHA-256 checksum\n" + path.join(final, path.basename(file)));
    } finally {
      fs.rmSync(destination, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

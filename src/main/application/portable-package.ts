import nodeFs, { type Stats } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { verifyPortableExecutable } from "./portable-executable";
import { portableInstructions } from "./portable-instructions";
import {
  PORTABLE_LAYOUT_MARKER,
  portableDirectoryNames,
  portableLayoutMarker,
  type PortableTarget
} from "../../shared/portable-layout";

const fs: typeof nodeFs = process.versions.electron ? createRequire(process.execPath)("original-fs") : nodeFs;
const maximumFileBytes = 0xffffffff;
const forbiddenDirectory =
  /^(?:\.git|\.ssh|\.aws|\.codex|\.agents|profile|runtime|VapiCore2?_Data(?:-Profile)?)$/i;
const forbiddenFile =
  /(?:\.(?:db|sqlite|sqlite3)(?:-(?:wal|shm|journal))?|\.(?:key|pem|p12|pfx|log)|\.env(?:\..*)?)$/i;
const privateName = /^(?:id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?|authorized_keys|known_hosts|config-win.*)$/i;
const windowsRootFiles = new Set([
  "VapiCore.exe",
  "LICENSE",
  "LICENSE.electron.txt",
  "LICENSES.chromium.html",
  "version",
  "chrome_100_percent.pak",
  "chrome_200_percent.pak",
  "d3dcompiler_47.dll",
  "ffmpeg.dll",
  "icudtl.dat",
  "libEGL.dll",
  "libGLESv2.dll",
  "resources.pak",
  "snapshot_blob.bin",
  "v8_context_snapshot.bin",
  "vk_swiftshader.dll",
  "vk_swiftshader_icd.json",
  "vulkan-1.dll",
  "dxcompiler.dll",
  "dxil.dll"
]);
const safeName = (name: string) =>
  !/[<>:"/\\|?*]/.test(name) &&
  Array.from(name).every((character) => character.charCodeAt(0) >= 32) &&
  !/[. ]$/.test(name) &&
  !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name);

const regular = (filename: string) => {
  const stat = fs.lstatSync(filename);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > maximumFileBytes)
    throw new Error("Portable input must contain regular, unlinked files below 4 GiB.");
  return stat;
};
const collect = (directory: string, relative = "", installed = false): string[] => {
  const result: string[] = [];
  const names = new Set<string>();
  for (const name of fs.readdirSync(path.join(directory, relative)).sort()) {
    const normalized = name.normalize("NFC").toLowerCase();
    if (!safeName(name) || names.has(normalized))
      throw new Error("Portable input contains ambiguous or nonportable names.");
    names.add(normalized);
    const entry = path.join(relative, name);
    const filename = path.join(directory, entry);
    const stat = fs.lstatSync(filename);
    if (!relative && stat.isDirectory() && !["resources", "locales", "swiftshader"].includes(name))
      throw new Error("Windows input contains a directory outside the release layout.");
    if (
      stat.isSymbolicLink() ||
      forbiddenDirectory.test(name) ||
      forbiddenFile.test(name) ||
      privateName.test(name) ||
      (name === PORTABLE_LAYOUT_MARKER && (!installed || Boolean(relative))) ||
      name === ".vapicore-portable" ||
      /^vapicore2?\.profile(?:-selection)?\.json$/i.test(name)
    )
      throw new Error("Portable input contains private data, links, or an existing portable layout.");
    if (stat.isDirectory()) result.push(...collect(directory, entry, installed));
    else {
      if (
        !relative &&
        !windowsRootFiles.has(name) &&
        !(installed && [PORTABLE_LAYOUT_MARKER, "LIESMICH-README.txt"].includes(name))
      )
        throw new Error("Windows input contains a file outside the release layout.");
      regular(filename);
      result.push(entry);
    }
  }
  return result;
};
export const portableProgramFiles = (directory: string) => collect(directory, "", true);
const inside = (parent: string, child: string) => {
  const relative = path.relative(parent, child);
  return (
    !relative || (relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative))
  );
};

export const stagePortablePackage = (options: {
  source: string;
  destination: string;
  target: PortableTarget;
}) => {
  if (!Object.hasOwn(portableDirectoryNames, options.target)) throw new Error("Unsupported portable target.");
  const source = path.resolve(options.source);
  const destination = path.resolve(options.destination);
  const sourceStat = fs.lstatSync(source);
  if (sourceStat.isSymbolicLink()) throw new Error("Portable source must not be a link.");
  const sourceRoot = fs.realpathSync(source);
  const destinationParent = fs.realpathSync(path.dirname(destination));
  const output = path.join(destinationParent, path.basename(destination));
  if (inside(sourceRoot, output) || inside(output, sourceRoot))
    throw new Error("Source and destination must be separate.");
  const linux = options.target.startsWith("linux-");
  if (linux) {
    regular(sourceRoot);
    if (!sourceRoot.endsWith(".AppImage")) throw new Error("Linux portable input must be a built AppImage.");
    verifyPortableExecutable(sourceRoot, options.target);
  } else {
    if (!sourceStat.isDirectory()) throw new Error("Windows input must be an unpacked release directory.");
    regular(path.join(sourceRoot, "VapiCore.exe"));
    regular(path.join(sourceRoot, "resources", "app.asar"));
    verifyPortableExecutable(path.join(sourceRoot, "VapiCore.exe"), options.target);
  }
  const files = linux ? ["VapiCore.AppImage"] : collect(sourceRoot);
  fs.mkdirSync(output, { mode: 0o700 });
  const outputIdentity = fs.lstatSync(output);
  try {
    const programDirectory = path.join(output, "VapiCore", portableDirectoryNames[options.target]);
    fs.mkdirSync(programDirectory, { recursive: true, mode: 0o755 });
    let totalBytes = 0;
    const entries: Array<{ path: string; stat: Stats; mode: number }> = [];
    for (const relative of files) {
      const original = linux ? sourceRoot : path.join(sourceRoot, relative);
      const before = regular(original);
      const target = path.join(programDirectory, relative);
      fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o755 });
      fs.copyFileSync(original, target, fs.constants.COPYFILE_EXCL);
      if (
        !linux &&
        path.dirname(relative) === path.join("resources", "app.asar.unpacked", "dist", "security") &&
        /\.(exe|dll)$/i.test(relative)
      )
        verifyPortableExecutable(target, options.target);
      const after = regular(original);
      if (
        before.dev !== after.dev ||
        before.ino !== after.ino ||
        before.size !== after.size ||
        before.mtimeMs !== after.mtimeMs ||
        before.ctimeMs !== after.ctimeMs
      )
        throw new Error("Portable input changed while copying.");
      if (linux) fs.chmodSync(target, 0o755);
      entries.push({
        path: path.relative(output, target).split(path.sep).join("/"),
        stat: regular(target),
        mode: linux ? 0o100755 : 0o100644
      });
      totalBytes += after.size;
    }
    fs.writeFileSync(
      path.join(programDirectory, PORTABLE_LAYOUT_MARKER),
      JSON.stringify(portableLayoutMarker(options.target)) + "\n",
      { flag: "wx", mode: 0o644 }
    );
    const marker = path.join(programDirectory, PORTABLE_LAYOUT_MARKER);
    entries.push({
      path: path.relative(output, marker).split(path.sep).join("/"),
      stat: regular(marker),
      mode: 0o100644
    });
    const instructions = path.join(programDirectory, "LIESMICH-README.txt");
    fs.writeFileSync(instructions, portableInstructions(options.target), { flag: "wx", mode: 0o644 });
    entries.push({
      path: path.relative(output, instructions).split(path.sep).join("/"),
      stat: regular(instructions),
      mode: 0o100644
    });
    return { directory: output, programDirectory, fileCount: entries.length, totalBytes, entries };
  } catch (error) {
    const current = fs.lstatSync(output, { throwIfNoEntry: false });
    if (current?.isDirectory() && current.dev === outputIdentity.dev && current.ino === outputIdentity.ino)
      fs.rmSync(output, { recursive: true });
    throw error;
  }
};

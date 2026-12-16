import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

const digest = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const binary = (platform, name) => (platform === "win32" ? name + ".exe" : name);
const librarySuffix = { win32: /\.dll$/i, darwin: /\.dylib$/, linux: /\.so(?:\.\d+)*$/ };

// Inspect only files in the staged directory. Never execute binaries from a portable ZIP input.
function inventory(directory, platform, includeDialog) {
  const files = {};
  const helper = binary(platform, "vapicore-fido");
  const dialog = binary(platform, "pinentry");
  for (const name of fs.readdirSync(directory).sort()) {
    if (name !== helper && !(includeDialog && name === dialog) && !librarySuffix[platform].test(name))
      continue;
    const file = path.join(directory, name);
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || !stat.size || stat.size > 128 * 1024 * 1024)
      throw new Error("Invalid FIDO2 runtime file.");
    files[name] = digest(file);
  }
  const libraries = Object.keys(files);
  if (
    !files[helper] ||
    (includeDialog && !files[dialog]) ||
    !["libfido2", "libcrypto"].every((prefix) =>
      libraries.some((name) => name.toLowerCase().startsWith(prefix))
    )
  )
    throw new Error("Incomplete FIDO2 runtime. Rebuild with the native SDKs.");
  return files;
}

export function writeFidoCapability(directory, { platform, arch }, includeDialog = false) {
  const files = inventory(directory, platform, includeDialog);
  fs.writeFileSync(
    path.join(directory, "capability.json"),
    JSON.stringify({ version: 2, available: true, platform, arch, files }) + "\n"
  );
}

export function verifyFidoRuntime(directory, { platform, arch }, includeDialog = false) {
  const marker = path.join(directory, "capability.json");
  const stat = fs.lstatSync(marker, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.size > 65536) throw new Error("Missing or invalid FIDO2 capability marker.");
  const capability = JSON.parse(fs.readFileSync(marker, "utf8"));
  if (
    capability?.version !== 2 ||
    capability.available !== true ||
    capability.platform !== platform ||
    capability.arch !== arch
  )
    throw new Error("FIDO2 helper unavailable or incompatible. Rebuild with the native SDKs.");
  const files = inventory(directory, platform, includeDialog);
  if (!includeDialog && capability.files) delete capability.files[binary(platform, "pinentry")];
  if (!isDeepStrictEqual(files, capability.files))
    throw new Error("FIDO2 runtime differs from the verified build.");
}

// Only for trusted local build output on the native packaging host.
export function probeFidoRuntime(directory) {
  const probe = spawnSync(path.join(directory, binary(process.platform, "vapicore-fido")), ["--probe"], {
    encoding: "utf8",
    timeout: 5000,
    maxBuffer: 4096
  });
  if (probe.status !== 0 || probe.stdout?.trim() !== '{"version":2}')
    throw new Error("FIDO2 helper failed its runtime probe.");
}

export const macDependencies = (listing) =>
  listing
    .split("\n")
    .slice(1)
    .map((line) => line.trim().split(" (compatibility version ")[0])
    .filter(Boolean);
export const windowsDependencies = (listing) =>
  [...listing.matchAll(/^\s*DLL Name:\s*(\S+)\s*$/gm)].map((match) => match[1]);
const systemWindows =
  /^(?:api-ms-|ext-ms-|(?:advapi32|bcrypt|cfgmgr32|comctl32|comdlg32|crypt32|dwmapi|dnsapi|gdi32|gdiplus|hid|imm32|iphlpapi|kernel32|msimg32|msvcrt|ncrypt|normaliz|ntdll|ole32|oleaut32|secur32|setupapi|shell32|shlwapi|ucrtbase|user32|uxtheme|winmm|ws2_32|wsock32)\.dll$|winspool\.drv$)/i;
export const windowsRuntimeDependencies = (listing) =>
  windowsDependencies(listing).filter((name) => !systemWindows.test(name));

export function bundleFidoRuntime(executable, directories, platform = process.platform) {
  const directory = path.dirname(executable);
  const run = (program, args) => {
    // objdump -p includes OpenSSL's export and unwind tables as well as its imports.
    const result = spawnSync(program, args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
    if (result.error || result.status !== 0)
      throw new Error(
        `Could not inspect FIDO2 dependencies with ${program}: ${result.error?.code ?? result.status}`
      );
    return result.stdout;
  };
  const originals = new Map();
  const copy = (source, name) => {
    if (path.basename(name) !== name) throw new Error("Invalid native library name.");
    const target = path.join(directory, name);
    const sourceDigest = digest(source);
    if (originals.has(name)) {
      if (originals.get(name) !== sourceDigest) throw new Error("Conflicting native library names.");
      return target;
    }
    if (fs.existsSync(target) && digest(target) !== sourceDigest)
      throw new Error("Conflicting native library names.");
    if (!fs.existsSync(target)) fs.copyFileSync(fs.realpathSync(source), target);
    originals.set(name, sourceDigest);
    return target;
  };
  const find = (name) => {
    const found = directories.map((entry) => path.join(entry, name)).find((entry) => fs.existsSync(entry));
    if (!found) throw new Error("FIDO2 dependency is not available: " + name);
    if (platform === "win32" && process.env.SystemRoot) {
      const relative = path.relative(fs.realpathSync(process.env.SystemRoot), fs.realpathSync(found));
      if (!relative.startsWith(".." + path.sep) && !path.isAbsolute(relative))
        throw new Error("Refusing to package a Windows system library: " + name);
    }
    return found;
  };
  const pending = [executable],
    visited = new Set();
  while (pending.length) {
    const current = pending.shift();
    if (visited.has(current)) continue;
    visited.add(current);
    if (platform === "win32") {
      for (const name of windowsRuntimeDependencies(run("objdump", ["-p", current])))
        pending.push(copy(find(name), name));
    } else if (platform === "darwin") {
      for (const dependency of macDependencies(run("otool", ["-L", current]))) {
        if (
          dependency.startsWith("/usr/lib/") ||
          dependency.startsWith("/System/Library/") ||
          dependency.startsWith("@loader_path/")
        )
          continue;
        const name = path.basename(dependency);
        if (path.basename(current) === name) continue;
        const source = path.isAbsolute(dependency) ? dependency : find(name);
        const target = copy(source, name);
        run("install_name_tool", ["-change", dependency, "@loader_path/" + name, current]);
        pending.push(target);
      }
      if (current !== executable)
        run("install_name_tool", ["-id", "@loader_path/" + path.basename(current), current]);
    }
  }
  if (platform === "darwin")
    for (const file of [...visited].reverse()) run("codesign", ["--force", "--sign", "-", file]);
  return [...visited];
}

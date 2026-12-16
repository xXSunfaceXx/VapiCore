import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { flatpakPinentryModules } from "./flatpak-pinentry.mjs";
import { bundleFidoRuntime } from "./database-fido-runtime.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const recipe = path.join(root, "scripts/build-native-pinentry.sh");
const patch = path.join(root, "desktop/native/pinentry-fltk-vapicore.patch");
const cache = path.join(root, "node_modules/.cache/vapicore");
const archives = [
  ...flatpakPinentryModules.map(({ name, sources }) => ({ name, ...sources[0] })),
  {
    name: "libassuan",
    url: "https://gnupg.org/ftp/gcrypt/libassuan/libassuan-3.0.2.tar.bz2",
    sha256: "d2931cdad266e633510f9970e1a2f346055e351bb19f9b78912475b8074c36f6"
  },
  {
    name: "libgpg-error",
    url: "https://gnupg.org/ftp/gcrypt/libgpg-error/libgpg-error-1.62.tar.bz2",
    sha256: "d83366a8b18ed79fcd8225bf5711bf7091edde40728b6a490b8ad0a7c012efd7"
  }
];
const digest = (data) => createHash("sha256").update(data).digest("hex");
const executable = process.platform === "win32" ? "pinentry.exe" : "pinentry";
const cmakeArgs = flatpakPinentryModules[0]["config-opts"].filter(
  (arg) => process.platform === "linux" || !arg.startsWith("-DFLTK_BACKEND_")
);
const configureArgs = flatpakPinentryModules[1]["config-opts"];
const key = digest(
  Buffer.concat([
    fs.readFileSync(recipe),
    fs.readFileSync(patch),
    fs.readFileSync(fileURLToPath(import.meta.url)),
    fs.readFileSync(new URL("./database-fido-runtime.mjs", import.meta.url)),
    Buffer.from(JSON.stringify([archives, cmakeArgs, configureArgs, process.platform, process.arch]))
  ])
);
const built = path.join(cache, "native-pinentry", key);
const sourceDir = path.join(cache, "pinentry-sources");

function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit", shell: false });
  if (result.error || result.status !== 0)
    throw new Error("Native Pinentry build failed: " + command, { cause: result.error });
}

function probe(directory) {
  const result = spawnSync(path.join(directory, executable), [], {
    input: "GETINFO flavor\nBYE\n",
    encoding: "utf8",
    timeout: 5000,
    env: { ...process.env, LANG: "C" }
  });
  return result.status === 0 && result.stdout?.split(/\r?\n/).includes("D fltk");
}

// Check cached bytes before launching even a non-interactive protocol probe.
function inventory(directory) {
  const files = [];
  for (const entry of fs.readdirSync(directory, { recursive: true, withFileTypes: true })) {
    const file = path.join(entry.parentPath, entry.name);
    const relative = path.relative(directory, file).split(path.sep).join("/");
    if (entry.isDirectory() || relative === "build-integrity.json") continue;
    if (!entry.isFile()) throw new Error("Unexpected native Pinentry cache entry.");
    files.push([relative, digest(fs.readFileSync(file))]);
  }
  return files.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
}
function verify(directory) {
  const expected = fs.readFileSync(path.join(directory, "build-integrity.json"), "utf8");
  if (expected !== JSON.stringify(inventory(directory)) || !probe(directory))
    throw new Error("Invalid native Pinentry build cache. Remove " + directory + " and rebuild.");
}

function shell() {
  if (process.platform !== "win32") return "bash";
  // A Windows build already uses the native MinGW toolchain for libfido2. Invoke
  // its MSYS shell, including when npm itself was started from PowerShell.
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!path.isAbsolute(dir) || !fs.existsSync(path.join(dir, "gcc.exe"))) continue;
    const bash = path.resolve(dir, "../../usr/bin/bash.exe");
    if (fs.existsSync(bash)) return bash;
  }
  throw new Error("Native Pinentry requires the MSYS2 MinGW build tools on PATH.");
}

/** Development builds are offline. Real packages prepare a native artifact before staging. */
export function stageNativePinentry(directory, { prepare = false } = {}) {
  if (!fs.existsSync(built)) {
    if (!prepare) return false;
    fs.mkdirSync(sourceDir, { recursive: true });
    const outputRoot = path.dirname(built);
    fs.mkdirSync(outputRoot, { recursive: true });
    const scratch = fs.mkdtempSync(path.join(outputRoot, ".build-"));
    try {
      const inputs = path.join(scratch, "inputs"),
        output = path.join(scratch, "output");
      const sourceCopy = path.join(output, "pinentry-sources");
      fs.mkdirSync(inputs);
      fs.mkdirSync(sourceCopy, { recursive: true });
      for (const { name, url, sha256 } of archives) {
        const filename = path.basename(new URL(url).pathname);
        const cached = path.join(sourceDir, filename);
        const input = path.join(inputs, name + ".archive");
        if (fs.existsSync(cached)) fs.copyFileSync(cached, input);
        else
          run("curl", [
            "--fail",
            "--silent",
            "--show-error",
            "--location",
            "--proto",
            "=https",
            "--proto-redir",
            "=https",
            "--max-time",
            "180",
            "--output",
            input,
            url
          ]);
        if (digest(fs.readFileSync(input)) !== sha256)
          throw new Error("Native Pinentry source verification failed: " + filename);
        if (!fs.existsSync(cached)) {
          const complete = path.join(scratch, filename);
          fs.copyFileSync(input, complete);
          try {
            fs.linkSync(complete, cached);
          } catch (error) {
            if (error.code !== "EEXIST") throw error;
          }
        }
        fs.copyFileSync(input, path.join(sourceCopy, filename));
      }
      fs.copyFileSync(patch, path.join(sourceCopy, path.basename(patch)));
      fs.copyFileSync(recipe, path.join(sourceCopy, path.basename(recipe)));
      fs.writeFileSync(
        path.join(sourceCopy, "sources.json"),
        JSON.stringify({ archives, cmakeArgs, configureArgs }, null, 2) + "\n"
      );
      run(shell(), [recipe, process.platform, inputs, output, patch, ...cmakeArgs, "--", ...configureArgs]);
      if (process.platform !== "linux") {
        const directories = (process.env.PATH ?? "")
          .split(path.delimiter)
          .filter((value) => path.isAbsolute(value));
        bundleFidoRuntime(path.join(output, executable), [output, ...directories]);
      }
      if (!probe(output)) throw new Error("Compiled native Pinentry failed its protocol probe.");
      fs.writeFileSync(path.join(output, "build-integrity.json"), JSON.stringify(inventory(output)));
      try {
        fs.renameSync(output, built);
      } catch (error) {
        if (!fs.existsSync(built)) throw error;
      }
    } finally {
      fs.rmSync(scratch, { recursive: true, force: true });
    }
  }
  verify(built);
  for (const name of fs.readdirSync(built)) {
    if (name === "build-integrity.json") continue;
    const source = path.join(built, name),
      target = path.join(directory, name);
    if (name === executable || name === "pinentry-sources") fs.cpSync(source, target, { recursive: true });
    else if (!fs.existsSync(target)) fs.copyFileSync(source, target);
    else if (digest(fs.readFileSync(source)) !== digest(fs.readFileSync(target)))
      throw new Error("Conflicting native runtime library: " + name);
  }
  return true;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const directory = path.join(root, "dist/security");
  fs.mkdirSync(directory, { recursive: true });
  stageNativePinentry(directory, { prepare: true });
}

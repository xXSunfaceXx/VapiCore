import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { inspectPlatform } from "./prerequisites/platforms.mjs";

export function checkBuildDirectories(project) {
  for (const name of ["out", "dist", "node_modules"]) {
    const stat = fs.lstatSync(path.join(project, name), { throwIfNoEntry: false });
    if (stat && !stat.isDirectory()) throw new Error("Expected a regular project directory: " + name);
  }
}

function executable(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function inspectCommand(program, args, env) {
  const result = spawnSync(program, args, {
    env,
    shell: false,
    windowsHide: true,
    stdio: "ignore",
    timeout: 15000
  });
  if (result.error && path.basename(program) === "winget.exe") return false;
  if (result.error)
    throw new Error("Cannot check " + path.basename(program) + " (" + result.error.code + ").");
  return result.status === 0;
}

// No imports from node_modules. This check also runs before npm ci on clean machines.
export function inspectPrerequisites({ format } = {}) {
  const env = { ...process.env };
  function has(command) {
    if (path.isAbsolute(command)) return executable(command);
    return (env.PATH ?? "")
      .split(path.delimiter)
      .some((dir) => path.isAbsolute(dir) && executable(path.join(dir, command)));
  }
  const osRelease =
    process.platform === "linux" && fs.existsSync("/etc/os-release")
      ? fs.readFileSync("/etc/os-release", "utf8")
      : "";
  return inspectPlatform(
    {
      env,
      has,
      exists: fs.existsSync,
      probe: inspectCommand,
      osRelease,
      platform: process.platform,
      arch: process.arch,
      root: process.getuid?.() === 0
    },
    format
  );
}

export async function confirmInstallation(stdin = process.stdin, stdout = process.stdout) {
  if (!stdin.isTTY || !stdout.isTTY) return false;
  const input = createInterface({ input: stdin, output: stdout });
  try {
    const answer = await input.question("Run this installation command? [y/N] ");
    return /^(y|yes|j|ja)$/i.test(answer.trim());
  } finally {
    input.close();
  }
}

function installPackages([file, ...args], env) {
  const result = spawnSync(file, args, { stdio: "inherit", shell: false, env });
  if (result.error || result.status !== 0)
    throw new Error("Installation failed. Resolve the package manager error and retry.");
}

export async function ensurePrerequisites(
  { format, install = false } = {},
  {
    inspect = inspectPrerequisites,
    confirm = confirmInstallation,
    run = installPackages,
    print = console.log
  } = {}
) {
  checkBuildDirectories(fileURLToPath(new URL("../", import.meta.url)));
  const attempted = new Set();
  for (;;) {
    const result = inspect({ format });
    const { missing, command, hint } = result;
    if (!missing.length) {
      print("Native prerequisites for " + result.format + " are available.");
      return result;
    }
    print("Missing build prerequisites\n  " + missing.join(", "));
    if (hint) print(hint);
    if (!command) throw new Error("Manual setup required.");
    const label = command.map((arg) => (/\s/.test(arg) ? JSON.stringify(arg) : arg)).join(" ");
    print("Proposed command\n  " + label);
    if (!install) {
      const option = process.platform === "win32" ? "build-windows.cmd with -Install" : "with --install";
      throw new Error("Check only. Rerun " + option + " to confirm each installation.");
    }
    if (attempted.has(label))
      throw new Error("The prerequisites are still missing. Complete setup before trying again.");
    if (!(await confirm()))
      throw new Error("Installation cancelled. Confirmation in an interactive terminal is required.");
    attempted.add(label);
    run(command, result.env);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: { help: { type: "boolean", short: "h" }, install: { type: "boolean" } }
    });
    if (positionals.length > 1)
      throw new Error("Choose one native package format. Run with --help for details.");
    if (values.help) {
      console.log(`node scripts/build-prerequisites.mjs [format] [--install]

Linux    appimage (default), portable, tar, flatpak
Windows  nsis (default), portable (x64)
macOS    dmg (Intel or Apple silicon)

Checks native build dependencies. Run with --install in a terminal to review
and confirm each package manager command. Does not install npm packages.`);
    } else await ensurePrerequisites({ format: positionals[0], install: values.install });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

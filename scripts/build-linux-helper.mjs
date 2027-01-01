import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const linuxPrintHelper = "dist/helper/vapicore-label-print";
const root = fileURLToPath(new URL("../", import.meta.url));

export function buildLinuxPrintHelper() {
  if (process.platform !== "linux") throw new Error("The print helper requires a Linux build host.");
  const destination = path.join(root, linuxPrintHelper);
  const directory = path.dirname(destination);
  fs.mkdirSync(directory, { recursive: true });
  if (fs.realpathSync(directory) !== directory) throw new Error("Unsafe print helper directory.");
  fs.rmSync(destination, { force: true });
  const flags = execFileSync("pkg-config", ["--cflags", "--libs", "gtk+-unix-print-3.0"], {
    encoding: "utf8"
  });
  execFileSync(
    "cc",
    [
      "-std=c11",
      "-O2",
      "-Wall",
      "-Wextra",
      "-Werror",
      "-fstack-protector-strong",
      "-D_FORTIFY_SOURCE=2",
      "-Wl,-z,relro,-z,now",
      path.join(root, "desktop/native/label-print-linux.c"),
      "-o",
      destination,
      ...flags.trim().split(/\s+/)
    ],
    { stdio: "inherit" }
  );
}

export function readLinuxPrintHelper(directory) {
  const file = path.join(directory, linuxPrintHelper);
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || !stat.size || !(stat.mode & 0o100))
    throw new Error("Missing or non-executable Linux print helper.");
  return fs.readFileSync(file);
}

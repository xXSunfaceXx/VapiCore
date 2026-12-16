import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export function buildWindowsHelper(destination) {
  if (process.platform !== "win32") throw new Error("Windows helper requires a Windows build host.");
  const compiler = path.join(
    process.env.SystemRoot ?? "C:\\Windows",
    "Microsoft.NET",
    "Framework",
    "v4.0.30319",
    "csc.exe"
  );
  const source = fileURLToPath(new URL("../resources/update-helper/Program.cs", import.meta.url));
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const result = spawnSync(
    compiler,
    [
      "/nologo",
      "/target:exe",
      "/optimize+",
      "/platform:anycpu",
      "/reference:System.Web.Extensions.dll",
      `/out:${destination}`,
      source
    ],
    { stdio: "inherit", windowsHide: true }
  );
  if (result.error || result.status !== 0) throw new Error("Windows update helper compilation failed.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  buildWindowsHelper(fileURLToPath(new URL("../dist/helper/vapicore-update-helper.exe", import.meta.url)));

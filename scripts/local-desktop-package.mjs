import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import semver from "semver";
import {
  createLocalDesktopPackaging,
  readDesktopBuildMetadata,
  verifyLocalDesktopBuild
} from "./desktop-packaging.mjs";
import { runDesktopBuilder } from "./run-desktop-builder.mjs";

const require = createRequire(import.meta.url);

// Linux needs a local package marker for desktop integration and relaunch.
// Windows and macOS need no update configuration to run locally.
function writeLinuxIdentity(directory, build) {
  const { LOCAL_LINUX_PACKAGE_FILES, readLocalLinuxBuild } = require("../dist/core/release-config.cjs");
  if (!Object.hasOwn(LOCAL_LINUX_PACKAGE_FILES, build.format))
    throw new Error("Invalid local Linux package format.");
  const localFile = path.join(directory, LOCAL_LINUX_PACKAGE_FILES[build.format]);
  fs.writeFileSync(localFile, JSON.stringify({ schemaVersion: 1, application: "VapiCore", build }), {
    flag: "wx",
    mode: 0o600
  });
  const identity = readLocalLinuxBuild(directory, build.format);
  if (!identity) throw new Error("The local package identity is missing.");
  return { localFile, verify: identity.verify };
}

export async function packageLocalDesktop({ format, output, unpacked = false, validateOnly = false }) {
  const { version, devDependencies } = require("../package.json");
  const build = {
    version,
    channel: semver.prerelease(version) ? "beta" : "stable",
    platform: process.platform,
    arch: process.arch,
    format
  };
  const directory = path.resolve(output);
  const temporary =
    build.platform === "linux"
      ? fs.mkdtempSync(path.join(os.tmpdir(), "vapicore-package-identity-"))
      : undefined;
  // An inherited CSC_LINK would otherwise let electron-builder load a certificate,
  // even when automatic identity discovery is off.
  const signing = new Map(
    Object.keys(process.env)
      .filter((name) => /^(?:WIN_)?CSC_/i.test(name))
      .map((name) => [name, process.env[name]])
  );
  try {
    for (const name of signing.keys()) delete process.env[name];
    const identity = temporary ? writeLinuxIdentity(temporary, build) : undefined;
    const config = createLocalDesktopPackaging({ build, output: directory, localFile: identity?.localFile });
    if (
      fs.readFileSync(path.join(config.electronDist, "version"), "utf8").trim() !== devDependencies.electron
    )
      throw new Error("The installed Electron distribution does not match the project version.");
    verifyLocalDesktopBuild({ build, config, ...readDesktopBuildMetadata() });
    identity?.verify();
    const artifacts = await runDesktopBuilder({ build, config, unpacked, validateOnly, local: true });
    identity?.verify();
    return { directory, artifacts: artifacts.map((file) => path.resolve(directory, file)) };
  } finally {
    for (const [name, value] of signing) process.env[name] = value;
    if (temporary) fs.rmSync(temporary, { recursive: true, force: true });
  }
}

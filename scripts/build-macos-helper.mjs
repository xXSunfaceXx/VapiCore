import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

export const sparkleDistribution = Object.freeze({
  version: "2.10.1",
  url: "https://github.com/sparkle-project/Sparkle/releases/download/2.10.1/Sparkle-2.10.1.tar.xz",
  sha256: "1a856d2a9edb8e628de88121d7be04cf0e2167f8641650b78fca00b14244cf27",
  size: 16346336
});

export function nativeMacArtifacts(directory) {
  const entries = {};
  const visit = (relative) => {
    const filename = path.join(directory, relative);
    const stat = fs.lstatSync(filename);
    if (stat.isSymbolicLink()) entries[relative] = { link: fs.readlinkSync(filename) };
    else if (stat.isFile())
      entries[relative] = {
        sha256: createHash("sha256").update(fs.readFileSync(filename)).digest("hex"),
        mode: stat.mode & 0o777
      };
    else if (stat.isDirectory())
      for (const child of fs.readdirSync(filename).sort()) visit(path.join(relative, child));
    else throw new Error("Unsupported native build artifact.");
  };
  for (const name of ["Sparkle.framework", "VapiCore Update.app"]) visit(name);
  return entries;
}

export function buildMacHelper(root, archive) {
  if (process.platform !== "darwin" || !["x64", "arm64"].includes(process.arch))
    throw new Error("The Sparkle helper must be built on its target Mac architecture.");
  const bytes = fs.readFileSync(archive);
  if (
    bytes.length !== sparkleDistribution.size ||
    createHash("sha256").update(bytes).digest("hex") !== sparkleDistribution.sha256
  )
    throw new Error("Unverified Sparkle distribution.");
  const run = (file, args) => {
    const result = spawnSync(file, args, { stdio: "inherit", shell: false });
    if (result.error || result.status !== 0) throw new Error("Native Mac helper build failed.");
  };
  const output = path.join(root, "dist/macos");
  fs.mkdirSync(output, { recursive: true });
  const staging = fs.mkdtempSync(path.join(output, ".build-"));
  try {
    run("/usr/bin/tar", ["-xJf", path.resolve(archive), "-C", staging, "Sparkle.framework", "LICENSE"]);
    run("/usr/bin/codesign", ["--verify", "--deep", "--strict", path.join(staging, "Sparkle.framework")]);
    const helper = path.join(staging, "VapiCore Update.app/Contents");
    fs.mkdirSync(path.join(helper, "MacOS"), { recursive: true });
    fs.writeFileSync(
      path.join(helper, "Info.plist"),
      `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>xyz.vapicore.update-helper</string><key>CFBundleName</key><string>VapiCore Update</string><key>CFBundleExecutable</key><string>VapiCore Update</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleVersion</key><string>1</string><key>LSUIElement</key><true/><key>LSMinimumSystemVersion</key><string>12.0</string></dict></plist>`
    );
    const target = `${process.arch === "x64" ? "x86_64" : "arm64"}-apple-macosx12.0`;
    const source = path.join(root, "resources/macos-updater");
    const objects = [];
    for (const name of ["main", "StateIO", "ArchiveSignature"]) {
      const object = path.join(staging, name + ".o");
      run("/usr/bin/xcrun", [
        "clang",
        "-target",
        target,
        "-fobjc-arc",
        "-Wall",
        "-Werror",
        "-Wno-deprecated-declarations",
        "-F",
        staging,
        "-c",
        path.join(source, name + ".m"),
        "-o",
        object
      ]);
      objects.push(object);
    }
    for (const name of ["fe", "ge", "sc", "sha512", "verify"]) {
      const object = path.join(staging, name + ".o");
      run("/usr/bin/xcrun", [
        "clang",
        "-target",
        target,
        "-O2",
        "-c",
        path.join(source, "ed25519/src", name + ".c"),
        "-o",
        object
      ]);
      objects.push(object);
    }
    run("/usr/bin/xcrun", [
      "clang",
      "-target",
      target,
      ...objects,
      "-F",
      staging,
      "-framework",
      "Sparkle",
      "-framework",
      "AppKit",
      "-Xlinker",
      "-rpath",
      "-Xlinker",
      "@loader_path/../../../../Frameworks",
      "-o",
      path.join(helper, "MacOS/VapiCore Update")
    ]);
    run("/usr/bin/codesign", ["--force", "--sign", "-", path.dirname(helper)]);
    for (const name of ["Sparkle.framework", "VapiCore Update.app"]) {
      fs.rmSync(path.join(output, name), { recursive: true, force: true });
      fs.renameSync(path.join(staging, name), path.join(output, name));
    }
    fs.copyFileSync(path.join(staging, "LICENSE"), path.join(output, "Sparkle-LICENSE"));
    fs.writeFileSync(
      path.join(output, "build.json"),
      JSON.stringify({
        schemaVersion: 1,
        platform: process.platform,
        arch: process.arch,
        sparkle: sparkleDistribution,
        artifacts: nativeMacArtifacts(output),
        sources: Object.fromEntries(
          fs
            .readdirSync(source, { recursive: true })
            .filter((name) => fs.statSync(path.join(source, name)).isFile())
            .map((name) => [
              name,
              createHash("sha256")
                .update(fs.readFileSync(path.join(source, name)))
                .digest("hex")
            ])
        )
      }) + "\n"
    );
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3)
    throw new Error("Usage: node scripts/build-macos-helper.mjs <verified Sparkle archive>");
  buildMacHelper(fileURLToPath(new URL("../", import.meta.url)), process.argv[2]);
}

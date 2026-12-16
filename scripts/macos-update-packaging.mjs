import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { sparkleDistribution, nativeMacArtifacts } from "./build-macos-helper.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
export const minimumMacSystemVersion = "13.0";

export function macUpdatePackaging(release) {
  const number = release.build.macBuildNumber;
  const key = release.keys?.[0]?.key;
  if (
    !Number.isSafeInteger(number) ||
    number < 1 ||
    number > 2147483647 ||
    key?.asymmetricKeyType !== "ed25519"
  )
    throw new Error("macOS requires a monotonic build number and public Ed25519 key.");
  return {
    mac: {
      minimumSystemVersion: minimumMacSystemVersion,
      bundleVersion: String(number),
      extendInfo: {
        SUPublicEDKey: key.export({ format: "der", type: "spki" }).subarray(-32).toString("base64"),
        SUEnableAutomaticChecks: false,
        SUAutomaticallyUpdate: false,
        SUSendProfileInfo: false
      }
    },
    extraFiles: [
      { from: path.join(root, "dist/macos/VapiCore Update.app"), to: "Helpers/VapiCore Update.app" },
      { from: path.join(root, "dist/macos/Sparkle.framework"), to: "Frameworks/Sparkle.framework" }
    ]
  };
}

export function verifyMacUpdatePackaging(config, release) {
  const expected = macUpdatePackaging(release);
  if (
    config.mac?.bundleVersion !== expected.mac.bundleVersion ||
    JSON.stringify(config.mac?.extendInfo) !== JSON.stringify(expected.mac.extendInfo) ||
    JSON.stringify(config.extraFiles) !== JSON.stringify(expected.extraFiles)
  )
    throw new Error("Incomplete macOS update packaging.");
  verifyMacBuildArtifacts(release.build);
}

export function verifyMacBuildArtifacts(build) {
  const directory = path.join(root, "dist/macos");
  const stamp = JSON.parse(fs.readFileSync(path.join(directory, "build.json"), "utf8"));
  if (
    stamp.schemaVersion !== 1 ||
    stamp.platform !== "darwin" ||
    stamp.arch !== build.arch ||
    JSON.stringify(stamp.sparkle) !== JSON.stringify(sparkleDistribution)
  )
    throw new Error("Native Sparkle build is missing or stale.");
  const sources = path.join(root, "resources/macos-updater");
  const names = fs
    .readdirSync(sources, { recursive: true })
    .filter((name) => fs.lstatSync(path.join(sources, name)).isFile())
    .sort();
  if (JSON.stringify(names) !== JSON.stringify(Object.keys(stamp.sources).sort()))
    throw new Error("Native helper source inventory changed.");
  for (const name of names)
    if (
      createHash("sha256")
        .update(fs.readFileSync(path.join(sources, name)))
        .digest("hex") !== stamp.sources[name]
    )
      throw new Error("Native helper sources changed after compilation.");
  const artifacts = nativeMacArtifacts(directory);
  if (JSON.stringify(artifacts) !== JSON.stringify(stamp.artifacts))
    throw new Error("Native helper/framework bytes changed after compilation.");
}

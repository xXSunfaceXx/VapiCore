import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { stageNativePinentry } from "./native-pinentry.mjs";
import { probeFidoRuntime, verifyFidoRuntime, writeFidoCapability } from "./database-fido-runtime.mjs";
import { desktopTargets } from "./desktop-packaging.mjs";
import { readLinuxPrintHelper } from "./build-linux-helper.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
const releaseFilename = "vapicore-update-release.json";

export function captureReleaseResource(config) {
  const matches = config.extraResources.filter(({ to }) => to === releaseFilename);
  if (matches.length !== 1) throw new Error("Expected one public update configuration.");
  const expected = fs.readFileSync(matches[0].from);
  return (resources) => {
    const file = path.join(resources, releaseFilename);
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat?.isFile() || stat.size !== expected.length || !fs.readFileSync(file).equals(expected))
      throw new Error("Packaged update configuration is missing or differs from the verified release.");
  };
}

// The Flatpak bundler is loaded through CommonJS by electron-builder. Scope the
// wrapper to this invocation, including when a failed build is followed by a retry.
function prepareFlatpak(local) {
  const bundler = require("@malept/flatpak-bundler");
  const bundle = bundler.bundle;
  bundler.bundle = (manifest, options) => {
    // Both the desktop entry and flatpak run invoke the staged electron-wrapper.
    // Preserve the builder's Zypak command, arguments and environment for every launch.
    const stage = options.files.find(([, destination]) => destination === "/")?.[0];
    if (!stage || manifest.command !== "electron-wrapper") throw new Error("Missing Flatpak entry point.");
    const bin = path.join(stage, "bin");
    const launcher = path.join(bin, "electron-wrapper");
    fs.renameSync(launcher, path.join(bin, "vapicore-launch-once"));
    fs.copyFileSync(path.join(root, "resources/flatpak/relaunch-wrapper.sh"), launcher);
    fs.chmodSync(launcher, 0o755);
    if (!local) return bundle(manifest, options);
    // Reuse the installed SDK without updating system runtimes on each local build.
    return bundle(manifest, {
      ...options,
      autoInstallRuntime: false,
      autoInstallSdk: false,
      autoInstallBase: false,
      extraFlatpakBuilderArgs: [
        "--state-dir=" +
          path.join(
            process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache"),
            "vapicore-build",
            "flatpak-state"
          ),
        "--jobs=6"
      ]
    });
  };

  return () => {
    bundler.bundle = bundle;
  };
}

export async function runDesktopBuilder({ build, config, unpacked, validateOnly, local = false }) {
  const verifyReleaseResource = local ? undefined : captureReleaseResource(config);
  const security = path.join(root, "dist/security");
  probeFidoRuntime(security);
  const printHelper = build.platform === "linux" ? readLinuxPrintHelper(root) : undefined;
  if (validateOnly) return [];
  const output = config.directories.output;
  const parent = fs.realpathSync(path.dirname(output));
  if (parent !== path.dirname(output) || output === root || root.startsWith(output + path.sep))
    throw new Error("Unsafe release output directory.");
  if (fs.lstatSync(output, { throwIfNoEntry: false }))
    throw new Error("The package output directory already exists.");
  const nativeDialog = build.format !== "flatpak";
  if (nativeDialog) {
    stageNativePinentry(security, { prepare: true });
    writeFidoCapability(security, build, true);
  }
  config.afterPack = async ({ packager, appOutDir }) => {
    const resources = packager.getResourcesDir(appOutDir);
    const addon = path.join(
      resources,
      "app.asar.unpacked/node_modules/better-sqlite3-multiple-ciphers/prebuilds",
      `${build.platform}-${build.arch}.node`
    );
    if (!fs.lstatSync(addon, { throwIfNoEntry: false })?.isFile())
      throw new Error("Missing SQLite prebuild in the desktop package.");
    if (printHelper && !readLinuxPrintHelper(path.join(resources, "app.asar.unpacked")).equals(printHelper))
      throw new Error("The packaged print helper differs from the Linux build.");
    if (verifyReleaseResource) {
      verifyReleaseResource(resources);
    } else {
      if (fs.existsSync(path.join(resources, releaseFilename)))
        throw new Error("Unexpected release metadata in a local package.");
      for (const { to } of config.extraResources)
        if (!fs.lstatSync(path.join(resources, to), { throwIfNoEntry: false })?.isFile())
          throw new Error(`Missing local package resource: ${to}`);
    }
    const staged = path.join(resources, "app.asar.unpacked/dist/security");
    verifyFidoRuntime(staged, build, nativeDialog);
    probeFidoRuntime(staged);
  };
  fs.mkdirSync(output, { mode: 0o700 });

  const restoreBundler = build.format === "flatpak" ? prepareFlatpak(local) : undefined;
  const previous = process.env.CSC_IDENTITY_AUTO_DISCOVERY;
  process.env.CSC_IDENTITY_AUTO_DISCOVERY = "false";
  try {
    const { build: packageApp, Platform, Arch } = await import("electron-builder");
    const platform =
      build.platform === "win32"
        ? Platform.WINDOWS
        : build.platform === "darwin"
          ? Platform.MAC
          : Platform.LINUX;
    const format = desktopTargets[build.format];
    const arch = build.arch === "arm64" ? Arch.arm64 : Arch.x64;
    return await packageApp({
      projectDir: root,
      config,
      publish: "never",
      targets: platform.createTarget([unpacked ? "dir" : format], arch)
    });
  } finally {
    restoreBundler?.();
    if (previous === undefined) delete process.env.CSC_IDENTITY_AUTO_DISCOVERY;
    else process.env.CSC_IDENTITY_AUTO_DISCOVERY = previous;
  }
}

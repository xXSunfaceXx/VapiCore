import fs from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import semver from "semver";
import { windowsUpdatePackaging, verifyWindowsUpdatePackaging } from "./windows-update-packaging.mjs";
import {
  macUpdatePackaging,
  minimumMacSystemVersion,
  verifyMacBuildArtifacts,
  verifyMacUpdatePackaging
} from "./macos-update-packaging.mjs";
import { flatpakPinentryModules } from "./flatpak-pinentry.mjs";
import { linuxPrintHelper } from "./build-linux-helper.mjs";
import { verifyFidoRuntime } from "./database-fido-runtime.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const formats = Object.freeze({ linux: ["appimage", "tar", "flatpak"], win32: ["nsis"], darwin: ["dmg"] });
export const desktopTargets = Object.freeze({
  appimage: "AppImage",
  tar: "tar.gz",
  flatpak: "flatpak",
  nsis: "nsis",
  dmg: "dmg"
});
export const desktopReleaseFiles = Object.freeze([
  "package.json",
  "LICENSE",
  "THIRD_PARTY_NOTICES.md",
  "licenses/**/*",
  "desktop/application.cjs",
  "desktop/openpgp-confirmation.cjs",
  "desktop/profile-runtime.cjs",
  "desktop/security.cjs",
  "desktop/edit-context-menu.cjs",
  "desktop/tray.cjs",
  "desktop/linux-window-icon.cjs",
  "desktop/auto-lock.cjs",
  "desktop/hide-guard.cjs",
  "desktop/shutdown.cjs",
  "desktop/translations.cjs",
  "desktop/exchange.cjs",
  "desktop/qr-clipboard.cjs",
  "desktop/recipe-qr-card.cjs",
  "desktop/recipe-qr-card-preload.cjs",
  "desktop/network.cjs",
  "dist/renderer/**/*",
  "!dist/renderer/**/*.map",
  "dist/preload/profile.cjs",
  "dist/core/index.cjs",
  "dist/core/*utility.cjs",
  "dist/core/atf-catalog-seed.ndjson",
  "dist/security/**/*",
  "!node_modules/zod/src/**/tests{,/**/*}",
  "!node_modules/**/*.js.map",
  "resources/vapicore.png",
  "resources/qr-logo-mask.png",
  "resources/tray.png",
  "resources/tray-dark.png",
  "resources/tray-light.png"
]);

export function createDesktopPackaging({ release, releaseFile, output }) {
  if (!path.isAbsolute(releaseFile)) throw new Error("Invalid desktop release target.");
  const updater = release.build.platform === "darwin" ? macUpdatePackaging(release) : undefined;
  return desktopPackaging(release.build, output, releaseFile, updater);
}

export function createLocalDesktopPackaging({ build, output, localFile }) {
  if (
    build.platform === "linux"
      ? !localFile ||
        !path.isAbsolute(localFile) ||
        path.basename(localFile) !== `vapicore-local-${build.format}.json`
      : localFile !== undefined
  )
    throw new Error("Invalid local package identity.");
  const config = desktopPackaging(build, output, localFile);
  config.electronDist = path.join(root, "node_modules/electron/dist");
  if (build.platform === "darwin") {
    // With an unpacked electronDist the builder copies Electron.app only.
    // Keep both notices located beside it in the installed distribution.
    config.extraResources.push(
      { from: path.join(config.electronDist, "LICENSE"), to: "LICENSE.electron.txt" },
      { from: path.join(config.electronDist, "LICENSES.chromium.html"), to: "LICENSES.chromium.html" }
    );
    config.dmg = { sign: false, writeUpdateInfo: false };
    config.mac.sign = signLocalMacApp;
  }
  return config;
}

async function signLocalMacApp(options) {
  // The builder treats the identity qualifier as a substring before its ad hoc
  // fallback. Even if a certificate name contains "-", always sign ad hoc.
  const { signAsync } = await import("@electron/osx-sign");
  await signAsync({ ...options, identity: "-", identityValidation: false });
}

// bundleFidoRuntime signs these binaries before their hashes enter capability.json.
// Signing them again with Electron's entitlements would invalidate that inventory.
const signedMacHelper =
  /\/Contents\/Resources\/app\.asar\.unpacked\/dist\/security\/(?:vapicore-fido|pinentry|[^/]+\.dylib)$/;

function verifySignedMacHelpers({ packager, appOutDir }, arch) {
  const directory = path.join(packager.getResourcesDir(appOutDir), "app.asar.unpacked/dist/security");
  verifyFidoRuntime(directory, { platform: "darwin", arch }, true);
  for (const name of fs.readdirSync(directory)) {
    const file = path.join(directory, name);
    if (signedMacHelper.test(file)) execFileSync("/usr/bin/codesign", ["--verify", "--strict", file]);
  }
}

function desktopPackaging({ platform, arch, format, version }, output, resourceFile, updater) {
  if (
    !formats[platform]?.includes(format) ||
    !["x64", "arm64"].includes(arch) ||
    !semver.valid(version) ||
    !path.isAbsolute(output)
  )
    throw new Error("Invalid desktop release target.");
  const config = {
    appId: "xyz.vapicore.VapiCore",
    productName: "VapiCore",
    executableName: "VapiCore",
    directories: { app: root, output },
    files: [
      ...desktopReleaseFiles,
      // Electron's Linux targets use glibc. Keep only the selected OS/architecture's N-API addon.
      `!node_modules/better-sqlite3-multiple-ciphers/prebuilds/!(${platform}-${arch}.node)`,
      // The driver would load a local node-gyp build before its matching N-API prebuild.
      "!node_modules/better-sqlite3-multiple-ciphers/build{,/**/*}"
    ],
    asar: true,
    asarUnpack: ["**/*.node", "dist/security/**"],
    npmRebuild: false,
    forceCodeSigning: false,
    publish: null,
    artifactName: `VapiCore-${version}-${platform}-${arch}.\${ext}`,
    extraMetadata: {
      name: "vapicore",
      version,
      description: "VapiCore liquid mixing and inventory management",
      main: "desktop/application.cjs"
    },
    extraResources: resourceFile ? [{ from: resourceFile, to: path.basename(resourceFile) }] : []
  };
  if (platform === "win32") {
    config.win = {
      target: [{ target: "nsis", arch: [arch] }],
      icon: path.join(root, "resources/vapicore.png"),
      signExecutable: false
    };
    config.nsis = {
      ...windowsUpdatePackaging.nsis,
      allowToChangeInstallationDirectory: true,
      deleteAppDataOnUninstall: false
    };
    config.extraResources.push(...windowsUpdatePackaging.extraResources);
  } else if (platform === "linux") {
    config.files.push(linuxPrintHelper);
    config.asarUnpack.push(linuxPrintHelper);
    const desktopId = {
      appimage: config.appId + ".AppImage",
      tar: config.appId + ".Tar",
      flatpak: config.appId
    }[format];
    config.extraMetadata.desktopName = desktopId + ".desktop";
    if (format === "appimage") config.toolsets = { appimage: "1.0.3" };
    if (format === "flatpak") {
      config.files.push("!dist/security/pinentry", "!dist/security/pinentry-sources{,/**/*}");
      config.flatpak = {
        runtimeVersion: "25.08",
        baseVersion: "25.08",
        modules: flatpakPinentryModules,
        finishArgs: [
          "--socket=wayland",
          "--socket=x11",
          "--share=ipc",
          // Linux libfido2 opens /dev/hidraw*, which is outside the Flatpak usb and input device groups.
          "--device=all",
          "--socket=cups",
          "--socket=pulseaudio",
          "--socket=gpg-agent",
          "--filesystem=xdg-run/gnupg/S.keyboxd:ro",
          "--filesystem=home",
          "--share=network",
          "--talk-name=org.freedesktop.Notifications",
          "--talk-name=org.kde.StatusNotifierWatcher",
          // A deny-only policy provides the filtered system bus socket Electron probes at startup.
          "--system-no-talk-name=org.freedesktop.login1"
        ]
      };
    }
    config.linux = {
      target: [{ target: desktopTargets[format], arch: [arch] }],
      icon: path.join(root, "resources/vapicore.png"),
      category: "Utility",
      executableName: "VapiCore"
    };
  } else {
    if (updater) config.extraFiles = updater.extraFiles;
    config.afterSign = async (context) => verifySignedMacHelpers(context, arch);
    config.mac = {
      ...(updater?.mac ?? { minimumSystemVersion: minimumMacSystemVersion }),
      target: [{ target: "dmg", arch: [arch] }],
      icon: path.join(root, "resources/vapicore.png"),
      identity: "-",
      signIgnore: signedMacHelper.source,
      hardenedRuntime: false,
      notarize: false
    };
  }
  return config;
}

export function verifyDesktopBuild({ release, ...input }) {
  const { version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  if (release.build.version !== version || input.config.extraMetadata.version !== version)
    throw new Error("Release and desktop package versions must match package.json.");
  verifyDesktopRuntime(release.build, input, () => verifyMacUpdatePackaging(input.config, release));
}

export function verifyLocalDesktopBuild({ build, ...input }) {
  verifyDesktopRuntime(build, input, () => verifyMacBuildArtifacts(build));
}

function verifyDesktopRuntime(
  target,
  {
    metadata,
    stamp,
    config,
    securityDirectory = path.join(root, "dist/security"),
    host = { platform: process.platform, arch: process.arch }
  },
  verifyMac
) {
  if (
    host.platform !== target.platform ||
    host.arch !== target.arch ||
    stamp.schemaVersion !== 1 ||
    stamp.platform !== target.platform ||
    stamp.arch !== target.arch
  )
    throw new Error("Build host, native modules and release target must match.");
  const index = Object.values(metadata.outputs).find(
    (output) => output.entryPoint === "src/main/application/index.ts"
  );
  const inputs = Object.keys(index?.inputs ?? {});
  if (!inputs.includes(`src/main/application/update-maintenance.${target.platform}.ts`))
    throw new Error("Missing platform-specific runtime build.");
  for (const other of Object.keys(formats).filter((platform) => platform !== target.platform))
    if (inputs.includes(`src/main/application/update-maintenance.${other}.ts`))
      throw new Error("Foreign platform runtime in release build.");
  if (
    target.platform !== "win32" &&
    config.extraResources.some((entry) => entry.to === "vapicore-update-helper.exe")
  )
    throw new Error("Windows helper must not ship on another platform.");
  if (target.platform === "win32") verifyWindowsUpdatePackaging(config);
  if (target.platform === "darwin") verifyMac();
  verifyFidoRuntime(securityDirectory, target);
}

export function readDesktopBuildMetadata() {
  return {
    metadata: JSON.parse(fs.readFileSync(path.join(root, "dist/core/build-inputs.json"), "utf8")),
    stamp: JSON.parse(fs.readFileSync(path.join(root, "dist/core/build-platform.json"), "utf8"))
  };
}

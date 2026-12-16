const fs = require("node:fs");
const path = require("node:path");
const configureProfileRuntime = (app, core, options = {}) => {
  const environment = options.environment ?? process.env;
  const appData = app.getPath("appData");
  const requested = core.resolveProfileLocation({
    defaultDirectory: path.join(appData, "VapiCore"),
    argv: options.argv ?? process.argv.slice(1),
    environment,
    platform: options.platform ?? process.platform,
    arch: options.arch ?? process.arch,
    isPackaged: app.isPackaged,
    execPath: options.execPath ?? process.execPath,
    cwd: options.cwd ?? process.cwd(),
    portableAllowed: !environment.FLATPAK_ID?.trim() && !fs.existsSync("/.flatpak-info")
  });
  const selectionFile =
    requested.source === "default" || requested.portable
      ? core.resolveProfileSelectionFile(appData, requested)
      : path.join(appData, core.PROFILE_SELECTION_FILE);
  const selected = core.resolveSelectedProfile(requested, selectionFile, {
    allowMissingDatabase: true,
    allowMissingDirectory: true
  });
  const missingDirectory = selected.missingDirectory;
  let temporary = null;
  let temporaryIdentity = null;
  const cleanup = () => {
    if (!temporary || !temporaryIdentity) return;
    try {
      const current = fs.lstatSync(temporary, { throwIfNoEntry: false });
      if (
        current?.isDirectory() &&
        current.dev === temporaryIdentity.dev &&
        current.ino === temporaryIdentity.ino
      )
        fs.rmSync(temporary, { recursive: true });
    } catch {
      return;
    }
  };
  let instance = null;
  let ownsLock = false;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    try {
      if (ownsLock) app.releaseSingleInstanceLock();
    } finally {
      ownsLock = false;
      try {
        instance?.dispose();
      } finally {
        cleanup();
      }
    }
  };
  try {
    let root;
    if (missingDirectory) {
      temporary = fs.mkdtempSync(path.join(app.getPath("temp"), "vapicore-startup-"));
      temporaryIdentity = fs.lstatSync(temporary);
      root = core.resolveProfileRoot({
        directory: temporary,
        profileDirectory: path.join(temporary, "profile"),
        source: "default",
        portable: false
      });
    } else
      root = core.resolveProfileRoot(
        selected,
        (environment.VAPICORE_APP_PROFILE ?? environment.VAPICORE2_APP_PROFILE) !== undefined
      );
    const inspected = core.inspectProfileLocation(root, {
      allowBootstrapRuntimeFiles: true,
      allowMissingDatabase: true
    });
    instance = missingDirectory
      ? core.prepareProfileInstance(missingDirectory.directory, app.getPath("temp"), {
          allowMissingDirectory: true
        })
      : core.prepareProfileInstance(root.directory, app.getPath("temp"));
    app.setPath("userData", instance.directory);
    ownsLock = app.requestSingleInstanceLock();
    if (!ownsLock) {
      release();
      return null;
    }
    const location = core.prepareProfileLocation(root, {
      allowBootstrapRuntimeFiles: inspected.bootstrapReady,
      allowMissingDatabase: true,
      platform: options.platform ?? process.platform,
      arch: options.arch ?? process.arch
    });
    app.setPath("userData", location.runtimePaths.userData);
    app.setPath("sessionData", location.runtimePaths.session);
    app.setPath("crashDumps", location.runtimePaths.crashdumps);
    app.setAppLogsPath(location.runtimePaths.logs);
    app.once("will-quit", release);
    return {
      ...location,
      selectionFile,
      releaseRuntime: release,
      ...(missingDirectory ? { missingDirectory } : {})
    };
  } catch (error) {
    try {
      release();
    } catch {
      // Preserve the startup error after attempting all owned-resource cleanup.
    }
    throw error;
  }
};
// Only forward an explicit profile choice to the Windows update helper.
const windowsUpdateArguments = (profile, argv) => {
  if (profile.source === "argument") return ["--data-dir", profile.directory];
  if (profile.portable && argv.includes("--portable")) return ["--portable"];
  return [];
};
module.exports = { configureProfileRuntime, windowsUpdateArguments };

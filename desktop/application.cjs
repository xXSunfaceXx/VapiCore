const { showCertificateConfirmation } = require("./openpgp-confirmation.cjs");
const { createTranslationPorts } = require("./translations.cjs");
const {
  app,
  BrowserWindow,
  webContents,
  Menu,
  screen,
  session,
  ipcMain,
  dialog,
  clipboard,
  Tray,
  nativeImage,
  nativeTheme,
  powerMonitor
} = require("electron");
const { createDesktopTray, createTrayImage } = require("./tray.cjs");
const { createDesktopAutoLock } = require("./auto-lock.cjs");
const { createHideGuard } = require("./hide-guard.cjs");
const { createShutdown } = require("./shutdown.cjs");
const { attachEditContextMenu } = require("./edit-context-menu.cjs");
const path = require("node:path");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");
const { createExchangePorts } = require("./exchange.cjs");
const { createAtfTransport } = require("./network.cjs");
const { applyRendererSecurity } = require("./security.cjs");
const { configureProfileRuntime, windowsUpdateArguments } = require("./profile-runtime.cjs");
const { version: applicationVersion } = require("../package.json");
function hardwareDirectory() {
  const directory = path.join(app.getAppPath().replace(/\.asar$/, ".asar.unpacked"), "dist/security");
  if (app.isPackaged && process.platform === "darwin") {
    const native = path.join(directory, process.arch);
    if (fs.existsSync(native)) return native;
  }
  return directory;
}
const inFlatpak = process.platform === "linux" && fs.existsSync("/.flatpak-info");
const supervisedFlatpak = inFlatpak && app.isPackaged && process.env.VAPICORE_FLATPAK_LAUNCHER === "1";

// Some AppImage launchers add this switch when their Linux namespace probe fails.
if (
  process.platform === "linux" &&
  app.isPackaged &&
  process.env.APPIMAGE &&
  app.commandLine.hasSwitch("no-sandbox")
) {
  process.stderr.write("VapiCore requires the Electron sandbox. Check Linux user namespace support.\n");
  process.exit(1);
}
app.setName("VapiCore");
let core = null;
let location = null;
let startupError = null;
try {
  core = require("../dist/core/index.cjs");
  location = configureProfileRuntime(app, core);
} catch (error) {
  startupError = error;
}
const rendererDirectory = path.join(__dirname, "../dist/renderer");
const documentUrl = pathToFileURL(path.join(rendererDirectory, "index.html")).href;
let window = null;
let mainWindowState = null;
let mainWindowReady = false;
let savingWindow = Promise.resolve();
let service = null;
let disposeIpc = null;
let disposeStartupTheme = null;
let quitting = false;
let suspended = Promise.resolve();
let selection = null;
let restartRequested = false;
let prepareImageRelaunch;
let pendingImageRelaunch;
let tray = null;
let hideGuard = null;
let lockGuard = null;
let autoLock = null;
let automaticLocking = false;
const resumeAutoLock = () => autoLock?.refresh();
let updateRuntime = null;
let updateInstallation = null;
let workspaceWindows = null;
const dialogWindow = () => {
  const focused = BrowserWindow.getFocusedWindow();
  return workspaceWindows?.windows().includes(focused)
    ? focused
    : (window ?? workspaceWindows?.windows()[0] ?? null);
};

const shutdown = createShutdown({
  closeWindows: () => {
    quitting = true;
    service?.stopNetworkRequests();
    service?.stopExchangeOperations();
    tray?.dispose();
    hideGuard?.dispose();
    autoLock?.dispose();
    powerMonitor.removeListener("resume", resumeAutoLock);
    lockGuard?.dispose();
    if (mainWindowReady && mainWindowState && window) {
      savingWindow = mainWindowState.save(window).catch(() => {
        service?.recordDiagnostic("WARN", "window:size-save-failed");
      });
    }
    for (const target of BrowserWindow.getAllWindows()) if (!target.isDestroyed()) target.destroy();
  },
  cleanup: async () => {
    try {
      await suspended;
      await updateInstallation?.waitForIdle();
      try {
        await service?.close();
      } finally {
        await updateRuntime?.dispose();
      }
      disposeIpc?.();
      disposeStartupTheme?.();
      workspaceWindows?.dispose();
      updateInstallation?.dispose();
      await savingWindow;
      if (restartRequested) {
        await selection.verify();
        if (prepareImageRelaunch) pendingImageRelaunch = prepareImageRelaunch();
        else if (!supervisedFlatpak) app.relaunch();
      }
      if (pendingImageRelaunch) {
        location.releaseRuntime();
        await pendingImageRelaunch();
      }
    } catch (error) {
      await selection?.rollback();
      throw error;
    }
  },
  releaseRuntime: () => location?.releaseRuntime(),
  // The Flatpak launcher starts the next process only after this one has fully exited.
  exit: (code) => app.exit(code === 0 && restartRequested && supervisedFlatpak ? 75 : code),
  report: (event) => service?.recordDiagnostic("ERROR", event)
});
const finish = () => shutdown.start();

if (startupError) {
  void app.whenReady().then(() => {
    const language = core?.normalizeBundledLanguage(app.getLocale()) ?? "en";
    dialog.showErrorBox(
      "VapiCore",
      core?.locationStartupMessage(startupError, language) ??
        "VapiCore could not start. No alternative profile was opened. Check the selected data directory and application build."
    );
    app.exit(1);
  });
} else if (!location) app.quit();
else {
  app.on("second-instance", () => {
    if (!window) {
      app.emit("activate");
      return;
    }
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  });
  app.on("before-quit", (event) => {
    if (shutdown.finished()) return;
    event.preventDefault();
    finish();
  });
  app.on("window-all-closed", () => {
    service?.recordDiagnostic("INFO", "app:window-all-closed");
    if (process.platform !== "darwin" || quitting) {
      void finish();
      return;
    }
    suspended = suspended
      .then(async () => {
        const status = await service?.getStatus();
        if (status?.phase === "ready" && status.encrypted) await service.lock();
      })
      .catch(() => {
        quitting = true;
        void finish();
      });
  });
  app
    .whenReady()
    .then(async () => {
      const { createProfileService, registerProfileIpc, TrustedSenderRegistry } = core;
      await location.verify();
      const startupTheme = core.createStartupTheme(location.runtimePaths.userData);
      if (!location.missingDirectory && !location.recovery?.pending)
        mainWindowState = core.createMainWindowState(location.runtimePaths.userData);
      const updateInput = {
        isPackaged: app.isPackaged,
        defaultApp: process.defaultApp,
        storeBuild: Boolean(process.mas || process.windowsStore),
        platform: process.platform,
        arch: process.arch,
        version: applicationVersion,
        executablePath: process.execPath,
        applicationPath: app.getAppPath(),
        resourcesDirectory: process.resourcesPath,
        environment: process.env,
        flatpak: inFlatpak
      };
      prepareImageRelaunch = core.createAppImageRelaunch?.(updateInput, process.argv.slice(1));
      updateRuntime = core.prepareUpdateRuntime({
        input: updateInput,
        location,
        createSession: (sources) =>
          core.createUpdateSession({
            app,
            sources,
            fromPartition: (name, options) => session.fromPartition(name, options)
          })
      });
      app.dock?.setIcon(path.join(__dirname, "../resources/vapicore.png"));
      const brandIcon = path.join(__dirname, "../resources/vapicore.png");
      const windowIcon =
        process.platform === "linux"
          ? require("./linux-window-icon.cjs").followWindowIcon(
              app,
              nativeTheme,
              () => workspaceWindows?.windows() ?? [],
              brandIcon
            )
          : () => brandIcon;
      const registry = new TrustedSenderRegistry();
      lockGuard = core.createDesktopLockGuard({
        ipcMain,
        registry,
        documentUrl,
        getWindow: () => window,
        changed: () => {
          tray?.refresh();
          autoLock?.refresh();
        }
      });
      autoLock = createDesktopAutoLock({
        requestLock: (allowed) => {
          if (!workspaceWindows || !service || automaticLocking) return false;
          automaticLocking = true;
          void workspaceWindows
            .runAutomaticLock(() => service.lockAutomatically(allowed), allowed)
            .catch(() => {
              if (allowed()) service?.recordDiagnostic("WARN", "app:auto-lock-failed");
            })
            .finally(() => {
              automaticLocking = false;
            });
          return true;
        },
        isReady: () => Boolean(window && lockGuard.isReady(window, true)),
        quitting: () => quitting || shutdown.active() || Boolean(updateInstallation?.busy())
      });
      powerMonitor.on("resume", resumeAutoLock);
      hideGuard = createHideGuard(ipcMain);
      tray = createDesktopTray({
        createTray: (tone) => new Tray(createTrayImage(nativeImage, process.platform, tone)),
        updateTrayImage: (target, tone) =>
          target.setImage(createTrayImage(nativeImage, process.platform, tone)),
        buildMenu: (template) => Menu.buildFromTemplate(template),
        getWindow: () => window ?? workspaceWindows?.windows()[0] ?? null,
        activate: () => app.emit("activate"),
        quit: () => app.quit(),
        lock: (target) => lockGuard.request(target),
        lockReady: (target) => lockGuard.isReady(target),
        quitting: () => quitting || shutdown.active(),
        prepareHide: hideGuard.request
      });
      const pickDatabaseFile = async (language, scope, key) => {
        const result = await dialog.showOpenDialog(dialogWindow(), {
          title: service.nativeText(scope, language, key),
          filters: [{ name: "VapiCore", extensions: ["db", "sqlite", "sqlite3"] }],
          properties: ["openFile", "dontAddToRecent"]
        });
        return result.canceled ? null : (result.filePaths[0] ?? null);
      };
      const pickSaveFile = async ({ title, name }, filters, parent = dialogWindow()) => {
        const result = await dialog.showSaveDialog(parent, {
          title,
          defaultPath: name,
          filters,
          properties: ["createDirectory", "showOverwriteConfirmation", "dontAddToRecent"]
        });
        return result.canceled ? null : (result.filePath ?? null);
      };
      selection = core.createProfileSelection({
        active: location.missingDirectory ?? location.info,
        allowUnavailableActive: Boolean(location.missingDirectory),
        selectionFile: location.selectionFile,
        ports: {
          pickDatabase: (language) => pickDatabaseFile(language, "location", "chooseDatabase"),
          pickDirectory: async (language) => {
            const result = await dialog.showOpenDialog(dialogWindow(), {
              title: service.nativeText("location", language, "choose"),
              defaultPath: location.missingDirectory?.directory ?? location.info.directory,
              properties: ["openDirectory", "createDirectory", "dontAddToRecent"]
            });
            return result.canceled ? null : (result.filePaths[0] ?? null);
          },
          restart: () => {
            restartRequested = true;
            setImmediate(() => app.quit());
          }
        }
      });
      const ownerWindow = (owner) => {
        const sender = webContents.fromId(owner);
        const window = sender && BrowserWindow.fromWebContents(sender);
        if (!window || window.isDestroyed()) throw new Error("Owner window closed");
        return window;
      };
      service = createProfileService({
        flatpak: inFlatpak,
        appImageMenuEntry: core.createAppImageMenuEntry(
          updateInput,
          app.getPath("home"),
          path.join(__dirname, "../resources/vapicore.png")
        ),
        saveStartupTheme: startupTheme.save,
        onAtfChanged: (kind) => workspaceWindows?.notify(kind),
        updates: updateRuntime.configuration,
        desktop: {
          sync: (configuration) => {
            lockGuard.setProfileActive(configuration !== null && !configuration.locked);
            autoLock.sync(configuration);
            return tray.sync(configuration, { revealLocked: !automaticLocking });
          }
        },
        profileDirectory: location.info.profileDirectory,
        factorHardware: core.createHardwarePort(hardwareDirectory(), undefined, undefined, () =>
          core.resolveUiThemePalette(startupTheme.get(), nativeTheme.shouldUseDarkColors)
        ),
        factorFiles: {
          chooseCertificate: async (owner, language) => {
            const title = service.nativeText("workflow", language, "factorCertificateChoose");
            const result = await dialog.showOpenDialog(ownerWindow(owner), {
              title,
              filters: [
                { name: "OpenPGP", extensions: ["asc", "gpg", "pgp", "pub"] },
                { name: "*", extensions: ["*"] }
              ],
              properties: ["openFile", "dontAddToRecent"]
            });
            return result.canceled ? null : (result.filePaths[0] ?? null);
          },
          confirmCertificate: (owner, language, fingerprint) =>
            showCertificateConfirmation({
              parent: ownerWindow(owner),
              language,
              fingerprint,
              icon: windowIcon(),
              palette: core.resolveUiThemePalette(startupTheme.get(), nativeTheme.shouldUseDarkColors),
              text: (key) => service.nativeText("workflow", language, key)
            }),
          pick: async (language, create) => {
            const title = service.nativeText("workflow", language, create ? "factorCreate" : "factorKeyfile");
            const filters = [{ name: "VapiCore", extensions: ["vckey"] }];
            if (create) return pickSaveFile({ title, name: "VapiCore.vckey" }, filters);
            const result = await dialog.showOpenDialog(dialogWindow(), {
              title,
              filters,
              properties: ["openFile", "dontAddToRecent"]
            });
            return result.canceled ? null : (result.filePaths[0] ?? null);
          }
        },
        startupRecovery: location.missingDirectory,
        copyTotpSecret: (secret) => clipboard.writeText(secret),
        copyProfilePath: (value) => clipboard.writeText(value),
        location,
        selection,
        diagnostics: {
          directory: location.runtimePaths.logs,
          applicationDirectory: app.getAppPath(),
          appVersion: applicationVersion,
          envEnabled: process.env.VAPICORE_DEBUG === "1",
          ports: {
            copyReport: (content) => clipboard.writeText(content),
            pickReportFile: (suggestion) => pickSaveFile(suggestion, [{ name: "Text", extensions: ["txt"] }])
          }
        },
        pickDatabaseFile: (language) => pickDatabaseFile(language, "database-import", "choose"),
        pickCategoryIcon: async (owner, title, filter) => {
          const result = await dialog.showOpenDialog(ownerWindow(owner), {
            title: `${title} (${filter.name})`,
            filters: [filter],
            properties: ["openFile", "dontAddToRecent"]
          });
          return result.canceled ? null : (result.filePaths[0] ?? null);
        },
        pickBackupZip: (suggestion) => pickSaveFile(suggestion, [{ name: "ZIP", extensions: ["zip"] }]),
        pickLabelPdf: (owner, suggestion) =>
          pickSaveFile(suggestion, [{ name: "PDF", extensions: ["pdf"] }], ownerWindow(owner)),
        linuxLabelDialog:
          process.platform === "linux"
            ? (owner, width, height) => {
                const parent = ownerWindow(owner);
                const xid =
                  process.env.XDG_SESSION_TYPE === "x11" ? parent.getNativeWindowHandle().readUInt32LE(0) : 0;
                const root = app.isPackaged
                  ? path.join(process.resourcesPath, "app.asar.unpacked")
                  : path.join(__dirname, "..");
                return childProcess.spawn(
                  path.join(root, "dist/helper/vapicore-label-print"),
                  [String(width), String(height), String(xid)],
                  { stdio: ["pipe", "pipe", "ignore"] }
                );
              }
            : undefined,
        exchangePorts: createExchangePorts(dialogWindow, (scope, language, key) =>
          service.nativeText(scope, language, key)
        ),
        translationPorts: createTranslationPorts(dialogWindow),
        catalogSeedPath: path.join(__dirname, "../dist/core/atf-catalog-seed.ndjson"),
        fetchImpl: createAtfTransport(session.fromPartition("vapicore-atf"))
      });
      if (updateRuntime.status === "invalid")
        service.recordDiagnostic("WARN", "update:configuration-invalid");
      disposeIpc = registerProfileIpc({
        ipcMain,
        service,
        registry,
        documentUrl,
        draftScope: (sender) => workspaceWindows.pageFor(sender),
        coordinate: (sender, command, action) => workspaceWindows.run(sender, command, action)
      });
      updateInstallation = core.createUpdateInstallationHost({
        input: updateInput,
        supported:
          (process.platform === "linux" &&
            ["appimage", "portable-zip"].includes(updateRuntime.configuration?.target.format)) ||
          (process.platform === "win32" &&
            ["nsis", "portable-zip"].includes(updateRuntime.configuration?.target.format)) ||
          (process.platform === "darwin" && updateRuntime.configuration?.target.format === "dmg"),
        restartArgs:
          process.platform === "win32"
            ? windowsUpdateArguments(location.info, process.argv.slice(1))
            : process.argv.slice(1),
        downloads: updateRuntime.configuration
          ? {
              directory: updateRuntime.configuration.stagingDirectory,
              stagingGuard: updateRuntime.configuration.stagingGuard
            }
          : undefined,
        service,
        ipcMain,
        registry,
        getWindow: () => window,
        getWindows: () => workspaceWindows?.windows() ?? (window ? [window] : []),
        documentUrl,
        restart: async (filename) => {
          if (prepareImageRelaunch) pendingImageRelaunch = prepareImageRelaunch(filename);
          else app.relaunch({ execPath: filename, args: process.argv.slice(1) });
        },
        quit: () => setImmediate(() => app.quit())
      });
      applyRendererSecurity(session.fromPartition("vapicore-application"), rendererDirectory);
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          ...(process.platform === "darwin" ? [{ role: "appMenu" }] : []),
          { role: "editMenu" },
          {
            label: "View",
            submenu: [
              ...["reset", "increase", "decrease"].map((command) => ({
                label: service.nativeText("scale", app.getLocale().split("-")[0], command),
                click: () => {
                  const focused = BrowserWindow.getFocusedWindow();
                  if (focused && workspaceWindows.windows().includes(focused))
                    core.attachViewportWindow(focused).command(command);
                }
              })),
              { role: "togglefullscreen" }
            ]
          },
          { role: "windowMenu" }
        ])
      );
      const createWindow = (page = null) => {
        const area = screen.getPrimaryDisplay().workArea;
        const setup =
          page === null &&
          (location.missingDirectory ||
            location.recovery?.pending ||
            !core.inspectProfileLocation(location.info, { allowMissingDatabase: true }).profileCreated);
        const initial = page === null ? mainWindowState?.initial(area, setup) : null;
        const current = new BrowserWindow({
          title: "VapiCore",
          icon: windowIcon(),
          width: initial?.width ?? Math.min(1280, area.width),
          height: initial?.height ?? Math.min(setup ? 1000 : 800, area.height),
          minWidth: Math.min(320, area.width),
          minHeight: Math.min(240, area.height),
          hasShadow: false,
          backgroundColor: core.startupThemeBackground(startupTheme.get(), nativeTheme.shouldUseDarkColors),
          show: false,
          autoHideMenuBar: false,
          webPreferences: {
            additionalArguments: ["--vapicore-workspace-windows", "--vapicore-startup-theme"],
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            webSecurity: true,
            enableBlinkFeatures: "LangAttributeAwareFormControlUI",
            preload: path.join(__dirname, "../dist/preload/profile.cjs"),
            partition: "vapicore-application"
          }
        });
        current.webContents.setZoomMode("isolated");
        if (page === null) window = current;
        const ownerId = current.webContents.id;
        const releaseOwner = () => {
          service.releaseCalculatorDraft(page);
          service.releaseSetupTotpOwner(ownerId);
          service.releaseAtfUsageOwner(ownerId);
          service.releaseAromaMapOwner(ownerId);
          service.releaseShoppingMissingOwner(ownerId);
        };
        current.webContents.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
          if (isMainFrame && !isInPlace) releaseOwner();
        });
        current.webContents.once("destroyed", releaseOwner);
        registry.trackWindow(current, "main");
        core.attachViewportWindow(current);
        attachEditContextMenu(current, Menu, documentUrl);
        lockGuard.attach(current);
        autoLock.attach(current);
        if (page === null) {
          tray.attach(current);
          current.on("close", (event) => {
            // The tray listener runs first and may turn X into an explicit hide.
            if (event.defaultPrevented || quitting) return;
            event.preventDefault();
            finish();
          });
        }
        if (process.platform !== "darwin") current.setMenuBarVisibility(false);
        current.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        current.webContents.on("will-navigate", (event) => event.preventDefault());
        current.webContents.on("will-attach-webview", (event) => event.preventDefault());
        current.webContents.on("render-process-gone", (_event, details) => {
          releaseOwner();
          service.recordDiagnostic("ERROR", "renderer:process-gone", {
            reason: details.reason,
            exitCode: details.exitCode
          });
        });
        current.webContents.on("will-prevent-unload", (event) => {
          if (quitting) event.preventDefault();
          else {
            current.show();
            current.focus();
          }
        });
        current.once("closed", () => {
          service.recordDiagnostic("INFO", "window:closed");
          if (window === current) window = null;
          if (!workspaceWindows.windows().some((target) => target !== current)) {
            service.stopNetworkRequests();
            service.stopExchangeOperations();
          }
        });
        current.once("ready-to-show", () => {
          if (current.isDestroyed()) return;
          if (initial?.maximized) current.maximize();
          current.show();
          if (page === null) mainWindowReady = true;
        });
        return current;
      };
      workspaceWindows = core.createWorkspaceWindows({
        ipcMain,
        registry,
        documentUrl,
        getMainWindow: () => window,
        getStatus: () => service.getStatus(),
        createWindow,
        loadWindow: (target) => target.loadURL(documentUrl),
        blocked: () => quitting || shutdown.active() || Boolean(updateInstallation?.busy())
      });
      disposeStartupTheme = core.registerStartupThemeIpc({
        ipcMain,
        registry,
        documentUrl,
        read: startupTheme.get
      });
      const openWindow = async () => {
        await suspended;
        if (window || quitting || workspaceWindows.busy()) return;
        const current = createWindow();
        try {
          await current.loadURL(documentUrl);
        } catch (error) {
          // Shutdown destroys the window even when its first navigation is still pending.
          if (!shutdown.active() || !current.isDestroyed()) throw error;
        }
      };
      app.on("activate", () => {
        if (window && !window.isDestroyed() && !quitting) {
          if (window.isMinimized()) window.restore();
          window.show();
          window.focus();
          return;
        }
        void openWindow().catch(() => {
          quitting = true;
          void finish();
        });
      });
      await openWindow();
    })
    .catch((error) => {
      const language = core.normalizeBundledLanguage(app.getLocale());
      dialog.showErrorBox(
        "VapiCore",
        error?.code?.startsWith("LOCATION_") ||
          error?.code === "BACKUP_RECOVERY_REQUIRED" ||
          core.storageAccessFault(error)
          ? core.locationStartupMessage(error, language)
          : "VapiCore could not start. No existing profile has been replaced. Check the application build and native modules."
      );
      void finish();
    });
}

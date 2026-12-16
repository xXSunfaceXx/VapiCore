const { execFile } = require("node:child_process");
const path = require("node:path");

const probeLinuxTray = async (execute = execFile) => {
  for (const prefix of ["org.kde", "org.freedesktop"]) {
    const available = await new Promise((resolve) => {
      execute(
        "gdbus",
        [
          "call",
          "--session",
          "--dest",
          prefix + ".StatusNotifierWatcher",
          "--object-path",
          "/StatusNotifierWatcher",
          "--method",
          "org.freedesktop.DBus.Properties.Get",
          prefix + ".StatusNotifierWatcher",
          "IsStatusNotifierHostRegistered"
        ],
        { timeout: 700, maxBuffer: 4096, windowsHide: true },
        (error, stdout) => resolve(!error && /^\s*\(<true>,?\)\s*$/.test(stdout))
      );
    });
    if (available) return true;
  }
  return false;
};

function createTrayImage(nativeImage, platform, tone = "dark") {
  const filename = tone === "light" ? "tray-light.png" : "tray-dark.png";
  const image = nativeImage.createFromPath(path.join(__dirname, "../resources", filename));
  if (image.isEmpty()) throw new Error("Tray icon unavailable");
  const size = platform === "win32" ? 16 : platform === "darwin" ? 20 : 24;
  const sized = nativeImage.createEmpty();
  for (const scaleFactor of [1, 1.25, 1.5, 2, 3]) {
    const pixels = Math.round(size * scaleFactor);
    const buffer = image.resize({ width: pixels, height: pixels, quality: "best" }).toPNG();
    sized.addRepresentation({ scaleFactor, buffer });
  }
  if (platform === "darwin") sized.setTemplateImage(false);
  return sized;
}

function createDesktopTray({
  createTray,
  updateTrayImage,
  buildMenu,
  getWindow,
  activate,
  quit,
  lock,
  lockReady,
  quitting,
  prepareHide,
  platform = process.platform,
  probe = probeLinuxTray,
  intervalMs = 5000
}) {
  let configuration = null;
  let tray = null;
  let available = false;
  let checking = null;
  let hiding = false;
  let timer = null;
  let disposed = false;
  let menuSignature = "";
  let imageTone = null;
  const show = () => {
    if (!disposed && !quitting()) activate();
  };
  const revealHidden = () => {
    const window = getWindow();
    if (window && !window.isDestroyed() && !window.isVisible() && !quitting()) show();
  };
  const destroy = () => {
    available = false;
    menuSignature = "";
    imageTone = null;
    if (tray) {
      const previous = tray;
      tray = null;
      try {
        previous.destroy();
      } catch {
        return;
      }
    }
  };
  const updateImage = () => {
    if (!tray || !configuration || imageTone === configuration.trayIconTone) return;
    updateTrayImage(tray, configuration.trayIconTone);
    imageTone = configuration.trayIconTone;
  };
  const canLock = () => {
    const window = getWindow();
    return Boolean(
      !disposed &&
      !quitting() &&
      available &&
      configuration?.locked !== true &&
      configuration?.lockEnabled === true &&
      typeof lock === "function" &&
      typeof lockReady === "function" &&
      window &&
      !window.isDestroyed() &&
      !window.webContents?.isDestroyed() &&
      lockReady(window)
    );
  };
  const requestLock = () => {
    if (!canLock()) return;
    const window = getWindow();
    show();
    // This is a user gesture, not authority to bypass the renderer's guarded lock command.
    if (getWindow() !== window || !canLock()) return;
    try {
      lock(window);
    } catch {
      // Revealing the window keeps the existing lock action reachable if its renderer vanished.
    }
  };
  const requestUnlock = () => {
    if (!disposed && !quitting() && available && configuration?.locked === true) show();
  };
  const menu = () => {
    if (!tray || !configuration) return;
    const window = getWindow();
    const visible = Boolean(window && !window.isDestroyed() && window.isVisible());
    const signature = JSON.stringify([
      visible,
      configuration.openLabel,
      configuration.hideLabel,
      configuration.lockLabel,
      configuration.unlockLabel,
      configuration.locked,
      canLock(),
      configuration.quitLabel
    ]);
    if (signature === menuSignature) return;
    tray.setContextMenu(
      buildMenu([
        {
          id: "toggle-window",
          label: visible ? configuration.hideLabel : configuration.openLabel,
          click: () => {
            if (visible) void hide(false);
            else show();
          }
        },
        configuration.locked
          ? { id: "unlock-app", label: configuration.unlockLabel, click: requestUnlock }
          : { id: "lock-app", label: configuration.lockLabel, enabled: canLock(), click: requestLock },
        { type: "separator" },
        { id: "quit-app", label: configuration.quitLabel, click: quit }
      ])
    );
    menuSignature = signature;
  };
  const check = () => {
    if (checking) return checking;
    checking = (async () => {
      let host = false;
      try {
        host = platform !== "linux" || (await probe());
      } catch {
        host = false;
      }
      if (disposed || !configuration?.trayEnabled) return false;
      if (!host) {
        revealHidden();
        destroy();
        return false;
      }
      try {
        if (!tray || tray.isDestroyed()) {
          tray = createTray(configuration.trayIconTone);
          imageTone = configuration.trayIconTone;
          tray.setToolTip("VapiCore");
          tray.on("click", show);
          tray.on("double-click", show);
          menuSignature = "";
        }
        available = true;
        updateImage();
        menu();
      } catch {
        revealHidden();
        destroy();
      }
      return available;
    })().finally(() => {
      checking = null;
    });
    return checking;
  };
  const hide = async (fromClose) => {
    const window = getWindow();
    if (
      hiding ||
      disposed ||
      quitting() ||
      !configuration?.trayEnabled ||
      (fromClose && !configuration.closeToTray) ||
      !window ||
      window.isDestroyed()
    )
      return false;
    hiding = true;
    try {
      if (!(await check()) || !(await prepareHide(window))) return false;
      if (
        disposed ||
        quitting() ||
        getWindow() !== window ||
        window.isDestroyed() ||
        !available ||
        !configuration?.trayEnabled ||
        (fromClose && !configuration.closeToTray)
      )
        return false;
      window.hide();
      menu();
      return true;
    } catch {
      return false;
    } finally {
      hiding = false;
    }
  };
  const refresh = () => {
    try {
      menu();
    } catch {
      revealHidden();
      destroy();
    }
  };
  return {
    refresh,
    sync: (next, { revealLocked = true } = {}) => {
      const newlyLocked = next?.locked && !configuration?.locked;
      const losingTray = Boolean(configuration?.trayEnabled || tray);
      configuration = next;
      if (newlyLocked && revealLocked) revealHidden();
      if (disposed || !next?.trayEnabled || quitting()) {
        clearInterval(timer);
        timer = null;
        if (losingTray) revealHidden();
        destroy();
      } else {
        if (!timer) {
          void check();
          timer = setInterval(() => void check(), intervalMs);
          timer.unref?.();
        }
        try {
          updateImage();
          menu();
        } catch {
          revealHidden();
          destroy();
        }
      }
      return { available };
    },
    attach: (window) => {
      const close = (event) => {
        if (quitting() || !configuration?.trayEnabled || !configuration.closeToTray || !available) return;
        event.preventDefault();
        void hide(true);
      };
      window.on("close", close);
      window.on("show", refresh);
      window.on("hide", refresh);
      window.once("closed", () => {
        window.off("close", close);
        window.off("show", refresh);
        window.off("hide", refresh);
      });
    },
    dispose: () => {
      disposed = true;
      clearInterval(timer);
      configuration = null;
      destroy();
    },
    check
  };
}
module.exports = { createDesktopTray, createTrayImage, probeLinuxTray };

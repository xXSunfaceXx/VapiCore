const path = require("node:path");
const { execFile } = require("node:child_process");

function followWindowIcon(app, nativeTheme, windows, brandIcon) {
  const lightIcon = path.join(path.dirname(brandIcon), "tray-light.png");
  let portalDark;
  const icon = () => {
    const dark =
      nativeTheme.themeSource === "system"
        ? (portalDark ?? nativeTheme.shouldUseDarkColors)
        : nativeTheme.shouldUseDarkColors;
    return dark ? lightIcon : brandIcon;
  };
  let applied = icon();
  const update = () => {
    const next = icon();
    if (applied === next) return;
    applied = next;
    for (const window of windows()) if (!window.isDestroyed()) window.setIcon(next);
  };
  let pending = false;
  const readPreference = () => {
    if (pending) return;
    pending = true;
    execFile(
      "gdbus",
      [
        "call",
        "--session",
        "--dest",
        "org.freedesktop.portal.Desktop",
        "--object-path",
        "/org/freedesktop/portal/desktop",
        "--method",
        "org.freedesktop.portal.Settings.Read",
        "org.freedesktop.appearance",
        "color-scheme"
      ],
      { timeout: 1000, maxBuffer: 1024 },
      (error, output) => {
        pending = false;
        const preference = !error && /^\(<+uint32 ([012])>+,\)$/.exec(output.trim())?.[1];
        portalDark = preference === "1" ? true : preference === "2" ? false : undefined;
        update();
      }
    );
  };
  nativeTheme.on("updated", () => {
    update();
    readPreference();
  });
  // Some desktops report the preference through the portal only. Recheck on return from system settings.
  app.on("browser-window-focus", readPreference);
  readPreference();
  return icon;
}

module.exports = { followWindowIcon };

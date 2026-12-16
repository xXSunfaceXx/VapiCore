import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
export const windowsUpdatePackaging = Object.freeze({
  nsis: Object.freeze({
    oneClick: false,
    allowElevation: true,
    runAfterFinish: false,
    include: path.join(root, "resources/windows-installer.nsh")
  }),
  extraResources: Object.freeze([
    { from: path.join(root, "dist/helper/vapicore-update-helper.exe"), to: "vapicore-update-helper.exe" }
  ])
});

export function verifyWindowsUpdatePackaging(config) {
  if (
    config.nsis?.include !== windowsUpdatePackaging.nsis.include ||
    config.nsis?.oneClick !== false ||
    config.nsis?.runAfterFinish !== false ||
    !config.extraResources?.some(
      (entry) =>
        entry.from === windowsUpdatePackaging.extraResources[0].from &&
        entry.to === "vapicore-update-helper.exe"
    )
  )
    throw new Error("Windows packaging must include the controlled update protocol and helper.");
  const helper = fs.statSync(windowsUpdatePackaging.extraResources[0].from);
  if (!helper.isFile() || helper.size < 64 || helper.size > 8 * 1024 * 1024)
    throw new Error("Windows helper has not been built.");
}

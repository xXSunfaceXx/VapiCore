import { createPlatformMaintenance as linux } from "./update-maintenance.linux";
import { createPlatformMaintenance as windows } from "./update-maintenance.win32";
import { createPlatformMaintenance as macos } from "./update-maintenance.darwin";
import { UpdateInstallationError } from "./update-installation";
import type { UpdateMaintenance, UpdateMaintenanceOptions } from "./update-maintenance";

export { createAppImageRelaunch } from "./appimage-relaunch";

export function createPlatformMaintenance(options: UpdateMaintenanceOptions): UpdateMaintenance {
  if (options.input.platform !== process.platform)
    throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
  if (process.platform === "linux") return linux(options);
  if (process.platform === "win32") return windows(options);
  if (process.platform === "darwin") return macos(options);
  throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
}

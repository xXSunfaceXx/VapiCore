import { createAppImageMaintenance } from "./update-appimage-maintenance";
import type { UpdateMaintenance, UpdateMaintenanceOptions } from "./update-maintenance";

export { createAppImageRelaunch } from "./appimage-relaunch";

export function createPlatformMaintenance(options: UpdateMaintenanceOptions): UpdateMaintenance {
  return createAppImageMaintenance(options);
}

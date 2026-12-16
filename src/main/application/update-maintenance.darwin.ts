import { createMacMaintenance } from "./update-macos";
import type { UpdateMaintenance, UpdateMaintenanceOptions } from "./update-maintenance";

export const createAppImageRelaunch = undefined;

export function createPlatformMaintenance(options: UpdateMaintenanceOptions): UpdateMaintenance {
  return createMacMaintenance(options);
}

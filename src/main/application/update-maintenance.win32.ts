import { createWindowsMaintenance } from "./update-windows";
import type { UpdateMaintenance, UpdateMaintenanceOptions } from "./update-maintenance";

export const createAppImageRelaunch = undefined;

export function createPlatformMaintenance(options: UpdateMaintenanceOptions): UpdateMaintenance {
  return createWindowsMaintenance(options);
}

import { UpdateInstallationError } from "./update-installation";
import { windowsUpdatePlanSchema, type WindowsUpdatePlan } from "./update-windows-plan";
import { startUpdateHelper, type UpdateHelperProcess } from "./update-helper-process";

export type WindowsUpdateProcess = UpdateHelperProcess;
export async function startWindowsUpdateHelper(
  filename: string,
  raw: WindowsUpdatePlan,
  signal: AbortSignal,
  operation: "install" | "guard" = "install"
): Promise<WindowsUpdateProcess> {
  if (process.platform !== "win32") throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
  return startUpdateHelper(filename, windowsUpdatePlanSchema.parse(raw), signal, operation);
}

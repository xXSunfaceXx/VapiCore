import { z } from "zod";

export const maintenanceChannel = "vapicore:update:maintenance";
export const maintenanceReplyChannel = "vapicore:update:maintenance-reply";
export const installationChannel = "vapicore:update:installation";
// Profile/update maintenance only. Ordinary application shutdown bypasses this handshake.
export const maintenanceRequestSchema = z.strictObject({
  requestId: z.uuid(),
  leaseId: z.uuid(),
  action: z.enum(["prepare", "prepare-in-place", "prepare-auto-lock", "verify", "release", "commit", "seal"])
});
export const maintenanceReplySchema = maintenanceRequestSchema.extend({ allow: z.boolean() });
export type MaintenanceRequest = z.infer<typeof maintenanceRequestSchema>;
export type MaintenanceHandler = (request: MaintenanceRequest) => Promise<boolean>;
export const installationRequestSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("status") }),
  z.strictObject({ action: z.literal("install"), offerId: z.uuid() }),
  z.strictObject({ action: z.literal("recover") })
]);
export const installationStateSchema = z.strictObject({
  supported: z.boolean(),
  phase: z.enum(["idle", "preparing", "installing", "restarting", "failed", "recovery-required"]),
  profileClosed: z.boolean(),
  error: z
    .enum(["blocked", "changed", "storage", "cleanup", "uncertain", "unsupported", "internal"])
    .nullable()
});
export type InstallationState = Readonly<z.infer<typeof installationStateSchema>>;
export type DesktopUpdateBridge = Readonly<{
  onMaintenance: (handler: MaintenanceHandler) => () => void;
  getInstallState: () => Promise<InstallationState>;
  installUpdate: (offerId: string) => Promise<InstallationState>;
  recoverUpdate: () => Promise<InstallationState>;
}>;

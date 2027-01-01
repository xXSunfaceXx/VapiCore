import { z } from "zod";

export const workspacePageSchema = z.enum([
  "calculator",
  "baseCalculator",
  "ingredients",
  "recipes",
  "premixes",
  "liquids",
  "shopping",
  "storage",
  "statistics",
  "aromaMap",
  "labels",
  "settings"
]);
export type WorkspacePage = z.infer<typeof workspacePageSchema>;
export const workspaceWindowChannel = "vapicore:workspace:window";
export const workspaceChangedChannel = "vapicore:workspace:changed";
export const workspaceWindowRequestSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("context") }),
  z.strictObject({ action: z.literal("retry-totp-setup") }),
  z.strictObject({ action: z.literal("open"), page: workspacePageSchema })
]);
export const workspaceWindowResultSchema = z.strictObject({
  page: workspacePageSchema.nullable(),
  error: z.enum(["blocked", "unavailable"]).nullable()
});
export const workspaceChangeSchema = z.strictObject({
  revision: z.number().int().nonnegative(),
  kind: z.enum(["data", "preferences", "settings", "profile", "network"])
});
export type WorkspaceChange = z.infer<typeof workspaceChangeSchema>;
export type WorkspaceWindowBridge = {
  getWindowContext: () => Promise<z.infer<typeof workspaceWindowResultSchema>>;
  retryTotpSetupView: () => Promise<z.infer<typeof workspaceWindowResultSchema>>;
  openPageWindow: (page: WorkspacePage) => Promise<z.infer<typeof workspaceWindowResultSchema>>;
  onWorkspaceChanged: (handler: (change: WorkspaceChange) => void) => () => void;
};

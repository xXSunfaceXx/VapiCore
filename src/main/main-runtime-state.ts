import type { DbSecurityMeta } from "./db-security";

export type AppRuntimeState = {
  dbSecurityMeta: DbSecurityMeta | null;
  dbSessionPassword: Buffer | null;
  dbRecoveryPending: boolean;
};

export const createAppRuntimeState = (): AppRuntimeState => ({
  dbSecurityMeta: null,
  dbSessionPassword: null,
  dbRecoveryPending: false
});

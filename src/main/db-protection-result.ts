import type { DbSecurityStatus } from "../shared/types";

export const DB_PROTECTION_WARNING_KEY = "db_backup_protection_warning";

export const completeDbProtectionChange = async (options: {
  status: DbSecurityStatus;
  kind: NonNullable<DbSecurityStatus["backupProtectionWarning"]>;
  updateBackups: () => Promise<void>;
  persistWarning: (warning: DbSecurityStatus["backupProtectionWarning"]) => void;
  onError: (error: unknown) => void;
}): Promise<DbSecurityStatus> => {
  try {
    await options.updateBackups();
    options.persistWarning(undefined);
    const status = { ...options.status };
    delete status.backupProtectionWarning;
    return status;
  } catch (error) {
    options.onError(error);
    try {
      options.persistWarning(options.kind);
    } catch (cause) {
      options.onError(cause);
    }
    return { ...options.status, backupProtectionWarning: options.kind };
  }
};

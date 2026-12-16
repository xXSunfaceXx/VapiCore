import { parseImportKindMismatch } from "../shared/import-kind-mismatch";
import { parseRecipeMixStockShortages } from "../shared/domain/inventory/recipe-mix-stock";
import { parseUserError, type UserErrorPayload } from "../shared/user-error";
import { formatError } from "../shared/utils/error-format";
import { DbBackupRestoreError } from "./db-backup-service";

const isImportChannel = (channel: string) =>
  channel === "db:recipe:import" ||
  channel.startsWith("recipes:exchange:import") ||
  channel.startsWith("stash:import:");

const isMixChannel = (channel: string) =>
  channel === "recipe:mix:record" || channel === "recipe:save-and-mix" || channel.startsWith("premix:mix:");

export const classifyIpcUserError = (channel: string, error: unknown): UserErrorPayload | null => {
  const transported = parseUserError(error);
  if (transported) return transported;
  if (parseImportKindMismatch(error) || parseRecipeMixStockShortages(error)) return null;

  const message = formatError(error);
  const normalizedMessage = message.toLowerCase();
  const errorCode =
    error && typeof error === "object" && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";

  if (/^SQLITE_BUSY(?:_|$)/.test(errorCode)) return { code: "DB_BUSY" };
  if (/^SQLITE_LOCKED(?:_|$)/.test(errorCode)) return { code: "DB_CONNECTION_LOCKED" };
  if (channel === "app:db-security:unlock") {
    return /invalid password|password.*invalid/.test(normalizedMessage)
      ? { code: "DB_UNLOCK_INVALID_PASSWORD" }
      : { code: "DB_UNLOCK_FAILED" };
  }
  if (channel.startsWith("app:db-security:")) return { code: "DB_SECURITY_FAILED" };
  if (channel === "app:db-file-name:set") {
    return normalizedMessage.includes("target already exists")
      ? { code: "DB_FILE_NAME_CONFLICT" }
      : { code: "DB_FILE_NAME_CHANGE_FAILED" };
  }
  if (channel === "app:db-backup:restore" && error instanceof DbBackupRestoreError) {
    switch (error.recovery) {
      case "previous-database-restored":
        return { code: "DB_RESTORE_ROLLED_BACK" };
      case "previous-database-preserved":
        return { code: "DB_RESTORE_PREVIOUS_PRESERVED" };
      case "active-database-preserved":
        return { code: "DB_RESTORE_ACTIVE_PRESERVED" };
      case "source-backup-preserved":
        return { code: "DB_RESTORE_SOURCE_PRESERVED" };
      case "cleanup-required":
        return { code: "DB_RESTORE_FAILED" };
    }
  }
  if (channel === "app:db-backup:restore") return { code: "DB_RESTORE_FAILED" };
  if (channel.startsWith("app:db-backup:")) return { code: "DB_BACKUP_FAILED" };
  if (isImportChannel(channel)) {
    return /invalid|unsupported|does not contain|missing column|cannot be parsed|malformed/.test(
      normalizedMessage
    )
      ? { code: "IMPORT_INVALID" }
      : { code: "IMPORT_FAILED" };
  }
  if (["db:shopping:restock", "db:shopping:package-intake", "db:shopping:update"].includes(channel)) {
    return errorCode === "shopping-entry-stale" || errorCode === "shopping-entry-not-found"
      ? { code: "RESTOCK_CONFLICT" }
      : { code: "RESTOCK_FAILED" };
  }
  if (isMixChannel(channel)) {
    if (normalizedMessage.includes("legacy premix stock requires review")) {
      return { code: "MIX_LEGACY_STOCK_REVIEW" };
    }
    if (
      /recipe changed|stock changed|stock.*stale|preview changed|requirements are not satisfied|insufficient stock/.test(
        normalizedMessage
      )
    ) {
      return { code: "MIX_STOCK_CONFLICT" };
    }
    return /invalid|not found|unavailable|exceeds|contains no usable|calculated output/.test(
      normalizedMessage
    )
      ? { code: "MIX_INVALID" }
      : { code: "MIX_FAILED" };
  }
  if (
    (channel === "db:ingredients:upsert" || channel === "db:recipe:save") &&
    /ingredient changed|recipe changed/.test(normalizedMessage)
  ) {
    return { code: "WRITE_CONFLICT" };
  }
  return null;
};

import texts from "../../shared/application/location-texts.json";
import backupTexts from "../../shared/application/backup-texts.json";

export const storageAccessFault = (error: unknown): "LOCATION_WRITE_FAILED" | null => {
  if (!(error instanceof Error)) return null;
  const code = Object.getOwnPropertyDescriptor(error, "code")?.value;
  if (typeof code !== "string") return null;
  return ["EACCES", "EPERM", "EROFS", "ENOSPC", "EDQUOT", "SQLITE_FULL"].includes(code) ||
    /^SQLITE_READONLY(?:_[A-Z]+)*$/.test(code)
    ? "LOCATION_WRITE_FAILED"
    : null;
};

export const locationStartupMessage = (error: unknown, language: keyof typeof texts) => {
  const code = error instanceof Error ? Object.getOwnPropertyDescriptor(error, "code")?.value : null;
  if (code === "BACKUP_RECOVERY_REQUIRED") return backupTexts[language].recovery;
  return code === "LOCATION_WRITE_FAILED" || storageAccessFault(error)
    ? texts[language].writeFailed
    : texts[language].startupFailed;
};

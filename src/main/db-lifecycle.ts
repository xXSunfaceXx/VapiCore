import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { readArgValue } from "./cli-args";
import type { VapiDB } from "./db";
import { DB_VERSION, VapiDB as VapiDbCtor } from "./db";
import { createMigrationBackup } from "./db-backup-service";
import {
  cleanupSqliteSidecars,
  DB_PASSWORD_MIN_LENGTH,
  isAtRestDbSecurityMeta,
  isLegacyDbSecurityMeta,
  isPlainSqliteFile,
  readDbSecurityMeta,
  removeFileIfExists,
  resolveDbSecurityPaths,
  verifyDbPassword
} from "./db-security";
import type { AppRuntimeState } from "./main-runtime-state";
import type { DbSecurityStatus } from "../shared/types";
import { VapiDatabaseMigrationRequiredError } from "./db-profile";
import { DB_PROTECTION_WARNING_KEY } from "./db-protection-result";
import { createLocalTotpGate } from "./local-totp-gate";
import { encodeUserError, parseUserError } from "../shared/user-error";

const DB_PASSWORD_FILE_MAX_BYTES = 8 * 1024;

type EnsureMkdirSync = (dirPath: string, label: string, options?: { throwOnError?: boolean }) => boolean;

export type DbLifecycleDeps = {
  getBaseDir: () => string;
  getDbFileName: () => string;
  getDb: () => VapiDB | null;
  setDb: (db: VapiDB | null) => void;
  getAppRuntimeState: () => AppRuntimeState;
  ensureMkdirSync: EnsureMkdirSync;
  logWarn: (message: string, details?: unknown) => void;
  logError: (message: string, details?: unknown) => void;
  formatError: (value: unknown) => string;
  onDbOpened?: (db: VapiDB) => void;
};

export const createDbLifecycle = (deps: DbLifecycleDeps) => {
  let finalizing = false;
  let pendingOperation: Promise<unknown> = Promise.resolve();
  const totp = createLocalTotpGate({
    getDb: () => requireDb(),
    isEncrypted: () => Boolean(getSessionPassword()),
    verifyPassword: (password) => {
      const actual = deps.getAppRuntimeState().dbSessionPassword;
      const supplied = Buffer.from(password, "utf8");
      try {
        return Boolean(
          actual &&
          actual.length === supplied.length &&
          supplied.length > 0 &&
          crypto.timingSafeEqual(actual, supplied)
        );
      } finally {
        supplied.fill(0);
      }
    }
  });

  const assertRunning = () => {
    if (finalizing) {
      throw new Error("Database is shutting down.");
    }
  };

  const runOperation = <Result>(operation: () => Promise<Result>): Promise<Result> => {
    const next = pendingOperation
      .catch(() => undefined)
      .then(() => {
        assertRunning();
        return operation();
      });
    pendingOperation = next;
    return next;
  };

  const dbPaths = () => {
    const rootDir = deps.getBaseDir().trim();
    return resolveDbSecurityPaths(rootDir, deps.getDbFileName());
  };

  const refreshDbSecurityMeta = () => {
    const paths = dbPaths();
    const appRuntimeState = deps.getAppRuntimeState();
    appRuntimeState.dbSecurityMeta = readDbSecurityMeta(paths.metaPath);
    return appRuntimeState.dbSecurityMeta;
  };

  const dbSecurityStatus = (): DbSecurityStatus => {
    const paths = dbPaths();
    const appRuntimeState = deps.getAppRuntimeState();
    const meta = refreshDbSecurityMeta();
    const hasPlainFile = fs.existsSync(paths.plainPath);
    const hasEncryptedFile = fs.existsSync(paths.encryptedPath);
    const hasPageEncryptedFile = hasPlainFile && !isPlainSqliteFile(paths.plainPath);
    const mode: "plain" | "encrypted" =
      meta || hasEncryptedFile || hasPageEncryptedFile ? "encrypted" : "plain";
    const locked =
      !deps.getDb() &&
      (mode === "encrypted" || hasEncryptedFile || appRuntimeState.dbRecoveryPending || totp.required());
    const backupWarning = deps.getDb()?.getAppState(DB_PROTECTION_WARNING_KEY);
    return {
      mode,
      locked,
      hasPlainFile,
      hasEncryptedFile,
      recoveryPending: appRuntimeState.dbRecoveryPending,
      sessionHasPassword: Boolean(
        appRuntimeState.dbSessionPassword && appRuntimeState.dbSessionPassword.length > 0
      ),
      ...(totp.required() ? { totpRequired: true } : {}),
      ...(backupWarning === "enable" || backupWarning === "change" || backupWarning === "disable"
        ? { backupProtectionWarning: backupWarning }
        : {})
    };
  };

  const clearDbSessionPassword = () => {
    const appRuntimeState = deps.getAppRuntimeState();
    if (!appRuntimeState.dbSessionPassword) return;
    appRuntimeState.dbSessionPassword.fill(0);
    appRuntimeState.dbSessionPassword = null;
  };

  const setDbSessionPassword = (password: string) => {
    const appRuntimeState = deps.getAppRuntimeState();
    clearDbSessionPassword();
    appRuntimeState.dbSessionPassword = Buffer.from(password, "utf8");
  };

  const closeDbConnection = () => {
    const db = deps.getDb();
    if (!db) return;
    try {
      db.close();
    } catch (err) {
      deps.logWarn("db:close failed", deps.formatError(err));
    } finally {
      deps.setDb(null);
    }
  };

  const getSessionPassword = () => {
    const password = deps.getAppRuntimeState().dbSessionPassword;
    return password && password.length > 0 ? password.toString("utf8") : null;
  };

  const openDbConnection = async (code = "", requireExisting = false) => {
    assertRunning();
    const paths = dbPaths();
    const meta = refreshDbSecurityMeta();
    const password = getSessionPassword();
    const hasDatabaseFile = fs.existsSync(paths.plainPath);
    if (requireExisting && !hasDatabaseFile) throw new Error("The selected database file no longer exists.");
    const pageEncrypted = hasDatabaseFile && !isPlainSqliteFile(paths.plainPath);
    const atRestEncrypted = isAtRestDbSecurityMeta(meta) || pageEncrypted;
    if (atRestEncrypted && !password)
      throw new Error("Encrypted database requires an active session password.");
    deps.ensureMkdirSync(path.dirname(paths.plainPath), "db:open", { throwOnError: true });
    const open = (requireCurrentSchema: boolean) =>
      new VapiDbCtor(paths.plainPath, atRestEncrypted ? password : null, {
        fileMustExist: hasDatabaseFile || requireExisting,
        requireCurrentSchema
      });
    let openedDb: VapiDB;
    try {
      openedDb = open(hasDatabaseFile);
    } catch (error) {
      if (!(error instanceof VapiDatabaseMigrationRequiredError)) throw error;
      await createMigrationBackup({
        dbPath: paths.plainPath,
        targetVersion: DB_VERSION,
        password,
        atRestEncrypted
      });
      assertRunning();
      openedDb = open(false);
    }
    try {
      totp.authorize(openedDb, code);
    } catch (error) {
      openedDb.close();
      throw error;
    }
    deps.setDb(openedDb);
    try {
      deps.onDbOpened?.(openedDb);
    } catch (error) {
      closeDbConnection();
      throw error;
    }
  };

  const ensurePasswordForEncryption = (passwordRaw: string) => {
    const password = String(passwordRaw ?? "");
    if (!password) {
      throw new Error("Password is required.");
    }
    if (password.length < DB_PASSWORD_MIN_LENGTH) {
      throw new Error(`Password too short (minimum ${DB_PASSWORD_MIN_LENGTH} characters).`);
    }
    return password;
  };

  const requireDb = () => {
    assertRunning();
    const db = deps.getDb();
    if (!db) {
      if (dbSecurityStatus().locked) {
        throw new Error(encodeUserError({ code: "DB_LOCKED" }));
      }
      throw new Error("Database is not initialized.");
    }
    return db;
  };

  const enableDbEncryption = async (passwordRaw: string) => {
    const db = requireDb();
    const appRuntimeState = deps.getAppRuntimeState();
    const password = ensurePasswordForEncryption(passwordRaw);
    const paths = dbPaths();
    db.enableAtRestEncryption(password);
    removeFileIfExists(paths.metaPath);
    appRuntimeState.dbSecurityMeta = null;
    setDbSessionPassword(password);
    appRuntimeState.dbRecoveryPending = false;
    removeFileIfExists(paths.encryptedPath);
    return dbSecurityStatus();
  };

  const disableDbEncryption = async () => {
    const db = requireDb();
    if (totp.status().enabled) throw new Error(encodeUserError({ code: "DB_TOTP_DISABLE_FIRST" }));
    const appRuntimeState = deps.getAppRuntimeState();
    const paths = dbPaths();
    if (dbSecurityStatus().mode === "encrypted") db.disableAtRestEncryption();
    removeFileIfExists(paths.metaPath);
    removeFileIfExists(paths.encryptedPath);
    appRuntimeState.dbSecurityMeta = null;
    clearDbSessionPassword();
    appRuntimeState.dbRecoveryPending = false;
    return dbSecurityStatus();
  };

  const changeDbEncryptionPassword = async (currentPasswordRaw: string, newPasswordRaw: string) => {
    const db = requireDb();
    const appRuntimeState = deps.getAppRuntimeState();
    const currentPassword = String(currentPasswordRaw ?? "");
    const newPassword = ensurePasswordForEncryption(newPasswordRaw);
    const paths = dbPaths();
    if (dbSecurityStatus().mode !== "encrypted") {
      throw new Error("Database password can only be changed for an encrypted database.");
    }
    const activePassword = getSessionPassword();
    const currentBuffer = Buffer.from(currentPassword, "utf8");
    const activeBuffer = Buffer.from(activePassword ?? "", "utf8");
    const passwordMatches =
      currentBuffer.length === activeBuffer.length &&
      currentBuffer.length > 0 &&
      crypto.timingSafeEqual(currentBuffer, activeBuffer);
    currentBuffer.fill(0);
    activeBuffer.fill(0);
    if (!passwordMatches) {
      throw new Error("Current password is invalid.");
    }
    if (currentPassword === newPassword) {
      throw new Error("New password must differ from the current password.");
    }

    db.changeAtRestEncryptionPassword(newPassword);
    removeFileIfExists(paths.metaPath);
    appRuntimeState.dbSecurityMeta = null;
    setDbSessionPassword(newPassword);
    return dbSecurityStatus();
  };

  const unlockDbWithPassword = async (passwordRaw: string, code = "") => {
    const appRuntimeState = deps.getAppRuntimeState();
    const password = String(passwordRaw ?? "");
    if (!password) {
      throw new Error("Password is required.");
    }
    const paths = dbPaths();
    const meta = refreshDbSecurityMeta();
    const hasEncryptedFile = fs.existsSync(paths.encryptedPath);
    const hasPlainFile = fs.existsSync(paths.plainPath);
    const hasPageEncryptedFile = hasPlainFile && !isPlainSqliteFile(paths.plainPath);

    if (isLegacyDbSecurityMeta(meta) || (hasEncryptedFile && !hasPageEncryptedFile)) {
      throw new Error(
        "Legacy AES database profiles are not supported. The original files have not been changed."
      );
    }
    if (deps.getDb()) throw new Error("Database is already unlocked.");

    if (!meta && !hasEncryptedFile && hasPlainFile && !hasPageEncryptedFile && !deps.getDb()) {
      await openDbConnection();
      return dbSecurityStatus();
    }

    if (meta) {
      const matches = await verifyDbPassword(meta, password);
      assertRunning();
      if (!matches) {
        throw new Error("Invalid password.");
      }
    }

    setDbSessionPassword(password);
    try {
      if (isAtRestDbSecurityMeta(meta) || hasPageEncryptedFile) {
        if (!hasPlainFile) throw new Error("Encrypted database file is missing.");
        if (!hasPageEncryptedFile) {
          await createMigrationBackup({
            dbPath: paths.plainPath,
            targetVersion: DB_VERSION + 1,
            password,
            atRestEncrypted: false
          });
          assertRunning();
          const openedDb = new VapiDbCtor(paths.plainPath, null, { fileMustExist: true });
          try {
            openedDb.enableAtRestEncryption(password);
            totp.authorize(openedDb, code);
            deps.setDb(openedDb);
            deps.onDbOpened?.(openedDb);
          } catch (error) {
            openedDb.close();
            deps.setDb(null);
            throw error;
          }
        } else {
          await openDbConnection(code);
        }
      } else {
        throw new Error("Encrypted database file is missing.");
      }
    } catch (error) {
      clearDbSessionPassword();
      throw error;
    }
    removeFileIfExists(paths.metaPath);
    appRuntimeState.dbSecurityMeta = null;
    appRuntimeState.dbRecoveryPending = false;
    return dbSecurityStatus();
  };

  const readDbPasswordFromFile = (rawPath: string) => {
    const trimmedPath = String(rawPath ?? "").trim();
    if (!trimmedPath) {
      throw new Error("DB password file path is missing.");
    }

    const resolvedPath = path.resolve(trimmedPath);
    const stat = fs.statSync(resolvedPath);
    if (!stat.isFile()) {
      throw new Error("DB password file path must point to a file.");
    }
    if (stat.size <= 0) {
      throw new Error("DB password file is empty.");
    }
    if (stat.size > DB_PASSWORD_FILE_MAX_BYTES) {
      throw new Error("DB password file exceeds allowed size.");
    }

    if (process.platform !== "win32" && (stat.mode & 0o077) !== 0) {
      deps.logWarn("db:password-file:insecure-permissions", {
        path: resolvedPath,
        mode: stat.mode & 0o777
      });
    }

    const value = fs.readFileSync(resolvedPath, "utf8").replace(/[\r\n]+$/g, "");
    if (!value) {
      throw new Error("DB password file is empty.");
    }
    return value;
  };

  const initializeDatabase = async (requireExisting = false) => {
    const appRuntimeState = deps.getAppRuntimeState();
    const paths = dbPaths();
    appRuntimeState.dbSecurityMeta = readDbSecurityMeta(paths.metaPath);
    const hasEncryptedFile = fs.existsSync(paths.encryptedPath);
    const hasPlainFile = fs.existsSync(paths.plainPath);
    if (requireExisting && !hasPlainFile) throw new Error("The selected database file no longer exists.");
    const hasPageEncryptedFile = hasPlainFile && !isPlainSqliteFile(paths.plainPath);
    if (
      isLegacyDbSecurityMeta(appRuntimeState.dbSecurityMeta) ||
      (hasEncryptedFile && !hasPageEncryptedFile)
    ) {
      throw new Error(
        "Legacy AES database profiles are not supported. The original files have not been changed."
      );
    }
    const encryptedMode = Boolean(appRuntimeState.dbSecurityMeta) || hasEncryptedFile || hasPageEncryptedFile;
    appRuntimeState.dbRecoveryPending = false;

    if (!encryptedMode) {
      await openDbConnection("", requireExisting);
      return;
    }

    const cliPasswordFile = readArgValue(process.argv.slice(1), "--db-password-file");
    const envPasswordFile = String(process.env.VAPICORE_DB_PASSWORD_FILE ?? "").trim();
    const passwordFilePath = cliPasswordFile || envPasswordFile;
    if (passwordFilePath) {
      const filePassword = readDbPasswordFromFile(passwordFilePath);
      await unlockDbWithPassword(filePassword);
      return;
    }

    const sessionPassword = getSessionPassword();
    if (sessionPassword) {
      await unlockDbWithPassword(sessionPassword);
      return;
    }

    if (process.env.VAPICORE_DB_PASSWORD) {
      deps.logWarn("db:password-env-deprecated", {
        hint: "Use --db-password-file or VAPICORE_DB_PASSWORD_FILE."
      });
    }
    if (appRuntimeState.dbSecurityMeta && hasPlainFile && !hasEncryptedFile && !hasPageEncryptedFile) {
      appRuntimeState.dbRecoveryPending = true;
    }
    deps.setDb(null);
  };

  const initDatabase = async (requireExisting = false) => {
    try {
      await initializeDatabase(requireExisting);
    } catch (error) {
      if (parseUserError(error)?.code !== "DB_TOTP_REQUIRED") throw error;
      deps.setDb(null);
      clearDbSessionPassword();
    }
  };

  const finalizeDatabaseForShutdown = async (signal?: AbortSignal) => {
    finalizing = true;
    await pendingOperation.catch(() => undefined);
    signal?.throwIfAborted();
    const appRuntimeState = deps.getAppRuntimeState();
    const paths = dbPaths();
    const status = dbSecurityStatus();
    try {
      closeDbConnection();
      if (status.mode === "plain") {
        cleanupSqliteSidecars(paths.plainPath);
      } else if (fs.existsSync(paths.plainPath) && isPlainSqliteFile(paths.plainPath)) {
        throw new Error("Database protection requires recovery: the primary database is not encrypted.");
      }
      appRuntimeState.dbRecoveryPending = false;
    } finally {
      clearDbSessionPassword();
      totp.dispose();
    }
  };

  return {
    dbPaths,
    dbSecurityStatus,
    getSessionPassword,
    ensurePasswordForEncryption,
    closeDbConnection,
    requireDb,
    totp,
    initDatabase: (options?: { requireExisting?: boolean }) =>
      runOperation(() => initDatabase(options?.requireExisting === true)),
    unlockDbWithPassword: (password: string, code?: string) =>
      runOperation(() => unlockDbWithPassword(password, code)),
    enableDbEncryption: (password: string) => runOperation(() => enableDbEncryption(password)),
    changeDbEncryptionPassword: (currentPassword: string, newPassword: string) =>
      runOperation(() => changeDbEncryptionPassword(currentPassword, newPassword)),
    disableDbEncryption: () => runOperation(disableDbEncryption),
    finalizeDatabaseForShutdown
  };
};

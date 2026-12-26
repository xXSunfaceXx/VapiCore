import fs from "node:fs";
import path from "node:path";
import type { DbBackupEntry, DbBackupInterval, DbSecurityStatus } from "../shared/types";
import type { VapiDB } from "./db";
import {
  cleanupSqliteSidecars,
  encryptDatabaseFile,
  isPlainSqliteFile,
  stageEncryptedBackup,
  readEncryptedBackup,
  removeFileIfExists
} from "./db-security";
import {
  assertSqliteReadable,
  backupSqliteDatabase,
  configureSqlCipher,
  copySqliteFileSnapshot,
  openSqliteDatabase
} from "./sqlite-driver";
import { randomUUID } from "node:crypto";
import { inspectOpenVapiDatabase } from "./db-profile";
import { inspectProtectedSnapshot, restoreProtectedSnapshot } from "./backup-snapshot";
import { createBackupProtection } from "./backup-protection";
import { setPrivateMode } from "./private-permissions";
import {
  descriptorRevision,
  readFactorManifest,
  FACTOR_SUFFIX,
  type FactorManifest
} from "./database-factor/crypto";
import { exportDatabaseZip } from "./database-backup-zip";
import { writeFactorManifest } from "./database-factor/service";
import {
  beginDatabaseRestore,
  syncFile,
  syncDirectory,
  hasPendingDatabaseRestore,
  RESTORE_JOURNAL,
  type RestoreReplacement
} from "./database-restore";

const BACKUP_FILE_PATTERN = /\.backup\.db(?:\.enc)?$/i;
const DAY_MS = 24 * 60 * 60 * 1000;
const BACKUP_INTERVAL_MS: Record<Exclude<DbBackupInterval, "disabled">, number> = {
  hourly: 60 * 60 * 1000,
  daily: DAY_MS,
  weekly: 7 * DAY_MS,
  monthly: 30 * DAY_MS
};

const padTimestampPart = (value: number) => String(value).padStart(2, "0");

const timestampSegment = (date: Date) =>
  [padTimestampPart(date.getUTCDate()), padTimestampPart(date.getUTCMonth() + 1), date.getUTCFullYear()].join(
    "-"
  ) +
  `_${padTimestampPart(date.getUTCHours())}-${padTimestampPart(date.getUTCMinutes())}-${padTimestampPart(date.getUTCSeconds())}`;

const LEGACY_ENCRYPTED_CONTAINER_PREFIX = '{"kind":"vapicore-db-encrypted"';

const readFilePrefix = (filePath: string, maxBytes = 64) => {
  const fd = fs.openSync(filePath, "r");
  try {
    const buffer = Buffer.alloc(maxBytes);
    const bytesRead = fs.readSync(fd, buffer, 0, maxBytes, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    fs.closeSync(fd);
  }
};

const isLegacyEncryptedContainer = (filePath: string) =>
  readFilePrefix(filePath, LEGACY_ENCRYPTED_CONTAINER_PREFIX.length).toString("utf8") ===
  LEGACY_ENCRYPTED_CONTAINER_PREFIX;

const assertHealthySqlite = (filePath: string, password?: string | null) => {
  if (
    fs.statSync(filePath).size === 0 ||
    ["-wal", "-shm", "-journal"].some((suffix) => fs.lstatSync(filePath + suffix, { throwIfNoEntry: false }))
  ) {
    throw new Error("Expected a complete standalone SQLite snapshot.");
  }
  const db = openSqliteDatabase(filePath, { readonly: true, fileMustExist: true }, password);
  try {
    const result = db.pragma("quick_check", { simple: true });
    if (result !== "ok") throw new Error(`SQLite integrity check failed (${String(result)}).`);
  } finally {
    db.close();
    cleanupSqliteSidecars(filePath);
  }
};

export type DbBackupWriteFileOps = {
  existsSync: (filePath: string) => boolean;
  copyFile: (sourcePath: string, targetPath: string) => Promise<void>;
  rename: (sourcePath: string, targetPath: string) => Promise<void>;
  chmod: (filePath: string, mode: number) => Promise<void>;
  utimes: (filePath: string, atime: Date, mtime: Date) => Promise<void>;
  removeFileIfExists: (filePath: string) => void;
};

const resolveBackupWriteFileOps = (overrides?: Partial<DbBackupWriteFileOps>): DbBackupWriteFileOps => ({
  existsSync: overrides?.existsSync ?? fs.existsSync,
  copyFile: overrides?.copyFile ?? fs.promises.copyFile,
  rename: overrides?.rename ?? fs.promises.rename,
  chmod: overrides?.chmod ?? setPrivateMode,
  utimes: overrides?.utimes ?? fs.promises.utimes,
  removeFileIfExists: overrides?.removeFileIfExists ?? removeFileIfExists
});

const assertHealthyBackup = async (filePath: string, password: string | null) => {
  if (!isLegacyEncryptedContainer(filePath)) {
    assertHealthySqlite(filePath, password);
    return;
  }
  if (!password) throw new Error("Encrypted database backup requires a password for verification.");
  await inspectProtectedSnapshot(filePath, password);
};

// Publish only new companions here. Holding the exclusive file open prevents
// inode reuse while rename is outstanding. An ambiguous outcome keeps both files.
async function publishNewBackup(
  stage: string,
  target: string,
  fileOps: DbBackupWriteFileOps,
  manifest: FactorManifest | null
) {
  const companion = target + FACTOR_SUFFIX;
  const stat = (name: string) => fs.lstatSync(name, { bigint: true, throwIfNoEntry: false });
  if (stat(target) || stat(companion)) throw new Error("Backup target changed.");
  if (!manifest) return fileOps.rename(stage, target);

  const bytes = Buffer.from(JSON.stringify(manifest) + "\n");
  const fd = fs.openSync(companion, "wx+", 0o600);
  let written = false;
  try {
    fs.writeFileSync(fd, bytes);
    written = true;
    fs.fsyncSync(fd);
    syncDirectory(path.dirname(companion));
    await fileOps.rename(stage, target);
  } catch (error) {
    const own = fs.fstatSync(fd, { bigint: true });
    const current = stat(companion);
    if (
      current?.isFile() &&
      current.nlink === 1n &&
      own.nlink === 1n &&
      current.dev === own.dev &&
      current.ino === own.ino &&
      (written ? current.size === BigInt(bytes.length) : current.size <= BigInt(bytes.length)) &&
      stat(stage)?.isFile() &&
      !stat(target)
    ) {
      // An interrupted write may have published only a prefix, including zero bytes.
      const observed = Buffer.alloc(Number(current.size));
      if (
        fs.readSync(fd, observed, 0, observed.length, 0) === observed.length &&
        observed.equals(bytes.subarray(0, observed.length))
      ) {
        fs.unlinkSync(companion);
        syncDirectory(path.dirname(companion));
      }
    }
    throw error;
  } finally {
    fs.closeSync(fd);
  }
}

const publishBackupFile = async (
  stagingPath: string,
  targetPath: string,
  fileOps: DbBackupWriteFileOps,
  manifest: FactorManifest | null
): Promise<void> => {
  await fileOps.chmod(stagingPath, 0o600);
  if (!fileOps.existsSync(targetPath)) return publishNewBackup(stagingPath, targetPath, fileOps, manifest);

  const displacedPath = targetPath + ".invalid-" + randomUUID();
  const previousManifest = readFactorManifest(targetPath);
  await writeFactorManifest(displacedPath, previousManifest);
  await fileOps.rename(targetPath, displacedPath);
  try {
    await writeFactorManifest(targetPath, manifest);
    await fileOps.rename(stagingPath, targetPath);
  } catch (error) {
    if (fileOps.existsSync(targetPath)) fileOps.removeFileIfExists(targetPath);
    try {
      await fileOps.rename(displacedPath, targetPath);
      await writeFactorManifest(targetPath, previousManifest);
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], "Backup publication and rollback both failed.");
    }
    throw error;
  }
  fileOps.removeFileIfExists(displacedPath);
  removeFileIfExists(displacedPath + FACTOR_SUFFIX);
};

export const createMigrationBackup = async (args: {
  dbPath: string;
  targetVersion: number;
  password?: string | null;
  atRestEncrypted?: boolean;
  fileOps?: Partial<DbBackupWriteFileOps>;
}) => {
  if (!fs.existsSync(args.dbPath)) return null;
  const fileOps = resolveBackupWriteFileOps(args.fileOps);
  const source = openSqliteDatabase(
    args.dbPath,
    { fileMustExist: true },
    args.atRestEncrypted ? args.password : null
  );
  try {
    const { schemaVersion: currentVersion } = inspectOpenVapiDatabase(source, args.targetVersion, {
      access: "write"
    });
    if (currentVersion === null) throw new Error("Missing schema for migration backup.");
    if (currentVersion >= args.targetVersion) return null;
    const manifest = readFactorManifest(args.dbPath);
    const baseTarget = `${args.dbPath}.v${currentVersion}.backup.db`;
    const targetPath = args.password ? `${baseTarget}.enc` : baseTarget;
    if (fileOps.existsSync(targetPath)) {
      let reusable = true;
      try {
        await assertHealthyBackup(targetPath, args.password ?? null);
        reusable = descriptorRevision(readFactorManifest(targetPath)) === descriptorRevision(manifest);
      } catch {
        reusable = false;
      }
      if (reusable) {
        await fileOps.chmod(targetPath, 0o600);
        return targetPath;
      }
    }
    const workspace = await fs.promises.mkdtemp(path.join(path.dirname(args.dbPath), ".vapicore-migration-"));
    const stagingPath = path.join(workspace, "snapshot.db" + (args.password ? ".enc" : ""));
    const plainSnapshotPath = path.join(workspace, "plain.db");
    try {
      if (args.atRestEncrypted) {
        copySqliteFileSnapshot(source, stagingPath);
        await assertHealthyBackup(stagingPath, args.password ?? null);
      } else if (args.password) {
        await backupSqliteDatabase(source, plainSnapshotPath);
        assertHealthySqlite(plainSnapshotPath);
        await encryptDatabaseFile(plainSnapshotPath, stagingPath, args.password);
        await assertHealthyBackup(stagingPath, args.password);
      } else {
        await backupSqliteDatabase(source, stagingPath);
        await assertHealthyBackup(stagingPath, null);
      }
      if (descriptorRevision(readFactorManifest(args.dbPath)) !== descriptorRevision(manifest))
        throw new Error("Database access metadata changed during migration backup.");
      await publishBackupFile(stagingPath, targetPath, fileOps, manifest);
      return targetPath;
    } finally {
      fileOps.removeFileIfExists(stagingPath);
      fileOps.removeFileIfExists(plainSnapshotPath);
      await fs.promises.rmdir(workspace);
    }
  } finally {
    source.close();
  }
};

export type BackupContentRestore = {
  replacement: RestoreReplacement;
  verifyCurrent: () => Promise<void>;
  discardStaging: () => Promise<void>;
};

type DbBackupServiceDeps = {
  getBaseDir: () => string;
  getDbFileName: () => string;
  getLanguage: () => string;
  getDb: () => VapiDB | null;
  getDbSecurityStatus: () => DbSecurityStatus;
  getSessionPassword: () => string | null;
  readSessionManifest?: () => FactorManifest | null;
  closeDb: () => void;
  initDb: () => Promise<void>;
  getBackupInterval?: () => DbBackupInterval;
  backupFileOps?: Partial<DbBackupWriteFileOps>;
  restoreFileOps?: Partial<DbBackupRestoreFileOps>;
  now?: () => Date;
  rotation?: number;
  prepareSnapshot?: (snapshot: string, password: string | null) => Promise<void>;
  prepareRestore?: (snapshot: string, password: string | null) => Promise<BackupContentRestore | null>;
};

type DbBackupRestoreFileOps = {
  existsSync: (filePath: string) => boolean;
  copyFile: (sourcePath: string, targetPath: string) => Promise<void>;
  rename: (sourcePath: string, targetPath: string) => Promise<void>;
  removeFileIfExists: (filePath: string) => void;
};

export type DbBackupRestoreStage =
  | "staging_ready"
  | "rollback_created"
  | "replacement_installed"
  | "replacement_opened";

export type DbBackupRestoreRecovery =
  | "previous-database-restored"
  | "previous-database-preserved"
  | "active-database-preserved"
  | "source-backup-preserved"
  | "cleanup-required";

export class DbBackupRestoreError extends Error {
  readonly code = "db-backup-restore-failed";

  constructor(
    message: string,
    readonly stage: DbBackupRestoreStage,
    readonly recovery: DbBackupRestoreRecovery,
    readonly recoveryPath: string,
    cause: unknown
  ) {
    super(message, { cause });
    this.name = "DbBackupRestoreError";
  }
}

export const createDbBackupService = (deps: DbBackupServiceDeps) => {
  let pendingOperation: Promise<unknown> = Promise.resolve();
  const runExclusive = <Result>(operation: () => Promise<Result>): Promise<Result> => {
    const next = pendingOperation.catch(() => undefined).then(operation);
    pendingOperation = next;
    return next;
  };
  const backupDir = () => path.join(deps.getBaseDir(), "backups");
  const now = () => (deps.now ?? (() => new Date()))();
  const backupInterval = () => deps.getBackupInterval?.() ?? "monthly";
  const activeBackupPrefix = () => `${path.basename(deps.getDbFileName())}.`;
  const backupFileOps = resolveBackupWriteFileOps(deps.backupFileOps);
  const restoreFileOps: DbBackupRestoreFileOps = {
    existsSync: deps.restoreFileOps?.existsSync ?? fs.existsSync,
    copyFile: deps.restoreFileOps?.copyFile ?? fs.promises.copyFile,
    rename: deps.restoreFileOps?.rename ?? ((source, target) => fs.promises.rename(source, target)),
    removeFileIfExists: deps.restoreFileOps?.removeFileIfExists ?? removeFileIfExists
  };

  const listBackups = (): DbBackupEntry[] => {
    const dir = backupDir();
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && BACKUP_FILE_PATTERN.test(entry.name))
      .map((entry) => {
        const filePath = path.join(dir, entry.name);
        const stat = fs.statSync(filePath);
        return {
          id: entry.name,
          fileName: entry.name,
          createdAt: stat.mtime.toISOString(),
          sizeBytes: stat.size,
          encrypted: entry.name.toLowerCase().endsWith(".enc")
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  };

  const rotate = (confirmedFile: string) => {
    const keep = Math.max(1, deps.rotation ?? 7);
    for (const entry of listBackups()
      .filter((row) => row.fileName !== confirmedFile)
      .slice(keep - 1)) {
      backupFileOps.removeFileIfExists(path.join(backupDir(), entry.fileName));
      removeFileIfExists(path.join(backupDir(), entry.fileName) + FACTOR_SUFFIX);
    }
  };

  const latestActiveBackup = () =>
    listBackups().find((entry) => entry.fileName.startsWith(activeBackupPrefix())) ?? null;

  const verifyProtection = async (password: string | null) => {
    for (const directory of [deps.getBaseDir(), backupDir()]) {
      if (!fs.existsSync(directory)) continue;
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (!entry.isFile() || !BACKUP_FILE_PATTERN.test(entry.name)) continue;
        if (
          directory === deps.getBaseDir() &&
          entry.name.toLowerCase() === deps.getDbFileName().toLowerCase()
        )
          continue;
        if (entry.name.toLowerCase().endsWith(".enc") !== Boolean(password)) {
          throw new Error("A database backup still uses a different protection mode.");
        }
        await assertHealthyBackup(path.join(directory, entry.name), password);
      }
    }
  };

  const millisecondsUntilNextBackup = () => {
    const interval = backupInterval();
    if (interval === "disabled") return null;
    const latest = latestActiveBackup();
    if (!latest) return 0;
    const lastCreatedAt = Date.parse(latest.createdAt);
    if (!Number.isFinite(lastCreatedAt)) return 0;
    return Math.max(0, BACKUP_INTERVAL_MS[interval] - (now().getTime() - lastCreatedAt));
  };

  const protection = createBackupProtection(deps.getBaseDir, deps.getDbFileName);

  const encryptBackup = (password: string) => async (source: string, stage: string) => {
    assertHealthySqlite(source);
    await stageEncryptedBackup(await fs.promises.readFile(source), stage, password);
  };

  const transformEncryptedBackup = async (
    source: string,
    stage: string,
    currentPassword: string,
    newPassword: string | null
  ) => {
    if (isLegacyEncryptedContainer(source)) {
      const data = await readEncryptedBackup(source, currentPassword);
      if (newPassword === null) {
        try {
          await fs.promises.writeFile(stage, data, { flag: "wx", mode: 0o600 });
        } finally {
          data.fill(0);
        }
      } else await stageEncryptedBackup(data, stage, newPassword);
    } else {
      await fs.promises.copyFile(source, stage, fs.constants.COPYFILE_EXCL);
      const db = openSqliteDatabase(stage, { fileMustExist: true }, currentPassword);
      try {
        db.pragma("wal_checkpoint(TRUNCATE)");
        db.pragma("journal_mode = DELETE");
        configureSqlCipher(db);
        db.rekey(newPassword === null ? Buffer.alloc(0) : Buffer.from(newPassword, "utf8"));
        assertSqliteReadable(db);
      } finally {
        db.close();
      }
    }
    await setPrivateMode(stage, 0o600);
    await assertHealthyBackup(stage, newPassword);
  };

  const prepareRekey = (
    currentPassword: string,
    newPassword: string,
    final?: FactorManifest | null,
    transitional?: FactorManifest | null
  ) =>
    currentPassword === newPassword
      ? protection.begin(
          "companion",
          (source) => assertHealthyBackup(source, currentPassword),
          final,
          transitional
        )
      : protection.begin(
          "rekey",
          (source, stage) => transformEncryptedBackup(source, stage, currentPassword, newPassword),
          final,
          transitional
        );

  const activeBackupPassword = () => {
    if (deps.getDbSecurityStatus().mode === "plain") return null;
    const password = deps.getSessionPassword();
    if (!password) throw new Error("Encrypted database backup requires the active session password.");
    return password;
  };

  const createSnapshot = async (db: VapiDB, snapshotPath: string, password: string | null) => {
    if (password) db.copyFileSnapshot(snapshotPath);
    else await db.backup(snapshotPath);
    await assertHealthyBackup(snapshotPath, password);
    if (deps.prepareSnapshot) {
      await deps.prepareSnapshot(snapshotPath, password);
      await assertHealthyBackup(snapshotPath, password);
    }
  };

  const captureSource = () => {
    const directory = deps.getBaseDir();
    const databaseName = deps.getDbFileName();
    const source = path.join(directory, databaseName);
    const identity = () => {
      const stat = fs.lstatSync(source, { bigint: true });
      if (!stat.isFile() || stat.nlink !== 1n) throw new Error("Unsafe database source.");
      return [stat.dev, stat.ino].join(":");
    };
    const original = identity();
    const readManifest = deps.readSessionManifest ?? (() => readFactorManifest(source));
    const password = activeBackupPassword();
    const manifest = readManifest();
    if (manifest && !password) throw new Error("Plain database has unexpected factor metadata.");
    const verifySource = () => {
      if (identity() !== original || descriptorRevision(readManifest()) !== descriptorRevision(manifest))
        throw new Error("Database or access metadata changed during backup.");
    };
    return { directory, databaseName, password, manifest, verifySource };
  };

  const exportZip = async (destination: string) => {
    const db = deps.getDb();
    if (!db || deps.getDbSecurityStatus().locked || protection.pending())
      throw new Error("Database is unavailable for ZIP backup.");
    const { directory, databaseName, password, manifest, verifySource } = captureSource();
    await exportDatabaseZip({
      destination,
      directory,
      databaseName,
      language: deps.getLanguage(),
      encrypted: password !== null,
      manifest,
      createSnapshot: (snapshot) => createSnapshot(db, snapshot, password),
      verifySource
    });
  };

  const createAutomaticBackup = async (force = false) => {
    const current = now();
    const interval = backupInterval();
    if (!force && interval === "disabled") return null;
    const latest = latestActiveBackup();
    if (
      !force &&
      interval !== "disabled" &&
      latest &&
      current.getTime() - Date.parse(latest.createdAt) < BACKUP_INTERVAL_MS[interval]
    ) {
      return latest;
    }
    const db = deps.getDb();
    if (!db) return null;
    if (protection.pending()) throw new Error("Backup protection is incomplete.");
    const { password, manifest, verifySource } = captureSource();
    if (password && protection.hasUnprotected()) {
      await protection.begin("encrypt");
      verifySource();
      await protection.finish((file) => assertHealthyBackup(file, password), encryptBackup(password));
      verifySource();
    }
    const dir = backupDir();
    await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
    await setPrivateMode(dir, 0o700);
    const stem = `${path.basename(deps.getDbFileName())}.${timestampSegment(current)}.backup.db`;
    const snapshotPath = path.join(dir, `.${stem}.tmp-${randomUUID()}`);
    const targetPath = (() => {
      const suffix = password ? ".backup.db.enc" : ".backup.db";
      const prefix = stem.slice(0, -".backup.db".length);
      for (let sequence = 1; sequence < 10_000; sequence += 1) {
        const candidateName = sequence === 1 ? `${prefix}${suffix}` : `${prefix}_${sequence}${suffix}`;
        const candidatePath = path.join(dir, candidateName);
        if (
          !backupFileOps.existsSync(candidatePath) &&
          !backupFileOps.existsSync(candidatePath + FACTOR_SUFFIX)
        )
          return candidatePath;
      }
      throw new Error("Could not allocate a unique database backup file name.");
    })();
    try {
      await createSnapshot(db, snapshotPath, password);
      await backupFileOps.utimes(snapshotPath, current, current);
      syncFile(snapshotPath);
      verifySource();
      await backupFileOps.chmod(snapshotPath, 0o600);
      await publishNewBackup(snapshotPath, targetPath, backupFileOps, manifest);
      syncDirectory(dir);
      await assertHealthyBackup(targetPath, password);
      verifySource();
      if (descriptorRevision(readFactorManifest(targetPath)) !== descriptorRevision(manifest))
        throw new Error("Incomplete backup pair.");
    } finally {
      backupFileOps.removeFileIfExists(snapshotPath);
    }
    rotate(path.basename(targetPath));
    return listBackups().find((entry) => entry.fileName === path.basename(targetPath)) ?? null;
  };

  const restoreBackup = async (backupId: string) => {
    const safeId = path.basename(backupId);
    if (safeId !== backupId || !BACKUP_FILE_PATTERN.test(safeId))
      throw new Error("Invalid backup identifier.");
    const sourcePath = path.join(backupDir(), safeId);
    if (!fs.existsSync(sourcePath)) throw new Error("Backup file not found.");
    const encrypted = safeId.toLowerCase().endsWith(".enc");
    const status = deps.getDbSecurityStatus();
    if (encrypted !== (status.mode === "encrypted")) {
      throw new Error("Backup encryption mode does not match the active database mode.");
    }
    // The active session's companion must remain usable for the next login.
    // An older backup may legitimately have a different portable certificate.
    const { password, verifySource } = captureSource();

    const dbPath = path.join(deps.getBaseDir(), deps.getDbFileName());
    const restoreId = randomUUID();
    const stagingPath = `${dbPath}.restore-${restoreId}`;
    const rollbackPath = `${dbPath}.restore-rollback-${restoreId}`;
    let content: BackupContentRestore | null = null;
    let transaction: Awaited<ReturnType<typeof beginDatabaseRestore>> | null = null;
    try {
      if (password && isLegacyEncryptedContainer(sourcePath)) {
        await restoreProtectedSnapshot(sourcePath, stagingPath, password);
      } else {
        if (password && isPlainSqliteFile(sourcePath)) throw new Error("Unprotected backup.");
        await restoreFileOps.copyFile(sourcePath, stagingPath);
      }
      assertHealthySqlite(stagingPath, password);

      content = (await deps.prepareRestore?.(stagingPath, password)) ?? null;
      let stage: DbBackupRestoreStage = "staging_ready";
      await content?.verifyCurrent();
      verifySource();
      deps.closeDb();
      try {
        cleanupSqliteSidecars(dbPath);
        transaction = await beginDatabaseRestore(
          deps.getBaseDir(),
          deps.getDbFileName(),
          [
            { target: dbPath, staged: stagingPath, previous: rollbackPath },
            ...(content ? [content.replacement] : [])
          ],
          restoreFileOps
        );
        stage = "rollback_created";
        await transaction.install(0);
        stage = "replacement_installed";
        await deps.initDb();
        if (content) await transaction.install(1);
        await transaction.commit();
        stage = "replacement_opened";
        await transaction.recover(); // A committed journal only retires the previous files.
        return true;
      } catch (error) {
        if (transaction?.committed) {
          throw new DbBackupRestoreError(
            "Database restore completed, but its recovery files require cleanup.",
            "replacement_opened",
            "cleanup-required",
            rollbackPath,
            error
          );
        }
        deps.closeDb();
        try {
          if (transaction) await transaction.recover();
          // If journal publication failed after rename, retain its artifacts for startup recovery.
          else if (hasPendingDatabaseRestore(deps.getBaseDir(), deps.getDbFileName())) throw error;
          await deps.initDb();
        } catch (recoveryError) {
          throw new DbBackupRestoreError(
            "Database restore requires recovery. The previous database and selected backup are retained.",
            stage,
            restoreFileOps.existsSync(rollbackPath)
              ? "previous-database-preserved"
              : "active-database-preserved",
            restoreFileOps.existsSync(rollbackPath) ? rollbackPath : dbPath,
            new AggregateError([error, recoveryError], "Database restore recovery failed.")
          );
        }
        throw new DbBackupRestoreError(
          "Database restore failed. The previous database was restored and reopened.",
          stage,
          "previous-database-restored",
          dbPath,
          error
        );
      }
    } finally {
      // A journal owns both copies until recovery has finished, including failed recovery attempts.
      const journal = path.join(deps.getBaseDir(), RESTORE_JOURNAL);
      if (
        !fs.lstatSync(journal, { throwIfNoEntry: false }) &&
        !fs.lstatSync(journal + ".next", { throwIfNoEntry: false })
      ) {
        restoreFileOps.removeFileIfExists(stagingPath);
        await content?.discardStaging();
      }
    }
  };

  return {
    backupDir,
    protectionPending: protection.pending,
    recoverProtection: () =>
      runExclusive(async () => {
        const password = activeBackupPassword();
        const verify = (file: string) => assertHealthyBackup(file, password);
        if (protection.pending())
          await protection.recover(Boolean(password), verify, encryptBackup(password ?? ""));
        if (password && protection.hasUnprotected()) {
          captureSource();
          await protection.begin("encrypt");
          await protection.finish(verify, encryptBackup(password));
        }
      }),
    needsProtection: () =>
      protection.pending() || (Boolean(activeBackupPassword()) && protection.hasUnprotected()),
    pendingMode: protection.pendingMode,
    listBackups,
    millisecondsUntilNextBackup,
    prepareProtection: (mode: "encrypt" | "decrypt") => runExclusive(() => protection.begin(mode)),
    prepareRekey: (...args: Parameters<typeof prepareRekey>) => runExclusive(() => prepareRekey(...args)),
    finishProtection: (password: string | null, previous?: string) =>
      runExclusive(async () => {
        const prepare = password
          ? encryptBackup(password)
          : previous
            ? (source: string, stage: string) => transformEncryptedBackup(source, stage, previous, null)
            : undefined;
        await protection.finish((file) => assertHealthyBackup(file, password), prepare);
        await verifyProtection(password);
      }),
    createAutomaticBackup: (force = false) => runExclusive(() => createAutomaticBackup(force)),
    exportZip: (destination: string) => runExclusive(() => exportZip(destination)),
    restoreBackup: (backupId: string) => runExclusive(() => restoreBackup(backupId)),
    waitForIdle: async () => {
      await pendingOperation.catch(() => undefined);
    }
  };
};

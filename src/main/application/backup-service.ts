import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { VapiDB } from "../db";
import { DbBackupRestoreError, type createDbBackupService } from "../db-backup-service";
import { DatabaseFactorError, FACTOR_SUFFIX } from "../database-factor/crypto";
import {
  DB_BACKUP_SETTINGS_DB_KEY,
  parseStoredDbBackupInterval,
  persistDbBackupInterval
} from "../db-backup-preferences";
import {
  backupStateSchema,
  backupSettingsSchema,
  backupOperationSchema,
  backupRestoreSchema,
  backupDeleteSchema,
  type BackupFault
} from "../../shared/application/backup-contract";

export class BackupError extends Error {
  constructor(readonly code: BackupFault) {
    super(code);
  }
}
const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function createBackupManager(deps: {
  directory: string;
  database: () => VapiDB;
  databasePath: () => string;
  service: ReturnType<typeof createDbBackupService>;
  now?: () => number;
}) {
  const now = deps.now ?? Date.now;
  const receipts = new Map<string, string>();
  const pendingRemovals = new Map<string, { backup: string; filename: string; revision: string }>();
  let automaticFailure = false;
  const assertDirectory = (directory: string, optional = false) => {
    const stat = fs.lstatSync(directory, { throwIfNoEntry: false });
    if (!stat && optional) return;
    if (!stat || !stat.isDirectory() || stat.isSymbolicLink()) throw new BackupError("BACKUP_UNSAFE");
  };
  const verifyLocation = () => {
    assertDirectory(deps.directory);
    assertDirectory(deps.service.backupDir(), true);
    if (deps.service.protectionPending()) throw new BackupError("BACKUP_PROTECTION_RECOVERY");
    for (const directory of [deps.directory, deps.service.backupDir()]) {
      if (!fs.existsSync(directory)) continue;
      for (const name of fs.readdirSync(directory)) {
        if (!/\.backup\.db(?:\.enc)?$/i.test(name)) continue;
        const stat = fs.lstatSync(path.join(directory, name));
        if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1)
          throw new BackupError("BACKUP_UNSAFE");
      }
    }
  };
  const interval = () =>
    parseStoredDbBackupInterval(deps.database().getAppState(DB_BACKUP_SETTINGS_DB_KEY)) ?? "monthly";
  const revision = () => fingerprint(interval());
  const fileRevision = (filename: string) => {
    const stat = fs.lstatSync(filename, { throwIfNoEntry: false });
    if (!stat) return null;
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) throw new BackupError("BACKUP_UNSAFE");
    return fingerprint([stat.dev, stat.ino, stat.size, stat.ctimeMs, stat.mtimeMs]);
  };
  const assertNotActive = (filename: string) => {
    const candidate = fs.lstatSync(filename, { throwIfNoEntry: false });
    for (const protectedFile of [deps.databasePath(), deps.databasePath() + FACTOR_SUFFIX]) {
      if (path.resolve(filename) === path.resolve(protectedFile)) throw new BackupError("BACKUP_UNSAFE");
      const active = fs.statSync(protectedFile, { throwIfNoEntry: false });
      if (candidate && active && candidate.dev === active.dev && candidate.ino === active.ino)
        throw new BackupError("BACKUP_UNSAFE");
    }
  };
  const entries = () => {
    verifyLocation();
    return deps.service.listBackups().map((entry) => {
      const stat = fs.lstatSync(path.join(deps.service.backupDir(), entry.fileName));
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) throw new BackupError("BACKUP_UNSAFE");
      return {
        id: entry.id,
        createdAt: entry.createdAt,
        sizeBytes: entry.sizeBytes,
        encrypted: entry.encrypted,
        revision: fingerprint([
          entry,
          stat.dev,
          stat.ino,
          stat.ctimeMs,
          stat.mtimeMs,
          fileRevision(path.join(deps.service.backupDir(), entry.fileName) + FACTOR_SUFFIX)
        ])
      };
    });
  };
  const snapshot = () => {
    deps.database();
    const rows = entries();
    const delay = deps.service.millisecondsUntilNextBackup();
    return backupStateSchema.parse({
      interval: interval(),
      revision: revision(),
      entries: rows,
      nextAt: delay === null ? null : new Date(now() + delay).toISOString(),
      automaticFailure
    });
  };
  const previous = (operationId: string, signature: string) => {
    const saved = receipts.get(operationId);
    if (saved && saved !== signature) throw new BackupError("BACKUP_CHANGED");
    return saved !== undefined;
  };
  const remember = (operationId: string, signature: string) => {
    if (receipts.size >= 1000) throw new BackupError("BACKUP_FAILED");
    receipts.set(operationId, signature);
  };
  return {
    interval,
    snapshot,
    verifyLocation,
    setInterval: (input: unknown) => {
      const command = backupSettingsSchema.parse(input);
      const signature = fingerprint(["interval", command]);
      if (!previous(command.operationId, signature)) {
        if (revision() !== command.expectedRevision) throw new BackupError("BACKUP_CHANGED");
        verifyLocation();
        if (receipts.size >= 1000) throw new BackupError("BACKUP_FAILED");
        persistDbBackupInterval(deps.database(), command.interval);
        remember(command.operationId, signature);
      }
      return snapshot();
    },
    create: async (input: unknown) => {
      const command = backupOperationSchema.parse(input);
      const signature = fingerprint(["create", command]);
      if (!previous(command.operationId, signature)) {
        deps.database();
        entries();
        if (receipts.size >= 1000) throw new BackupError("BACKUP_FAILED");
        const created = await deps.service.createAutomaticBackup(true);
        if (!created) throw new BackupError("BACKUP_FAILED");
        remember(command.operationId, signature);
        automaticFailure = false;
      }
      return snapshot();
    },
    exportZip: async (targetPath: string) => {
      deps.database();
      verifyLocation();
      assertNotActive(targetPath);
      try {
        await deps.service.exportZip(targetPath);
      } catch {
        throw new BackupError("BACKUP_FAILED");
      }
    },
    automatic: async () => {
      try {
        deps.database();
        entries();
        await deps.service.createAutomaticBackup();
        automaticFailure = false;
      } catch (error) {
        automaticFailure = true;
        throw error;
      }
    },
    remove: (input: unknown) => {
      const command = backupDeleteSchema.parse(input);
      const signature = fingerprint(["delete", command]);
      deps.database();
      if (!previous(command.operationId, signature)) {
        const entry = entries().find((row) => row.id === command.backupId);
        if (!entry || entry.revision !== command.expectedRevision) throw new BackupError("BACKUP_CHANGED");
        if (receipts.size >= 1000) throw new BackupError("BACKUP_FAILED");
        const filename = path.join(deps.service.backupDir(), entry.id);
        if (path.dirname(filename) !== deps.service.backupDir()) throw new BackupError("BACKUP_UNSAFE");
        const companion = filename + FACTOR_SUFFIX;
        const companionRevision = fileRevision(companion);
        assertNotActive(filename);
        assertNotActive(companion);
        // The receipt is recorded immediately after unlink, before optional companion cleanup.
        // A lost response or cleanup failure must never delete a newly created backup with the same name.
        fs.unlinkSync(filename);
        remember(command.operationId, signature);
        if (companionRevision)
          pendingRemovals.set(command.operationId, {
            backup: filename,
            filename: companion,
            revision: companionRevision
          });
      }
      try {
        const pending = pendingRemovals.get(command.operationId);
        if (pending) {
          verifyLocation();
          if (fs.lstatSync(pending.backup, { throwIfNoEntry: false }))
            throw new BackupError("BACKUP_CHANGED");
          const current = fileRevision(pending.filename);
          if (current !== null) {
            if (current !== pending.revision) throw new BackupError("BACKUP_CHANGED");
            assertNotActive(pending.filename);
            fs.unlinkSync(pending.filename);
          }
          pendingRemovals.delete(command.operationId);
        }
      } catch (error) {
        if (error instanceof BackupError && ["BACKUP_CHANGED", "BACKUP_UNSAFE"].includes(error.code))
          throw error;
        throw new BackupError("BACKUP_DELETE_PENDING");
      }
      try {
        return snapshot();
      } catch {
        throw new BackupError("BACKUP_DELETE_PENDING");
      }
    },
    restore: async (input: unknown) => {
      const command = backupRestoreSchema.parse(input);
      deps.database();
      const entry = entries().find((row) => row.id === command.backupId);
      if (!entry || entry.revision !== command.expectedRevision) throw new BackupError("BACKUP_CHANGED");
      try {
        await deps.service.restoreBackup(entry.id);
        return { cleanupRequired: false };
      } catch (error) {
        if (error instanceof DatabaseFactorError) throw new BackupError("BACKUP_ACCESS_CHANGED");
        if (error instanceof DbBackupRestoreError) {
          if (error.recovery === "cleanup-required") return { cleanupRequired: true };
          if (error.recovery !== "previous-database-restored")
            throw new BackupError("BACKUP_RECOVERY_REQUIRED");
        }
        throw new BackupError("BACKUP_RESTORE_FAILED");
      }
    },
    reset: () => {
      receipts.clear();
      pendingRemovals.clear();
      automaticFailure = false;
    }
  };
}

export function createBackupScheduler(deps: {
  enabled: () => boolean;
  due: () => number | null;
  run: () => Promise<unknown>;
  failed: () => void;
}) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const schedule = () => {
    if (disposed || !deps.enabled()) {
      stop();
      return;
    }
    if (timer) return;
    let delay: number | null;
    try {
      delay = deps.due();
    } catch {
      deps.failed();
      delay = 60_000;
    }
    if (delay === null) return;
    timer = setTimeout(
      () => {
        timer = undefined;
        if (disposed || !deps.enabled()) return;
        void deps.run().catch(deps.failed).finally(schedule);
      },
      Math.min(24 * 60 * 60 * 1000, Math.max(60_000, delay))
    );
    timer.unref?.();
  };
  return {
    schedule,
    stop,
    dispose: () => {
      disposed = true;
      stop();
    }
  };
}

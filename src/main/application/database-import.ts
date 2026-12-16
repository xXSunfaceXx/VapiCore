import fs from "node:fs";
import {
  DatabaseFactorError,
  readFactorManifest,
  descriptorRevision,
  factorInfo,
  type FactorManifest
} from "../database-factor/crypto";
import { writeFactorManifest } from "../database-factor/service";
import path from "node:path";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { VapiDB, DB_VERSION } from "../db";
import { inspectVapiDatabaseFile, VapiDatabaseCompatibilityError } from "../db-profile";
import { ProfileLocationError } from "./profile-location";
import { openSqliteDatabase } from "../sqlite-driver";
import { writePrivateFileAtomic } from "../private-files";
import { setPrivateModeSync } from "../private-permissions";
import { FIRST_RUN_PREFS_FILE_NAME } from "../first-run-profile-preferences";
import { databaseFileNameSchema } from "../../shared/application/database-file-contract";
import {
  defaultWorkspacePreferences,
  readWorkspacePreferences
} from "../../shared/application/workspace-contract";
import { writeDatabaseFileName } from "./database-file";
import { createProfileBackupContent } from "./profile-backup-content";
import type {
  DatabaseImportCommand,
  DatabaseImportFault,
  DatabaseImportPreview
} from "../../shared/application/database-import-contract";

export class DatabaseImportError extends Error {
  constructor(readonly code: DatabaseImportFault) {
    super(code);
  }
}
const fail = (code: DatabaseImportFault) => new DatabaseImportError(code);
const guarded = async <Result>(operation: () => Promise<Result>): Promise<Result> => {
  try {
    return await operation();
  } catch (error) {
    if (
      error instanceof DatabaseImportError ||
      error instanceof DatabaseFactorError ||
      error instanceof VapiDatabaseCompatibilityError ||
      error instanceof ProfileLocationError
    )
      throw error;
    throw fail("DB_IMPORT_FAILED");
  }
};
const maximumBytes = 1024 * 1024 * 1024;
const stamp = (stat: fs.Stats) => JSON.stringify([stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs]);
const regular = (filename: string) => {
  const stat = fs.lstatSync(filename, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.nlink !== 1) throw fail("DB_IMPORT_UNSAFE");
  return stat;
};
const idle = (filename: string) => {
  if (
    ["-wal", "-shm", "-journal", ".enc"].some((suffix) =>
      fs.lstatSync(filename + suffix, { throwIfNoEntry: false })
    )
  )
    throw fail("DB_IMPORT_BUSY");
};
const absent = (directory: string) => {
  if (fs.lstatSync(directory, { throwIfNoEntry: false })) throw fail("DB_IMPORT_CHANGED");
};
const digest = async (filename: string) => {
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(filename)) hash.update(chunk);
  return hash.digest("hex");
};

type Candidate = {
  ownerId: number;
  directory: string;
  directoryIdentity: string;
  source: string;
  sourceStamp: string;
  hash: string | null;
  preview: DatabaseImportPreview;
  factorRevision: string;
};

export function createDatabaseImport(
  directory: string,
  target?: { verify: () => void; publish: (temporary: string) => void }
) {
  const verifyTarget = () => (target ? target.verify() : absent(directory));
  let candidate: Candidate | null = null;
  const receipts = new Map<string, { ownerId: number; fingerprint: string }>();
  const secret = randomBytes(32);
  const identity = (value: string) => {
    const stat = fs.lstatSync(value);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw fail("DB_IMPORT_UNSAFE");
    return JSON.stringify([stat.dev, stat.ino]);
  };
  const clear = () => {
    if (!candidate) return;
    if (identity(candidate.directory) !== candidate.directoryIdentity) throw fail("DB_IMPORT_CHANGED");
    fs.rmSync(candidate.directory, { recursive: true });
    candidate = null;
  };
  const assertSource = (current: Candidate) => {
    idle(current.source);
    if (stamp(regular(current.source)) !== current.sourceStamp) throw fail("DB_IMPORT_CHANGED");
    if (descriptorRevision(readFactorManifest(current.source)) !== current.factorRevision)
      throw fail("DB_IMPORT_CHANGED");
  };
  return {
    clear,
    factor: (ownerId: number, token: string) => {
      if (!candidate || candidate.ownerId !== ownerId || candidate.preview.token !== token)
        throw fail("DB_IMPORT_CHANGED");
      assertSource(candidate);
      return readFactorManifest(path.join(candidate.directory, candidate.preview.name));
    },
    preview: (ownerId: number, filename: string | null): Promise<DatabaseImportPreview | null> =>
      guarded(async () => {
        clear();
        verifyTarget();
        if (filename === null) return null;
        if (!path.isAbsolute(filename)) throw fail("DB_IMPORT_UNSAFE");
        const name = path.basename(filename);
        if (!databaseFileNameSchema.safeParse(name).success) throw fail("DB_IMPORT_UNSAFE");
        const sourceStat = regular(filename);
        if (sourceStat.size < 512) throw fail("DB_IMPORT_UNSAFE");
        if (sourceStat.size > maximumBytes) throw fail("DB_IMPORT_LIMIT");
        idle(filename);
        const parent = path.dirname(directory);
        fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
        const temporary = fs.mkdtempSync(path.join(parent, ".database-import-"));
        const temporaryIdentity = identity(temporary);
        const target = path.join(temporary, name);
        let retained = false;
        try {
          setPrivateModeSync(temporary, 0o700);
          const source = await fs.promises.open(
            filename,
            fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0)
          );
          try {
            if (stamp(await source.stat()) !== stamp(sourceStat)) throw fail("DB_IMPORT_CHANGED");
            const output = await fs.promises.open(target, "wx", 0o600);
            try {
              const buffer = Buffer.alloc(256 * 1024);
              let position = 0;
              while (position < sourceStat.size) {
                const { bytesRead } = await source.read(
                  buffer,
                  0,
                  Math.min(buffer.length, sourceStat.size - position),
                  position
                );
                if (!bytesRead) throw fail("DB_IMPORT_CHANGED");
                let written = 0;
                while (written < bytesRead) {
                  const result = await output.write(buffer, written, bytesRead - written, position + written);
                  if (!result.bytesWritten) throw fail("DB_IMPORT_FAILED");
                  written += result.bytesWritten;
                }
                position += bytesRead;
              }
              await output.sync();
            } finally {
              await output.close();
            }
            if (stamp(await source.stat()) !== stamp(sourceStat)) throw fail("DB_IMPORT_CHANGED");
          } finally {
            await source.close();
          }
          const inspection = inspectVapiDatabaseFile(target, DB_VERSION, { access: "write" });
          const factor = readFactorManifest(filename);
          if (factor && !inspection.encrypted) throw fail("DB_IMPORT_UNSAFE");
          await writeFactorManifest(target, factor);
          const current: Candidate = {
            ownerId,
            directory: temporary,
            directoryIdentity: identity(temporary),
            source: filename,
            sourceStamp: stamp(sourceStat),
            hash: await digest(target),
            factorRevision: descriptorRevision(factor),
            preview: {
              token: randomUUID(),
              name,
              encrypted: inspection.encrypted,
              bytes: sourceStat.size,
              ...(factor ? { factor: factorInfo(factor) } : {})
            }
          };
          assertSource(current);
          candidate = current;
          retained = true;
          return current.preview;
        } finally {
          if (!retained && identity(temporary) === temporaryIdentity)
            fs.rmSync(temporary, { recursive: true, force: true });
        }
      }),
    discard: (ownerId: number, token: string) => {
      if (!candidate || candidate.ownerId !== ownerId || candidate.preview.token !== token)
        throw fail("DB_IMPORT_CHANGED");
      clear();
    },
    commit: (
      ownerId: number,
      command: DatabaseImportCommand,
      verify: () => Promise<void>,
      resolvePassword?: (manifest: FactorManifest | null) => string
    ) =>
      guarded(async () => {
        const fingerprint = createHmac("sha256", secret).update(JSON.stringify(command)).digest("hex");
        const previous = receipts.get(command.operationId);
        if (previous) {
          if (previous.ownerId !== ownerId || previous.fingerprint !== fingerprint)
            throw fail("DB_IMPORT_CHANGED");
          return false;
        }
        const current = candidate;
        if (!current || current.ownerId !== ownerId || current.preview.token !== command.token)
          throw fail("DB_IMPORT_CHANGED");
        verifyTarget();
        assertSource(current);
        if (identity(current.directory) !== current.directoryIdentity) throw fail("DB_IMPORT_CHANGED");
        const filename = path.join(current.directory, current.preview.name);
        regular(filename);
        if (current.hash === null || (await digest(filename)) !== current.hash)
          throw fail("DB_IMPORT_CHANGED");
        const factor = readFactorManifest(filename);
        if (descriptorRevision(factor) !== current.factorRevision) throw fail("DB_IMPORT_CHANGED");
        const password = resolvePassword ? resolvePassword(factor) : command.password;
        const inspection = inspectVapiDatabaseFile(filename, DB_VERSION, {
          access: "write",
          password
        });
        if (inspection.requiresPassword || inspection.profile?.kind !== "vapicore")
          throw fail("DB_IMPORT_UNSAFE");
        if (!inspection.encrypted && command.password) throw fail("DB_IMPORT_UNSAFE");
        const checked = openSqliteDatabase(
          filename,
          { readonly: true, fileMustExist: true },
          password ?? null
        );
        try {
          if (checked.pragma("quick_check", { simple: true }) !== "ok") throw fail("DB_IMPORT_UNSAFE");
        } finally {
          checked.close();
        }
        const copied = new VapiDB(filename, password ?? null);
        try {
          const saved = copied.getAppState("flat_workspace_v1");
          copied.setAppState(
            "flat_workspace_v1",
            JSON.stringify({
              ...(saved ? readWorkspacePreferences(JSON.parse(saved)) : defaultWorkspacePreferences()),
              language: command.language,
              theme: command.theme
            })
          );
        } finally {
          copied.close();
        }
        await writeDatabaseFileName(current.directory, current.preview.name);
        await writePrivateFileAtomic(
          path.join(current.directory, FIRST_RUN_PREFS_FILE_NAME),
          JSON.stringify({
            version: 1,
            completedAt: new Date().toISOString(),
            language: command.language,
            theme: command.theme
          })
        );
        // Restoring consumes the embedded translations. After a partial restore only a fresh preview
        // may publish. Database-only imports can still retry against their updated working copy.
        current.hash = null;
        const content = await createProfileBackupContent(current.directory).prepareRestore(
          filename,
          password ?? null
        );
        if (content) {
          absent(content.replacement.target);
          fs.renameSync(content.replacement.staged, content.replacement.target);
        } else current.hash = await digest(filename);
        await verify();
        assertSource(current);
        verifyTarget();
        if (identity(current.directory) !== current.directoryIdentity) throw fail("DB_IMPORT_CHANGED");
        if (target) target.publish(current.directory);
        else fs.renameSync(current.directory, directory);
        candidate = null;
        receipts.set(command.operationId, { ownerId, fingerprint });
        return true;
      })
  };
}

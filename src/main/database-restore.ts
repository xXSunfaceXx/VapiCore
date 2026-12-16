import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";

export const RESTORE_JOURNAL = "vapicore.restore-pending.json";
const MAX_JOURNAL_BYTES = 64 * 1024;
const fileIdSchema = z.union([
  z.string().regex(/^(?:0|[1-9][0-9]{0,19})$/),
  z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
]);
const identitySchema = z.object({ dev: fileIdSchema, ino: fileIdSchema, birth: z.number() }).strict();
const hashSchema = z.string().regex(/^[a-f0-9]{64}$/);
const entrySchema = z.object({ name: z.string().regex(/^[a-zA-Z0-9-]+\.json$/), hash: hashSchema }).strict();
const artifactSchema = z
  .object({ identity: identitySchema, entries: entrySchema.array().max(32).optional() })
  .strict();
const replacementSchema = z
  .object({
    target: z.string().min(1).max(150),
    staged: z.string().min(1).max(220),
    previous: z.string().min(1).max(220),
    before: artifactSchema.nullable(),
    after: artifactSchema
  })
  .strict();
const journalSchema = z
  .object({
    version: z.literal(1),
    id: z.uuid(),
    profile: identitySchema,
    database: z.string().min(1).max(150),
    phase: z.enum(["pending", "committed"]),
    replacements: replacementSchema.array().min(1).max(2),
    guards: z.array(z.object({ name: z.string(), hash: hashSchema.nullable() }).strict()).length(4)
  })
  .strict();
type Journal = z.infer<typeof journalSchema>;
type Artifact = z.infer<typeof artifactSchema>;
type Replacement = z.infer<typeof replacementSchema>;
export type RestoreReplacement = { target: string; staged: string; previous: string };
export type RestoreFileOps = {
  rename: (source: string, target: string) => Promise<void>;
  removeFileIfExists: (filename: string) => void;
};
export class DatabaseRestoreRecoveryError extends Error {
  readonly code = "BACKUP_RECOVERY_REQUIRED";
  constructor() {
    super("Database restore requires recovery.");
  }
}
const fail = (): never => {
  throw new DatabaseRestoreRecoveryError();
};
const stat = (filename: string) => fs.lstatSync(filename, { bigint: true, throwIfNoEntry: false });
const identity = (value: fs.BigIntStats) => ({
  dev: value.dev.toString(),
  ino: value.ino.toString(),
  birth: Number(value.birthtimeNs / 1_000_000_000n) * 1000 + Number(value.birthtimeNs % 1_000_000_000n) / 1e6
});
const sameFileId = (left: z.infer<typeof identitySchema>, right: z.infer<typeof identitySchema>) =>
  String(left.dev) === String(right.dev) && String(left.ino) === String(right.ino);
const sameIdentity = (
  left: z.infer<typeof identitySchema>,
  right: z.infer<typeof identitySchema>,
  tunneledBirth?: number
) =>
  sameFileId(left, right) &&
  (left.birth === right.birth || (process.platform === "win32" && left.birth === tunneledBirth));
const profileIdentity = (directory: string) => {
  const value = stat(directory);
  if (!value?.isDirectory() || value.isSymbolicLink()) return fail();
  return identity(value);
};
const regular = (filename: string) => {
  const value = stat(filename);
  if (value && (!value.isFile() || value.nlink !== 1n)) return fail();
  return value;
};
const hashFile = (filename: string, maximum = 4 * 1024 * 1024) => {
  const value = regular(filename);
  if (!value) return null;
  if (value.size > maximum) return fail();
  return createHash("sha256").update(fs.readFileSync(filename)).digest("hex");
};
const capture = (filename: string, directory: boolean): Artifact | null => {
  const value = directory ? stat(filename) : regular(filename);
  if (!value) return null;
  if (directory) {
    if (!value.isDirectory() || value.isSymbolicLink()) return fail();
    const names = fs.readdirSync(filename).sort();
    if (names.length > 32) return fail();
    return {
      identity: identity(value),
      entries: names.map((name) => {
        if (!entrySchema.shape.name.safeParse(name).success) return fail();
        const hash = hashFile(path.join(filename, name));
        if (!hash) return fail();
        return { name, hash };
      })
    };
  }
  return { identity: identity(value) };
};
export const syncFile = (filename: string) => {
  if (!regular(filename)) return;
  const fd = fs.openSync(filename, process.platform === "win32" ? "r+" : "r");
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
};
export const syncDirectory = (directory: string) => {
  // Windows does not expose a portable directory fsync through Node.
  if (process.platform === "win32") return;
  const fd = fs.openSync(directory, "r");
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
};
const syncArtifact = (directory: string, name: string, artifact: Artifact) => {
  const filename = path.join(directory, name);
  if (artifact.entries) {
    for (const entry of artifact.entries) syncFile(path.join(filename, entry.name));
    syncDirectory(filename);
  } else syncFile(filename);
};
const guardNames = (database: string) => [
  database + ".access.json",
  database + ".security.json",
  "vapicore.first-run.json",
  "vapicore.paths.json"
];
const validateNames = (journal: Journal, database: string) => {
  if (journal.database !== database || path.basename(database) !== database || database.includes("\\"))
    return fail();
  const [db, content] = journal.replacements;
  if (!db || db.target !== database || !db.before || db.after.entries || db.before.entries) return fail();
  for (const item of journal.replacements)
    if (item.before && sameFileId(item.before.identity, item.after.identity)) return fail();
  const uuid = "[a-f0-9-]{36}";
  const escaped = database.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (
    !new RegExp(`^${escaped}\\.restore-${uuid}$`).test(db.staged) ||
    !new RegExp(`^${escaped}\\.restore-rollback-${uuid}$`).test(db.previous)
  )
    return fail();
  if (
    content &&
    (content.target !== "translations" ||
      !content.after.entries ||
      (content.before && !content.before.entries) ||
      !new RegExp(`^\\.translations-restore-${uuid}$`).test(content.staged) ||
      !new RegExp(`^\\.translations-rollback-${uuid}$`).test(content.previous))
  )
    return fail();
  if (journal.guards.some((guard, index) => guard.name !== guardNames(database)[index])) return fail();
};
const readJournal = (directory: string, database: string): Journal | null => {
  const published = path.join(directory, RESTORE_JOURNAL);
  const filename = regular(published) ? published : temporaryJournal(directory);
  const value = regular(filename);
  if (!value) return null;
  if (value.size > MAX_JOURNAL_BYTES) return fail();
  let journal: Journal;
  try {
    journal = journalSchema.parse(JSON.parse(fs.readFileSync(filename, "utf8")));
  } catch {
    return fail();
  }
  validateNames(journal, database);
  if (!sameIdentity(profileIdentity(directory), journal.profile)) return fail();
  for (const guard of journal.guards)
    if (hashFile(path.join(directory, guard.name)) !== guard.hash) return fail();
  return journal;
};
const matches = (
  current: Artifact,
  expected: Artifact,
  counterpart: Artifact | null,
  allowPartial = false
) => {
  // Windows may tunnel the retired name's creation time onto its replacement.
  // Only that journal-bound counterpart's time is accepted, with exact file IDs.
  if (
    !sameIdentity(current.identity, expected.identity, counterpart?.identity.birth) ||
    Boolean(current.entries) !== Boolean(expected.entries)
  )
    return false;
  if (!current.entries || !expected.entries) return true;
  return (
    (allowPartial || current.entries.length === expected.entries.length) &&
    current.entries.every((entry) =>
      expected.entries!.some((candidate) => candidate.name === entry.name && candidate.hash === entry.hash)
    )
  );
};
const inspectReplacement = (directory: string, journal: Journal, item: Replacement) => {
  const entries = item.after.entries !== undefined;
  const target = capture(path.join(directory, item.target), entries);
  const staged = capture(path.join(directory, item.staged), entries);
  const previous = capture(path.join(directory, item.previous), entries);
  const oldAtTarget = Boolean(target && item.before && matches(target, item.before, item.after));
  const newAtTarget = Boolean(target && matches(target, item.after, item.before));
  if (target && !oldAtTarget && !newAtTarget) return fail();
  if (
    staged &&
    !matches(staged, item.after, item.before, journal.phase === "pending" && (oldAtTarget || !item.before))
  )
    return fail();
  if (
    previous &&
    (!item.before || !matches(previous, item.before, item.after, journal.phase === "committed"))
  )
    return fail();
  if ((oldAtTarget && previous) || (newAtTarget && staged)) return fail();
  if (journal.phase === "committed") {
    if (!newAtTarget || staged) return fail();
  } else if (item.before ? !oldAtTarget && !previous : previous || oldAtTarget) return fail();
  return { target, staged, previous, oldAtTarget, newAtTarget };
};
const verify = (directory: string, journal: Journal) => {
  const current = readJournal(directory, journal.database);
  if (!current || JSON.stringify(current) !== JSON.stringify(journal)) return fail();
  for (const item of journal.replacements) inspectReplacement(directory, journal, item);
  for (const suffix of ["-wal", "-shm", "-journal"]) regular(path.join(directory, journal.database + suffix));
};
const temporaryJournal = (directory: string) => path.join(directory, RESTORE_JOURNAL + ".next");
const removeTemporary = (directory: string, journal: Journal) => {
  const filename = temporaryJournal(directory);
  const value = regular(filename);
  if (!value) return;
  if (value.size > MAX_JOURNAL_BYTES) return fail();
  let pending: Journal;
  try {
    pending = journalSchema.parse(JSON.parse(fs.readFileSync(filename, "utf8")));
  } catch {
    return fail();
  }
  if (pending.id !== journal.id || !sameIdentity(pending.profile, journal.profile)) return fail();
  fs.unlinkSync(filename);
};
const publish = async (directory: string, journal: Journal, fileOps: RestoreFileOps) => {
  const temporary = temporaryJournal(directory);
  const fd = fs.openSync(temporary, "wx", 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(journal));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  await fileOps.rename(temporary, path.join(directory, RESTORE_JOURNAL));
  syncDirectory(directory);
};
const defaultOps = (): RestoreFileOps => ({
  rename: (source, target) => fs.promises.rename(source, target),
  removeFileIfExists: (filename) => {
    if (regular(filename)) fs.unlinkSync(filename);
  }
});
const controller = (directory: string, initial: Journal, overrides: Partial<RestoreFileOps> = {}) => {
  let journal = initial;
  const fileOps = { ...defaultOps(), ...overrides };
  const verifyBindings = () => {
    if (!sameIdentity(profileIdentity(directory), journal.profile)) return fail();
    for (const guard of journal.guards)
      if (hashFile(path.join(directory, guard.name)) !== guard.hash) return fail();
  };
  const move = async (from: string, to: string, expected: Artifact, counterpart: Artifact | null) => {
    verifyBindings();
    const current = capture(path.join(directory, from), expected.entries !== undefined);
    if (!current || !matches(current, expected, counterpart)) return fail();
    if (stat(path.join(directory, to))) return fail();
    await fileOps.rename(path.join(directory, from), path.join(directory, to));
    verifyBindings();
    const installed = capture(path.join(directory, to), expected.entries !== undefined);
    if (!installed || !matches(installed, expected, counterpart)) return fail();
    syncDirectory(directory);
  };
  const remove = (name: string, expected: Artifact, counterpart: Artifact | null) => {
    verifyBindings();
    const filename = path.join(directory, name);
    const current = capture(filename, expected.entries !== undefined);
    if (!current) return;
    if (!matches(current, expected, counterpart, true)) return fail();
    if (current.entries) {
      for (const entry of current.entries) fileOps.removeFileIfExists(path.join(filename, entry.name));
      fs.rmdirSync(filename);
    } else fileOps.removeFileIfExists(filename);
    syncDirectory(directory);
  };
  const complete = () => {
    removeTemporary(directory, journal);
    fileOps.removeFileIfExists(path.join(directory, RESTORE_JOURNAL));
    syncDirectory(directory);
  };
  return {
    get committed() {
      return journal.phase === "committed";
    },
    install: async (index: number) => {
      verify(directory, journal);
      if (journal.phase !== "pending") return fail();
      const item = journal.replacements[index];
      if (!item) return fail();
      const state = inspectReplacement(directory, journal, item);
      if (state.newAtTarget) return;
      if (!state.staged) return fail();
      if (state.oldAtTarget) await move(item.target, item.previous, item.before!, item.after);
      await move(item.staged, item.target, item.after, item.before);
    },
    commit: async () => {
      verify(directory, journal);
      if (journal.phase !== "pending") return fail();
      for (const item of journal.replacements) {
        if (!inspectReplacement(directory, journal, item).newAtTarget) return fail();
        syncArtifact(directory, item.target, item.after);
      }
      for (const suffix of ["-wal", "-shm", "-journal"])
        syncFile(path.join(directory, journal.database + suffix));
      const committed: Journal = { ...journal, phase: "committed" };
      try {
        await publish(directory, committed, fileOps);
      } finally {
        // The rename may have succeeded even if the subsequent directory sync failed.
        const stored = readJournal(directory, journal.database);
        if (stored?.id === journal.id && stored.phase === "committed") journal = stored;
      }
    },
    recover: async () => {
      verify(directory, journal);
      removeTemporary(directory, journal);
      if (journal.phase === "committed") {
        for (const item of journal.replacements)
          if (item.before) remove(item.previous, item.before, item.after);
      } else {
        for (const item of [...journal.replacements].reverse()) {
          const state = inspectReplacement(directory, journal, item);
          if (state.newAtTarget) {
            if (item.target === journal.database) {
              for (const suffix of ["-wal", "-shm", "-journal"])
                fileOps.removeFileIfExists(path.join(directory, journal.database + suffix));
            }
            await move(item.target, item.staged, item.after, item.before);
          }
          if (state.previous) await move(item.previous, item.target, item.before!, item.after);
        }
        for (const item of journal.replacements) remove(item.staged, item.after, item.before);
      }
      complete();
    }
  };
};

/** Read-only recognition, including validation. Never treats a broken restore as a missing database. */
export const hasPendingDatabaseRestore = (directory: string, database: string) =>
  readJournal(directory, database) !== null;

/** Startup only, after ownership of the profile has been acquired, before opening any database. */
export const recoverDatabaseRestore = async (directory: string, database: string) => {
  const journal = readJournal(directory, database);
  if (!journal) return false;
  await controller(directory, journal).recover();
  return true;
};

export const beginDatabaseRestore = async (
  directory: string,
  database: string,
  replacements: RestoreReplacement[],
  fileOps: Partial<RestoreFileOps> = {}
) => {
  if (regular(path.join(directory, RESTORE_JOURNAL)) || regular(temporaryJournal(directory))) return fail();
  const journal: Journal = journalSchema.parse({
    version: 1,
    id: randomUUID(),
    profile: profileIdentity(directory),
    database,
    phase: "pending",
    replacements: replacements.map((item, index) => ({
      target: path.basename(item.target),
      staged: path.basename(item.staged),
      previous: path.basename(item.previous),
      before: capture(item.target, index > 0),
      after: capture(item.staged, index > 0)
    })),
    guards: guardNames(database).map((name) => ({ name, hash: hashFile(path.join(directory, name)) }))
  });
  validateNames(journal, database);
  for (const [index, item] of replacements.entries()) {
    for (const filename of [item.target, item.staged, item.previous])
      if (path.dirname(filename) !== directory) return fail();
    if (stat(item.previous)) return fail();
    const saved = journal.replacements[index]!;
    if (saved.before) syncArtifact(directory, saved.target, saved.before);
    syncArtifact(directory, saved.staged, saved.after);
  }
  await publish(directory, journal, { ...defaultOps(), ...fileOps });
  return controller(directory, journal, fileOps);
};

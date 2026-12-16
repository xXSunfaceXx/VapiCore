import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  descriptorRevision,
  readFactorManifest,
  factorManifest,
  type FactorManifest
} from "./database-factor/crypto";
import { writePrivateFileAtomic } from "./private-files";
import { writeFactorManifest } from "./database-factor/service";
import { syncDirectory, syncFile } from "./database-restore";

const journalName = "vapicore.backup-protection.json";
const revision = z.string().regex(/^[a-f0-9]{64}$/);
const identity = z.string().regex(/^\d+:\d+:\d+:-?\d+$/);
const schema = z
  .object({
    version: z.literal(1),
    id: z.uuid(),
    database: z.string().min(1).max(150),
    profile: z.string(),
    manifest: revision,
    transitional: revision.optional(),
    mode: z.enum(["encrypt", "decrypt", "rekey", "companion"]),
    entries: z
      .array(
        z
          .object({
            folder: z.enum(["profile", "backups"]),
            name: z.string().min(1).max(220),
            before: identity,
            after: identity,
            manifest: revision,
            legacy: z
              .object({
                pid: z.string().regex(/^[0-9]{1,10}$/),
                prepared: z.string().regex(/^[0-9]{1,16}$/),
                index: z.string().regex(/^[0-9]{1,6}$/),
                retired: z.string().regex(/^[0-9]{1,16}$/)
              })
              .strict()
              .optional()
          })
          .strict()
      )
      .min(1)
      .max(4096)
  })
  .strict();
type Journal = z.infer<typeof schema>;
type Mode = Journal["mode"];
const intentSchema = schema.extend({
  original: revision,
  staged: z.boolean()
});
type Intent = z.infer<typeof intentSchema>;
type Prepare = (source: string, stage: string) => Promise<void>;
type Verify = (filename: string) => Promise<void>;
type Entry = Journal["entries"][number];
const fail = (): never => {
  throw new Error("Backup protection recovery required.");
};
const lookup = (filename: string) => fs.lstatSync(filename, { bigint: true, throwIfNoEntry: false });
const fileId = (filename: string) => {
  const stat = lookup(filename);
  if (!stat) return null;
  if (!stat.isFile() || stat.nlink !== 1n) return fail();
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs].join(":");
};
const profileId = (directory: string) => {
  const stat = lookup(directory);
  if (!stat?.isDirectory() || stat.isSymbolicLink()) return fail();
  return [stat.dev, stat.ino].join(":");
};
const folderPath = (root: string, folder: Entry["folder"]) =>
  folder === "profile" ? root : path.join(root, "backups");
const paths = (root: string, mode: Mode, id: string, folder: Entry["folder"], name: string, db: string) => {
  const directory = folderPath(root, folder);
  profileId(directory);
  if (
    /[\\/:]/.test(name) ||
    [...name].some((c) => c.charCodeAt(0) < 32) ||
    !name.toLowerCase().endsWith(mode === "encrypt" ? ".backup.db" : ".backup.db.enc")
  )
    return fail();
  const source = path.join(directory, name);
  const target = mode === "encrypt" ? source + ".enc" : mode === "decrypt" ? source.slice(0, -4) : source;
  if ([source, target].some((f) => path.resolve(f).toLowerCase() === path.resolve(root, db).toLowerCase()))
    return fail();
  return { source, target, stage: source + ".protect-" + id };
};
const remnants = /\.backup\.db(?:\.enc)?\.(?:rekey-|decrypt-|protect-)/i;

export function createBackupProtection(root: () => string, database: () => string) {
  const journalPath = () => path.join(root(), journalName);
  const intentPath = () => journalPath() + ".intent";
  const activeManifest = () => readFactorManifest(path.join(root(), database()));
  const targetManifest = (journal: Journal) => {
    const active = activeManifest();
    if (descriptorRevision(active) === journal.manifest) return active;
    if (!active?.previous || descriptorRevision(active) !== journal.transitional) return fail();
    const final =
      active.current.kind === "none" ? null : factorManifest(active.current, undefined, active.certificates);
    if (descriptorRevision(final) !== journal.manifest) return fail();
    return final;
  };
  const writeJournal = async (journal: Journal) => {
    const data = JSON.stringify(schema.parse(journal));
    if (Buffer.byteLength(data) > 4 * 1024 * 1024) return fail();
    if (lookup(preparedJournal()) || lookup(journalPath())) return fail();
    // Only complete records may supersede a durable intent, even on ENOSPC.
    await writePrivateFileAtomic(preparedJournal(), data);
    syncDirectory(root());
    await fs.promises.rename(preparedJournal(), journalPath());
    syncDirectory(root());
  };
  const makeJournal = (mode: Mode): Journal => ({
    version: 1,
    id: randomUUID(),
    database: database(),
    profile: profileId(root()),
    manifest: descriptorRevision(readFactorManifest(path.join(root(), database()))),
    mode,
    entries: []
  });
  const inventory = () => {
    const rows: Array<{ folder: Entry["folder"]; name: string }> = [];
    for (const folder of ["profile", "backups"] as const) {
      const directory = folderPath(root(), folder);
      if (folder === "backups" && !lookup(directory)) continue;
      profileId(directory);
      for (const name of fs.readdirSync(directory)) rows.push({ folder, name });
    }
    return rows;
  };
  const preparedJournal = () => journalPath() + ".next";
  const pending = () =>
    Boolean(lookup(journalPath()) || lookup(preparedJournal()) || lookup(intentPath())) ||
    inventory().some((row) => remnants.test(row.name));
  const read = () => {
    const published = lookup(journalPath());
    if (published && lookup(preparedJournal())) return fail();
    const filename = published ? journalPath() : preparedJournal();
    if (!fileId(filename) || fs.statSync(filename).size > 4 * 1024 * 1024) return fail();
    const journal = schema.parse(JSON.parse(fs.readFileSync(filename, "utf8")));
    if (journal.database !== database() || journal.profile !== profileId(root())) return fail();
    targetManifest(journal);
    return journal;
  };
  const publish = async (journal: Journal, verify?: (filename: string) => Promise<void>) => {
    const manifest = targetManifest(journal);
    const seen = new Set<string>();
    const inspect = (item: Entry) => {
      const p = paths(root(), journal.mode, journal.id, item.folder, item.name, database());
      if (item.legacy) {
        const { pid, prepared, retired, index } = item.legacy;
        if (
          journal.mode !== "rekey" ||
          Number(prepared) > Number(retired) ||
          manifest ||
          item.manifest !== descriptorRevision(null)
        )
          return fail();
        p.stage = p.target + `.rekey-${pid}-${prepared}-${index}`;
        p.source = p.target + `.rekey-rollback-${pid}-${retired}`;
      }
      const source = fileId(p.source),
        target = fileId(p.target),
        staged = fileId(p.stage);
      const onlyCompanion = journal.mode === "companion";
      const installed = target === item.after && staged === null;
      if (onlyCompanion && (!installed || item.before !== item.after)) return fail();
      if (installed) {
        if (p.source !== p.target && source !== null && source !== item.before) return fail();
      } else if (
        staged !== item.after ||
        source !== item.before ||
        (p.target !== p.source && target !== null)
      ) {
        return fail();
      }
      const sourceManifest = descriptorRevision(readFactorManifest(p.source));
      if (p.source === p.target) {
        if (sourceManifest !== item.manifest && sourceManifest !== journal.manifest) return fail();
      } else {
        const empty = descriptorRevision(null);
        if (sourceManifest !== item.manifest && !(installed && source === null && sourceManifest === empty))
          return fail();
        const targetManifest = descriptorRevision(readFactorManifest(p.target));
        if (targetManifest !== empty && !(installed && targetManifest === journal.manifest)) return fail();
      }
      return { ...p, installed };
    };
    for (const entry of journal.entries) {
      const p = inspect(entry);
      if (seen.has(p.target.toLowerCase())) return fail();
      seen.add(p.target.toLowerCase());
      if (verify) await verify(p.installed ? p.target : p.stage);
    }
    for (const entry of journal.entries) {
      const p = inspect(entry);
      targetManifest(journal);
      if (!p.installed) {
        await fs.promises.rename(p.stage, p.target);
        syncDirectory(path.dirname(p.target));
      }
      await writeFactorManifest(p.target, manifest);
      if (
        fileId(p.target) !== entry.after ||
        descriptorRevision(readFactorManifest(p.target)) !== journal.manifest
      )
        return fail();
      targetManifest(journal);
      if (p.target !== p.source) {
        if (fileId(p.source) === entry.before) await fs.promises.unlink(p.source);
        await writeFactorManifest(p.source, null);
      }
    }
    for (const entry of journal.entries) {
      const p = inspect(entry);
      if (!p.installed || descriptorRevision(readFactorManifest(p.target)) !== journal.manifest)
        return fail();
    }
    await fs.promises.unlink(journalPath());
    syncDirectory(root());
  };
  // Older releases kept no journal. Adopt only the unambiguous password-only
  // window between their two renames. Other legacy layouts need an operator.
  const adoptLegacy = async (verify: (filename: string) => Promise<void>) => {
    const remaining = inventory().filter((row) => remnants.test(row.name));
    if (!remaining.length) return;
    const journal = makeJournal("rekey");
    if (journal.manifest !== descriptorRevision(null)) return fail();
    const candidates: Array<{
      name: string;
      folder: Entry["folder"];
      stage: string;
      previous: string;
      before: string;
      after: string;
      legacy: NonNullable<Entry["legacy"]>;
    }> = [];
    for (const row of remaining) {
      const match = /^(.+\.backup\.db\.enc)\.rekey-([0-9]{1,10})-([0-9]{1,16})-([0-9]{1,6})$/.exec(row.name);
      if (!match) continue;
      const [, name, pid, prepared, index] = match;
      const prefix = name + ".rekey-rollback-" + pid + "-";
      const siblings = remaining.filter(
        (other) => other.folder === row.folder && other.name.startsWith(prefix)
      );
      if (siblings.length !== 1) return fail();
      const retired = siblings[0]!.name.slice(prefix.length);
      if (!/^[0-9]{1,16}$/.test(retired) || Number(prepared) > Number(retired)) return fail();
      const p = paths(root(), "rekey", journal.id, row.folder, name!, database());
      const previous = path.join(path.dirname(p.target), siblings[0]!.name);
      const stage = path.join(path.dirname(p.target), row.name);
      if (lookup(p.target) || [p.target, previous, stage].some((candidate) => readFactorManifest(candidate)))
        return fail();
      const before = fileId(previous) ?? fail(),
        after = fileId(stage) ?? fail();
      if (candidates.some((item) => item.previous === previous)) return fail();
      candidates.push({
        name: name!,
        folder: row.folder,
        stage,
        previous,
        before,
        after,
        legacy: { pid: pid!, prepared: prepared!, index: index!, retired }
      });
    }
    if (candidates.length * 2 !== remaining.length) return fail();
    for (const item of candidates) await verify(item.stage);
    for (const item of candidates) {
      if (fileId(item.stage) !== item.after || fileId(item.previous) !== item.before) return fail();
      const original = fs.statSync(item.previous);
      await fs.promises.utimes(item.stage, original.atimeMs / 1000, original.mtimeMs / 1000);
      syncFile(item.stage);
      journal.entries.push({
        name: item.name,
        folder: item.folder,
        before: item.before,
        after: fileId(item.stage) ?? fail(),
        manifest: descriptorRevision(null),
        legacy: item.legacy
      });
    }
    await writeJournal(journal);
    await publish(journal);
  };
  // The intent owns the source inventory before SQLite or a factor is changed.
  // It contains only file identities and public descriptor digests. A fully
  // prepared journal takes over before any original backup can be replaced.
  const saveIntent = async (intent: Intent) => {
    const data = JSON.stringify(intentSchema.parse(intent));
    if (Buffer.byteLength(data) > 4 * 1024 * 1024) return fail();
    await writePrivateFileAtomic(intentPath(), data);
    syncDirectory(root());
  };
  const readIntent = () => {
    const filename = intentPath();
    if (!fileId(filename) || fs.statSync(filename).size > 4 * 1024 * 1024) return fail();
    const intent = intentSchema.parse(JSON.parse(fs.readFileSync(filename, "utf8")));
    if (intent.database !== database() || intent.profile !== profileId(root())) return fail();
    return intent;
  };
  const clearIntent = () => {
    fs.unlinkSync(intentPath());
    syncDirectory(root());
  };
  const sources = (mode: Mode) =>
    inventory().filter(
      (row) =>
        row.name.toLowerCase().endsWith(mode === "encrypt" ? ".backup.db" : ".backup.db.enc") &&
        !(row.folder === "profile" && row.name.toLowerCase() === database().toLowerCase())
    );
  const originalPaths = (intent: Intent) => {
    const remaining = new Set(sources(intent.mode).map((row) => row.folder + "/" + row.name));
    const files = intent.entries.map((entry) => {
      const p = paths(root(), intent.mode, intent.id, entry.folder, entry.name, database());
      if (
        entry.legacy ||
        !remaining.delete(entry.folder + "/" + entry.name) ||
        fileId(p.source) !== entry.before ||
        descriptorRevision(readFactorManifest(p.source)) !== entry.manifest ||
        (p.source !== p.target && (lookup(p.target) || readFactorManifest(p.target)))
      )
        return fail();
      return p;
    });
    if (remaining.size) return fail();
    return files;
  };
  const discardStages = (intent: Intent) => {
    const files = originalPaths(intent);
    for (const [index, p] of files.entries()) {
      const stage = fileId(p.stage);
      // SQLite can leave a rollback journal if the process dies while
      // rekeying a temporary copy. Never touch sidecars of the source.
      const artifacts = [p.stage + "-journal", p.stage + "-wal", p.stage + "-shm", p.stage].filter(
        (filename) => fileId(filename) !== null
      );
      if (!artifacts.length) continue;
      if (intent.mode === "companion" || (intent.staged && stage !== intent.entries[index]!.after))
        return fail();
      for (const artifact of artifacts) fs.unlinkSync(artifact);
      syncDirectory(path.dirname(p.stage));
    }
  };
  const stageBackups = async (intent: Intent, prepare: Prepare) => {
    const files = originalPaths(intent);
    for (const [index, p] of files.entries()) {
      if (lookup(p.stage)) return fail();
      const original = fs.statSync(p.source);
      await prepare(p.source, p.stage);
      if (intent.mode !== "companion") {
        await fs.promises.utimes(p.stage, original.atimeMs / 1000, original.mtimeMs / 1000);
        syncFile(p.stage);
        syncDirectory(path.dirname(p.stage));
        intent.entries[index]!.after = fileId(p.stage) ?? fail();
      }
    }
    originalPaths(intent);
    intent.staged = true;
    await saveIntent(intent);
  };
  const begin = async (
    mode: Mode,
    prepare?: Prepare,
    final: FactorManifest | null = activeManifest(),
    transitional?: FactorManifest | null
  ) => {
    if (pending()) return fail();
    const journal = makeJournal(mode);
    const intent: Intent = {
      ...journal,
      original: journal.manifest,
      staged: false,
      manifest: descriptorRevision(final),
      ...(transitional !== undefined && { transitional: descriptorRevision(transitional) })
    };
    for (const row of sources(mode)) {
      const p = paths(root(), mode, intent.id, row.folder, row.name, database());
      const before = fileId(p.source) ?? fail();
      if (lookup(p.stage)) return fail();
      intent.entries.push({
        ...row,
        before,
        after: before,
        manifest: descriptorRevision(readFactorManifest(p.source))
      });
    }
    if (!intent.entries.length) return;
    originalPaths(intent);
    await saveIntent(intent);
    if (prepare) {
      try {
        await stageBackups(intent, prepare);
      } catch (error) {
        discardStages(intent);
        clearIntent();
        throw error;
      }
    }
    if (descriptorRevision(activeManifest()) !== intent.original) return fail();
  };
  const finish = async (verify: Verify, prepare?: Prepare) => {
    if (!lookup(intentPath())) return;
    const intent = readIntent();
    targetManifest(intent);
    originalPaths(intent);
    if (!intent.staged) {
      if (!prepare) return fail();
      discardStages(intent);
      await stageBackups(intent, prepare);
    }
    const journal = schema.parse({
      version: intent.version,
      id: intent.id,
      database: intent.database,
      profile: intent.profile,
      manifest: intent.manifest,
      transitional: intent.transitional,
      mode: intent.mode,
      entries: intent.entries
    });
    await writeJournal(journal);
    clearIntent();
    await publish(journal, verify);
  };
  const recover = async (encrypted: boolean, verify: Verify, encrypt: Prepare) => {
    if (lookup(journalPath()) || lookup(preparedJournal())) {
      const journal = read();
      if (lookup(intentPath())) {
        if (readIntent().id !== journal.id) return fail();
        clearIntent();
      }
      if (!lookup(journalPath())) {
        await fs.promises.rename(preparedJournal(), journalPath());
        syncDirectory(root());
      }
      await publish(journal, verify);
    } else if (lookup(intentPath())) {
      const intent = readIntent();
      const files = originalPaths(intent);
      // SQLite rekey is atomic. Verify which complete set the authorized
      // session can read before either publishing or rolling back its stages.
      let committed = intent.mode === "encrypt" ? encrypted : !encrypted;
      if (intent.mode === "rekey") {
        if (intent.staged) {
          try {
            await verify(files[0]!.stage);
            committed = true;
          } catch {
            committed = false;
          }
        } else committed = false;
      }
      if (intent.mode === "companion") committed = descriptorRevision(activeManifest()) === intent.manifest;
      if (committed) {
        await finish(verify, intent.mode === "encrypt" ? encrypt : undefined);
      } else {
        const revision = descriptorRevision(activeManifest());
        if (revision !== intent.original && revision !== intent.transitional) return fail();
        for (const file of files) await verify(file.source);
        discardStages(intent);
        clearIntent();
      }
    }
    await adoptLegacy(verify);
  };
  return {
    pending,
    recover,
    begin,
    finish,
    pendingMode: () => (lookup(intentPath()) ? readIntent().mode : null),
    hasUnprotected: () => sources("encrypt").length > 0
  };
}

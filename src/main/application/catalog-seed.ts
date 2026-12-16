import fs from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { catalogStorageRowSchema } from "./catalog-record";
import type { VapiDB } from "../db";
export function parseCatalogSeed(source: string) {
  if (Buffer.byteLength(source, "utf8") > 16 * 1024 * 1024) throw new Error("CATALOG_UNAVAILABLE");
  const lines = source.split(/\r?\n/).filter((line) => line.trim());
  if (!lines.length || lines.length > 100000) throw new Error("CATALOG_UNAVAILABLE");
  const rows = lines.map((line) => catalogStorageRowSchema.parse(JSON.parse(line)));
  if (new Set(rows.map((row) => row.flavor_id)).size !== rows.length) throw new Error("CATALOG_UNAVAILABLE");
  return rows;
}
export function hydrateCatalogSeed(db: VapiDB, filename: string | undefined) {
  if (db.getAtfCatalogCount() > 0 || !filename) return;
  let source: string;
  let rows: ReturnType<typeof parseCatalogSeed>;
  try {
    const stat = fs.lstatSync(filename);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16 * 1024 * 1024)
      throw new Error("Invalid seed");
    source = fs.readFileSync(filename, "utf8");
    rows = parseCatalogSeed(source);
  } catch {
    throw new Error("CATALOG_UNAVAILABLE");
  }
  db.runIdempotentMutation(
    "flat-catalog-seed",
    randomUUID(),
    { hash: createHash("sha256").update(source).digest("hex") },
    () => {
      if (db.getAtfCatalogCount() > 0) return false;
      db.upsertAtfCatalog(rows);
      db.setAtfSyncMeta("seed_loaded_at", new Date().toISOString());
      db.setAtfSyncMeta("seed_file", "atf-catalog-seed.ndjson");
      db.setAtfSyncMeta("seed_count", String(rows.length));
      db.setAtfSyncMeta(
        "seed_source_updated_at",
        rows.reduce((latest, row) => (row.updated_at > latest ? row.updated_at : latest), "")
      );
      return true;
    }
  );
}

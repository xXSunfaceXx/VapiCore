import { canonicalFlavorKey, type FlavorIdentity } from "../shared/flavor-identity";
import { atfFlavorSlugFromUrl, parseAtfIngredientId, resolveAtfCatalogMatch } from "../shared/atf-identity";
import type Database from "./sqlite-driver";
import type { AtfCatalogRow } from "../shared/types";
import { normalizeTextWords } from "../shared/utils/text-normalize";

const normalizeAtfSearchKey = (valueRaw: string | null | undefined) =>
  normalizeTextWords(String(valueRaw ?? ""));

export class AtfCatalogRepository {
  constructor(private readonly db: Database.Database) {}

  createAtfCatalogResolver() {
    const rowsBySearchKey = new Map<string, AtfCatalogRow[]>();
    const resolvedByIdentity = new Map<string, AtfCatalogRow | null>();
    const query = this.db.prepare(
      `SELECT flavor_id, name, slug, vendor_name, vendor_abbr, recipes,
       average_percent, rec_min_percent, rec_max_percent, NULL AS usage_json, updated_at
       FROM atf_catalog WHERE name_search_key = ?`
    );
    return (identities: readonly FlavorIdentity[]) =>
      identities.map((identity) => {
        const key = canonicalFlavorKey(identity.manufacturer, identity.name);
        if (!key) return null;
        if (resolvedByIdentity.has(key)) return resolvedByIdentity.get(key) ?? null;
        const searchKey = normalizeAtfSearchKey(identity.name);
        if (!rowsBySearchKey.has(searchKey)) {
          rowsBySearchKey.set(searchKey, query.all(searchKey) as AtfCatalogRow[]);
        }
        const match = resolveAtfCatalogMatch(identity, rowsBySearchKey.get(searchKey)!);
        resolvedByIdentity.set(key, match);
        return match;
      });
  }

  getAtfCatalogReference(
    ingredient: { id: string; url?: string | null },
    includeUsage = true
  ): AtfCatalogRow | null {
    const columns = includeUsage
      ? "*"
      : "flavor_id, name, slug, vendor_name, vendor_abbr, recipes, average_percent, rec_min_percent, rec_max_percent, NULL AS usage_json, updated_at";
    const flavorId = parseAtfIngredientId(ingredient.id);
    const slug = atfFlavorSlugFromUrl(ingredient.url);
    const byId = flavorId
      ? (this.db.prepare(`SELECT ${columns} FROM atf_catalog WHERE flavor_id = ?`).get(flavorId) as
          | AtfCatalogRow
          | undefined)
      : undefined;
    const bySlug = slug
      ? (this.db.prepare(`SELECT ${columns} FROM atf_catalog WHERE slug = ?`).all(slug) as AtfCatalogRow[])
      : [];
    if (bySlug.length > 1 || (byId && bySlug[0] && byId.flavor_id !== bySlug[0].flavor_id)) return null;
    return byId ?? bySlug[0] ?? null;
  }

  searchAtfCatalog(query: string, limit = 20, offset = 0, includeUsage = true): AtfCatalogRow[] {
    const normalizedKey = normalizeAtfSearchKey(query);
    if (!normalizedKey) return [];
    const safeLimit = Math.max(1, Math.min(100_000, Math.trunc(limit) || 20));
    const safeOffset = Math.max(0, Math.min(1_000_000, Math.trunc(offset) || 0));
    const tokens = Array.from(new Set(normalizedKey.split(/\s+/).filter(Boolean))).slice(0, 8);
    if (tokens.length === 0) return [];
    const escapeLikeToken = (value: string) => value.replace(/[\\%_]/g, "\\$&");
    const whereClauses: string[] = [];
    const whereParams: unknown[] = [];
    for (const token of tokens) {
      const tokenPattern = `%${escapeLikeToken(token)}%`;
      whereClauses.push(
        "(name_search_key LIKE ? ESCAPE '\\' OR vendor_name_search_key LIKE ? ESCAPE '\\' OR vendor_abbr_search_key LIKE ? ESCAPE '\\')"
      );
      whereParams.push(tokenPattern, tokenPattern, tokenPattern);
    }
    const escaped = escapeLikeToken(normalizedKey);
    const containsPattern = `%${escaped}%`;
    const startsPattern = `${escaped}%`;
    const wordPattern = `% ${escaped}%`;
    return this.db
      .prepare(
        `SELECT ${includeUsage ? "*" : "flavor_id, name, slug, vendor_name, vendor_abbr, recipes, average_percent, rec_min_percent, rec_max_percent, NULL AS usage_json, updated_at"} FROM atf_catalog
         WHERE ${whereClauses.join(" AND ")}
         ORDER BY
           CASE
             WHEN name_search_key = ? THEN 0
             WHEN (vendor_abbr_search_key || ' ' || name_search_key) = ? THEN 1
             WHEN name_search_key LIKE ? ESCAPE '\\' THEN 2
             WHEN (vendor_abbr_search_key || ' ' || name_search_key) LIKE ? ESCAPE '\\' THEN 3
             WHEN name_search_key LIKE ? ESCAPE '\\' THEN 4
             WHEN (vendor_name_search_key || ' ' || name_search_key) LIKE ? ESCAPE '\\' THEN 5
             ELSE 6
           END,
           recipes DESC,
           flavor_id ASC
         LIMIT ?
         OFFSET ?`
      )
      .all(
        ...whereParams,
        normalizedKey,
        normalizedKey,
        startsPattern,
        startsPattern,
        wordPattern,
        containsPattern,
        safeLimit,
        safeOffset
      ) as AtfCatalogRow[];
  }

  listPopularAtfCatalog(limit = 20, includeUsage = true): AtfCatalogRow[] {
    const safeLimit = Math.max(1, Math.min(100_000, Math.trunc(limit) || 20));
    return this.db
      .prepare(
        `SELECT ${includeUsage ? "*" : "flavor_id, name, slug, vendor_name, vendor_abbr, recipes, average_percent, rec_min_percent, rec_max_percent, NULL AS usage_json, updated_at"} FROM atf_catalog
         ORDER BY recipes DESC, flavor_id ASC
         LIMIT ?`
      )
      .all(safeLimit) as AtfCatalogRow[];
  }

  upsertAtfCatalog(
    rows: AtfCatalogRow[],
    options: { preserveStatistics?: boolean; preserveStatisticsFor?: ReadonlySet<number> } = {}
  ) {
    if (!Array.isArray(rows) || rows.length === 0) return;
    const prepare = (preserveStatistics: boolean) =>
      this.db.prepare(
        `INSERT INTO atf_catalog (
        flavor_id,
        name,
        slug,
        vendor_name,
        vendor_abbr,
        name_search_key,
        vendor_name_search_key,
        vendor_abbr_search_key,
        recipes,
        average_percent,
        rec_min_percent,
        rec_max_percent,
        usage_json,
        updated_at
      ) VALUES (
        @flavor_id,
        @name,
        @slug,
        @vendor_name,
        @vendor_abbr,
        @name_search_key,
        @vendor_name_search_key,
        @vendor_abbr_search_key,
        @recipes,
        @average_percent,
        @rec_min_percent,
        @rec_max_percent,
        @usage_json,
        @updated_at
      )
      ON CONFLICT(flavor_id) DO UPDATE SET
        name = excluded.name,
        slug = excluded.slug,
        vendor_name = excluded.vendor_name,
        vendor_abbr = excluded.vendor_abbr,
        name_search_key = excluded.name_search_key,
        vendor_name_search_key = excluded.vendor_name_search_key,
        vendor_abbr_search_key = excluded.vendor_abbr_search_key
        ${
          preserveStatistics
            ? ""
            : `, recipes = excluded.recipes,
        average_percent = excluded.average_percent,
        rec_min_percent = excluded.rec_min_percent,
        rec_max_percent = excluded.rec_max_percent,
        usage_json = excluded.usage_json,
        updated_at = excluded.updated_at`
        }`
      );
    const stmt = prepare(options.preserveStatistics === true);
    const preserved = options.preserveStatisticsFor?.size ? prepare(true) : stmt;
    const tx = this.db.transaction((items: AtfCatalogRow[]) => {
      for (const item of items) {
        (options.preserveStatisticsFor?.has(item.flavor_id) ? preserved : stmt).run({
          ...item,
          name_search_key: normalizeAtfSearchKey(item.name),
          vendor_name_search_key: normalizeAtfSearchKey(item.vendor_name),
          vendor_abbr_search_key: normalizeAtfSearchKey(item.vendor_abbr)
        });
      }
    });
    tx(rows);
  }

  setAtfSyncMeta(key: string, value: string) {
    this.db
      .prepare(
        `INSERT INTO atf_sync_meta(key, value) VALUES(?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      )
      .run(key, value);
  }

  getAtfSyncMeta(key: string): string | null {
    const row = this.db.prepare("SELECT value FROM atf_sync_meta WHERE key = ?").get(key) as
      | { value: string }
      | undefined;
    return row?.value ?? null;
  }

  private countRows(sql: string, ...params: unknown[]): number {
    const row = this.db.prepare(sql).get(...params) as { count: number } | undefined;
    return Math.max(0, Math.trunc(Number(row?.count ?? 0)));
  }

  getAtfCatalogCount(): number {
    return this.countRows("SELECT COUNT(*) AS count FROM atf_catalog");
  }

  listAtfCatalogVendors(): Array<{ vendor_name: string | null; vendor_abbr: string | null }> {
    return this.db
      .prepare(
        `SELECT DISTINCT vendor_name, vendor_abbr
         FROM atf_catalog
         WHERE trim(COALESCE(vendor_name, '')) <> ''
            OR trim(COALESCE(vendor_abbr, '')) <> ''`
      )
      .all() as Array<{ vendor_name: string | null; vendor_abbr: string | null }>;
  }
}

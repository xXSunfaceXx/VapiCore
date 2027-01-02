import { searchStashCatalog } from "./stash-catalog";
import { readManufacturers } from "./administration-service";
import { manufacturerEnabled } from "../../shared/application/administration-contract";
import { createHash, randomUUID } from "node:crypto";
import type { VapiDB } from "../db";
import type { AtfCatalogRow, IngredientRow, ShoppingListRow } from "../../shared/types";
import { canonicalFlavorKey, indexFlavorIdentities } from "../../shared/flavor-identity";
import { normalizeManufacturerIdentityLabel } from "../../shared/manufacturer";
import { buildAtfFlavorUrlFromSlug } from "../atf-flavor-url";
import { PG_DENSITY_G_PER_ML } from "../../shared/constants";
import { resolveStorageAssignment } from "../../shared/storage-location";
import {
  catalogQuerySchema,
  catalogAddSchema,
  catalogResultSchema,
  catalogAddedSchema
} from "../../shared/application/catalog-contract";
export const catalogManufacturer = (row: AtfCatalogRow) =>
  normalizeManufacturerIdentityLabel(row.vendor_abbr?.trim() || row.vendor_name?.trim() || "") || "ATF";
export const catalogRevision = (row: AtfCatalogRow) =>
  createHash("sha256")
    .update(JSON.stringify([row.flavor_id, row.name, row.slug, catalogManufacturer(row)]))
    .digest("hex");
export function searchCatalog(db: VapiDB, input: unknown) {
  const request = catalogQuerySchema.parse(input);
  if (request.source === "stash") return searchStashCatalog(db, request);
  const allowed = readManufacturers(db).enabled;
  const count = db.getAtfCatalogCount();
  if (count > 100000) throw new Error("CATALOG_UNAVAILABLE");
  const stash = db.listIngredients();
  const ingredients = indexFlavorIdentities(stash);
  const owned = new Set(
    stash
      .filter((row) => row.kind === "Flavor" && row.is_stashed === 1)
      .map((row) => canonicalFlavorKey(row.manufacturer, row.name))
  );
  const shopping = new Set(
    db.listShoppingList().map((row) => canonicalFlavorKey(row.manufacturer, row.name))
  );
  const rows = (
    request.query
      ? db.searchAtfCatalog(request.query, 100000, 0, false)
      : db.listPopularAtfCatalog(100000, false)
  )
    .filter((row) => manufacturerEnabled(row.vendor_abbr?.trim() || row.vendor_name?.trim() || "", allowed))
    .map((row) => {
      const vendor = catalogManufacturer(row);
      const key = canonicalFlavorKey(vendor, row.name);
      const linked = ingredients.get(key);
      return {
        flavorId: row.flavor_id,
        revision: catalogRevision(row),
        name: row.name,
        manufacturer: vendor,
        stockMl: linked ? (linked.stock_ml ?? 0) : null,
        owned: owned.has(key),
        inShopping: shopping.has(key)
      };
    })
    .filter((row) => !request.manufacturer || row.manufacturer === request.manufacturer);
  const collator = new Intl.Collator(request.language, { sensitivity: "base", numeric: true });
  if (request.sort) {
    const sort = request.sort;
    rows.sort((left, right) => {
      const difference =
        sort.id === "stock"
          ? (left.stockMl ?? -1) - (right.stockMl ?? -1)
          : collator.compare(left[sort.id], right[sort.id]);
      return difference * sort.direction || left.flavorId - right.flavorId;
    });
  }
  const total = rows.length;
  const offset = total
    ? Math.min(request.offset, Math.floor((total - 1) / request.limit) * request.limit)
    : 0;
  const manufacturers = [
    ...new Set(
      db
        .listAtfCatalogVendors()
        .filter((row) =>
          manufacturerEnabled(row.vendor_abbr?.trim() || row.vendor_name?.trim() || "", allowed)
        )
        .map(
          (row) =>
            normalizeManufacturerIdentityLabel(row.vendor_abbr?.trim() || row.vendor_name?.trim() || "") ||
            "ATF"
        )
    )
  ].sort(collator.compare);
  const online = db.getAtfSyncMeta("online_completed_at");
  const seed = db.getAtfSyncMeta("seed_loaded_at");
  return catalogResultSchema.parse({
    rows: rows.slice(offset, offset + request.limit),
    total,
    offset,
    manufacturers,
    catalogCount: count,
    source: !count ? "empty" : online ? "online" : seed ? "seed" : "existing",
    sourceUpdatedAt: online || db.getAtfSyncMeta("seed_source_updated_at") || null
  });
}
export function addCatalogToShopping(db: VapiDB, input: unknown) {
  const command = catalogAddSchema.parse(input);
  return db.runIdempotentMutation("flat-catalog-shopping", command.operationId, command, () => {
    const source = db.getAtfCatalogReference({ id: "atf:" + command.flavorId });
    if (!source || catalogRevision(source) !== command.revision) throw new Error("CATALOG_CHANGED");
    const vendor = catalogManufacturer(source);
    const identity = canonicalFlavorKey(vendor, source.name);
    const identities = indexFlavorIdentities(db.listIngredients());
    if (identities.has(identity) && identities.get(identity) === null) throw new Error("CATALOG_AMBIGUOUS");
    const linked = identities.get(identity) ?? null;
    const existing = db
      .listShoppingList()
      .find(
        (row) =>
          row.atf_flavor_id === source.flavor_id ||
          canonicalFlavorKey(row.manufacturer, row.name) === identity ||
          (linked && row.linked_ingredient_id === linked.id)
      );
    const result = (row: ShoppingListRow, added: boolean) =>
      catalogAddedSchema.parse({
        added,
        row: {
          id: row.id,
          row_revision: row.row_revision,
          name: row.name,
          manufacturer: row.manufacturer,
          stock_ml: row.stock_ml
        }
      });
    if (existing) return result(existing, false);
    const ingredient: IngredientRow = linked
      ? { ...linked, is_active: 1, is_stashed: 1 }
      : {
          id: "atf:" + source.flavor_id,
          name: source.name,
          manufacturer: vendor,
          kind: "Flavor",
          carrier: "PG",
          pg_pct: 100,
          vg_pct: 0,
          nic_strength_mg_ml: null,
          density_g_ml: PG_DENSITY_G_PER_ML,
          user_single_pct: null,
          user_recommended_pct: null,
          user_max_pct: null,
          steep_days: null,
          steep_days_max: null,
          vendor: null,
          purchase_date: null,
          purchase_cost: null,
          purchase_volume_ml: null,
          cost_per_ml: null,
          stock_ml: 0,
          low_stock_threshold_ml: null,
          storage_container_id: null,
          storage_position: null,
          url: buildAtfFlavorUrlFromSlug(source.slug),
          shop_url: null,
          notes: null,
          rating: 0,
          is_active: 1,
          is_stashed: 0,
          category: null,
          categories_csv: null,
          atf_stats_json: null,
          atf_stats_updated_at: null
        };
    const location = resolveStorageAssignment(ingredient);
    const now = new Date().toISOString();
    const row: ShoppingListRow = {
      id: "shopping:" + randomUUID(),
      row_revision: 0,
      name: ingredient.name,
      manufacturer: ingredient.manufacturer,
      linked_ingredient_id: linked?.id ?? null,
      atf_flavor_id: source.flavor_id,
      atf_slug: source.slug,
      shop_url: ingredient.shop_url,
      stock_ml: linked?.stock_ml ?? 0,
      storage_container_id: location.storage_container_id ?? null,
      storage_position: location.storage_position ?? null,
      ingredient_snapshot_json: JSON.stringify({ ...ingredient, ...location }),
      created_at: now,
      updated_at: now
    };
    db.upsertShoppingListItems([row]);
    return result(db.getShoppingListItem(row.id)!, true);
  });
}

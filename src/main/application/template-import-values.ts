import type { VapiDB } from "../db";
import type { IngredientRow } from "../../shared/types";
import { canonicalFlavorKey } from "../../shared/flavor-identity";
import { atfCatalogIdentityMatches, atfFlavorSlugFromUrl } from "../../shared/atf-identity";
import { buildAtfFlavorUrlFromSlug } from "../atf-flavor-url";
import { readCalculatorDefaults } from "./calculator-state-service";
import { ExchangeError } from "./exchange-error";
import type { ImportTemplateIngredientMetadata } from "../../shared/application/import-template";
import { densityFromCarrier } from "../../shared/utils/math";
import { ingredientDensity } from "../../shared/domain/mixing/ingredient-density";
import { templateIngredientIdentity } from "../ingredient-import-plan";
import { APP_BUNDLED_LANGUAGE_OPTIONS } from "../../shared/language";
import { translateCatalog } from "../../shared/application/translation-catalog";
import type { CategoryRecord } from "../../shared/category-catalog";

const categoryKey = (value: string) => value.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
function categoryIndex(entries: CategoryRecord[]) {
  const index = new Map<string, Set<string>>();
  for (const category of entries) {
    const names = [category.label];
    if (category.builtIn && !category.customLabel)
      names.push(
        ...APP_BUNDLED_LANGUAGE_OPTIONS.map((language) =>
          translateCatalog("workflow", language, `ui.categoryLabels.${category.id}`)
        )
      );
    for (const name of names) {
      const key = categoryKey(name);
      if (!key) continue;
      const matches = index.get(key) ?? new Set<string>();
      matches.add(category.id);
      index.set(key, matches);
    }
  }
  return index;
}

/** Only proven catalog identities enrich templates. Existing private records are left to the import plan. */
export function prepareTemplateIngredients(
  db: VapiDB,
  incoming: IngredientRow[],
  metadata: ImportTemplateIngredientMetadata[] = [],
  source: "template" | "qr" = "template"
) {
  const lookup = db.listIngredientMergeLookupRows();
  const keys = new Set(incoming.map((row) => canonicalFlavorKey(row.manufacturer, row.name)));
  const existing = db.listIngredientsByIds(
    lookup.filter((row) => keys.has(canonicalFlavorKey(row.manufacturer, row.name))).map((row) => row.id)
  );
  const byIdentity = new Map<string, IngredientRow | null>();
  for (const row of existing) {
    const key = templateIngredientIdentity(row);
    byIdentity.set(key, byIdentity.has(key) ? null : row);
  }
  const byId = new Map(lookup.map((row) => [row.id, row]));
  const flavors = incoming.filter((row) => row.kind === "Flavor");
  const catalogMatches = db.resolveAtfCatalogIdentities(flavors);
  const matches = new Map(flavors.map((row, index) => [row.id, catalogMatches[index]]));
  const defaults = readCalculatorDefaults(db);
  const metaByIndex = new Map(metadata.map((row) => [row.rowIndex, row]));
  if (
    metaByIndex.size !== metadata.length ||
    metadata.some((row) => row.rowIndex >= incoming.length || row.rowIndex < 0)
  )
    throw new ExchangeError("EXCHANGE_TEMPLATE_VALUES_INVALID");
  const categories = categoryIndex(
    metadata.some((row) => row.categoryNames?.length) ? db.getCategoryCatalog().entries : []
  );
  const skippedCategoryNames = new Set<string>();
  let matchedAtf = 0;
  const rows = incoming.map((row, index) => {
    const meta = metaByIndex.get(index);
    // Old ingredients may have no recorded nicotine strength. Keep it unknown and use the carrier reference
    // density when the sender didn't choose to share a product density.
    const unknownStrength = source === "qr" && row.kind === "Nicotine" && row.nic_strength_mg_ml === null;
    const density = meta?.densityProvided
      ? row.density_g_ml
      : unknownStrength
        ? densityFromCarrier(row.pg_pct, row.vg_pct, defaults.densityPg, defaults.densityVg)
        : ingredientDensity(row, defaults);
    if (density === null) throw new ExchangeError("EXCHANGE_TEMPLATE_VALUES_INVALID");
    const categoryIds = (meta?.categoryNames ?? []).flatMap((name) => {
      const ids = categories.get(categoryKey(name));
      if (ids?.size === 1) return [...ids];
      if (source !== "qr") throw new ExchangeError("EXCHANGE_TEMPLATE_VALUES_INVALID");
      skippedCategoryNames.add(name);
      return [];
    });
    const proposed = matches.get(row.id);
    const match = proposed && atfCatalogIdentityMatches(row, proposed) ? proposed : null;
    const saved = byIdentity.get(templateIngredientIdentity(row));
    const catalogId = match ? `atf:${match.flavor_id}` : null;
    const catalogUrl = match ? buildAtfFlavorUrlFromSlug(match.slug) : null;
    if (row.url && catalogUrl && atfFlavorSlugFromUrl(row.url) !== atfFlavorSlugFromUrl(catalogUrl))
      throw new ExchangeError("EXCHANGE_FORMAT_INVALID");
    if (match) matchedAtf++;
    return {
      ...row,
      id: saved?.id ?? (catalogId && !byId.has(catalogId) ? catalogId : row.id),
      url: row.url || catalogUrl,
      density_g_ml: density,
      categories_csv: categoryIds.length ? [...new Set(categoryIds)].join(",") : null,
      category: categoryIds[0] ?? null
    };
  });
  return {
    rows,
    matchedAtf,
    unresolved: flavors.length - matchedAtf,
    skippedCategoryNames: [...skippedCategoryNames]
  };
}

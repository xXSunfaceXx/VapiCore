import { recipeFileSourceKeys } from "../recipe-import";
import { sumRecipePercents } from "../recipe-percentages";
import { createHash } from "node:crypto";
import type { RecipeImportPayload, RecipeSharePayload } from "../../shared/contracts/recipe-exchange";
import { recipeFlavorKey } from "../../shared/flavor-identity";
import type { VapiDB } from "../db";
import { recipeExportSnapshots, recipeFlavorIdentity } from "../recipe-flavor-identity";
import { recipeNameKey } from "./recipe-name";

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

// Keep the exact fingerprint used by existing folder import receipts.
export function recipeFileFingerprint(source: RecipeImportPayload, data: RecipeSharePayload) {
  const sourceId =
    source.formatVersion === 3
      ? null
      : source.formatVersion === 2
        ? source.exchange.recipe.id
        : source.recipe.id;
  return digest({ sourceId, recipe: data.recipe, lines: data.lines });
}

function formulaAmounts(lines: RecipeSharePayload["lines"]) {
  const amounts = new Map<string, number[]>();
  for (const line of lines) {
    const key = recipeFlavorKey({ name: line.name, manufacturer: line.manufacturer.trim() || "Unknown" });
    const previous = amounts.get(key);
    if (previous) previous.push(line.percent);
    else amounts.set(key, [line.percent]);
  }
  return [...amounts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

function formulaSignature(amounts: [string, number[]][], sum = sumRecipePercents) {
  return digest(amounts.map(([key, values]) => [key, sum(values)]));
}

export function recipeImportEntry(data: RecipeSharePayload, source: RecipeImportPayload = data) {
  const amounts = formulaAmounts(data.lines);
  const formula = formulaSignature(amounts);
  // A prior import may have persisted the binary sum. Use it only with the exact source receipt.
  const legacyFormula = amounts.some(([, values]) => values.length > 1)
    ? formulaSignature(amounts, (values) => values.reduce((total, value) => total + value, 0))
    : formula;
  const variant = digest([recipeNameKey(data.recipe.name), formula]);
  return {
    data,
    formula,
    legacyFormula,
    originKey: "recipe-import-source:" + variant,
    ...recipeFileSourceKeys(recipeFileFingerprint(source, data))
  };
}

export function planRecipeImport(
  db: Pick<VapiDB, "listRecipeImportSourceIds" | "listRecipeImportCandidates">,
  headers: ReturnType<VapiDB["listRecipeImportHeaders"]>,
  ingredients: ReturnType<VapiDB["listIngredientMergeLookupRows"]>,
  entries: ReturnType<typeof recipeImportEntry>[]
) {
  const idsByName = new Map<string, string[]>();
  for (const row of headers) {
    if (row.is_premix) continue;
    const name = recipeNameKey(row.name);
    const ids = idsByName.get(name);
    if (ids) ids.push(row.id);
    else idsByName.set(name, [row.id]);
  }
  const sourceIds = db.listRecipeImportSourceIds([
    ...new Set(entries.flatMap((entry) => [entry.originKey, entry.folderKey, entry.legacyFolderKey]))
  ]);
  const candidates = entries.map((entry) => {
    const ids = [...(idsByName.get(recipeNameKey(entry.data.recipe.name)) ?? [])];
    for (const key of [entry.originKey, entry.folderKey, entry.legacyFolderKey]) {
      const id = sourceIds.get(key);
      if (id && !ids.includes(id)) ids.push(id);
    }
    return ids;
  });
  const details = db.listRecipeImportCandidates([...new Set(candidates.flat())]);
  const byId = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
  const lookup = { getIngredient: (id: string) => byId.get(id) };
  const saved = new Map(
    details.map(({ recipe, lines }) => {
      const snapshots = recipeExportSnapshots(recipe.payload_json);
      let unresolved = false;
      const flavors = lines.flatMap((line) => {
        const identity = recipeFlavorIdentity(lookup, line, snapshots.get(line.ingredient_id));
        // An unidentifiable historical line could be a different flavor. Keep the choice visible.
        if (identity === undefined) unresolved = true;
        return identity ? [{ ...identity, percent: line.percent }] : [];
      });
      return [recipe.id, unresolved ? null : formulaSignature(formulaAmounts(flavors))];
    })
  );
  // An exact old-file receipt can belong to a later permutation of the same
  // formula in one batch. Use that proof before choosing its representative.
  const existingFormulas = new Set<string>();
  entries.forEach((entry, index) => {
    const exists = candidates[index]!.some((id) => {
      const current = saved.get(id);
      return (
        current === entry.formula ||
        (sourceIds.get(entry.legacyFolderKey) === id && current === entry.legacyFormula)
      );
    });
    if (exists) existingFormulas.add(entry.originKey);
  });
  const eligible: { index: number; data: RecipeSharePayload }[] = [];
  const seen = new Set<string>();
  let skippedExisting = 0,
    duplicates = 0;
  entries.forEach((entry, index) => {
    if (seen.has(entry.originKey)) {
      duplicates++;
      return;
    }
    seen.add(entry.originKey);
    if (existingFormulas.has(entry.originKey)) skippedExisting++;
    else eligible.push({ index, data: entry.data });
  });
  return { eligible, skippedExisting, duplicates };
}

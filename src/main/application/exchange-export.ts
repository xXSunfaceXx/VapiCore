import type { VapiDB } from "../db";
import {
  buildAtfFlavorStashExport,
  buildAtfRecipeExport,
  resolveAtfFlavorIdentity,
  serializeAtfFlavorStashJson,
  serializeAtfFlavorStashCsv,
  serializeAtfRecipesJson,
  serializeAtfRecipesCsv
} from "../atf-export";
import type { IngredientRow } from "../../shared/types";
import type { ExchangeExport } from "../../shared/application/exchange-contract";
import { shareFromRecipe } from "./exchange-values";
import { storageConflict } from "./storage-service";
import { ExchangeError } from "./exchange-error";
export function buildExchangeExport(db: VapiDB, input: ExchangeExport) {
  const selected = input.ids ? new Set(input.ids) : null;
  const identity = (row: IngredientRow) => {
    const match = db.getAtfCatalogReference(row) ?? db.resolveAtfCatalogIdentities([row])[0];
    return resolveAtfFlavorIdentity(row, match ? [match] : []);
  };
  const ingredients = db.listIngredients();
  const extension = input.format === "atf-pair" ? "pair" : input.format === "atf-csv" ? "csv" : "json";
  if (input.group === "ingredients") {
    const rows = ingredients.filter((row) => !selected || selected.has(row.id));
    if (selected && rows.length !== selected.size) throw storageConflict();
    const built = buildAtfFlavorStashExport(rows, identity);
    if (!built.records.length) throw new ExchangeError("EXCHANGE_EMPTY");
    return {
      data:
        extension === "csv"
          ? serializeAtfFlavorStashCsv(built.records, input)
          : serializeAtfFlavorStashJson(built.records, input),
      csv: serializeAtfFlavorStashCsv(built.records, input),
      extension,
      basename: "ATF-flavorStash",
      result: { exported: built.records.length, skipped: built.skippedCount, unresolved: 0 }
    };
  }
  const rows = db
    .listRecipes()
    .filter(
      (row) => Boolean(row.is_premix) === (input.group === "premixes") && (!selected || selected.has(row.id))
    );
  if (selected && rows.length !== selected.size) throw storageConflict();
  if (input.format === "vapicore-recipe") {
    if (rows.length !== 1) throw new ExchangeError("EXCHANGE_EMPTY");
    const data = shareFromRecipe(db, rows[0]!.id);
    if (!data.lines.length) throw new ExchangeError("EXCHANGE_EMPTY");
    return {
      data: JSON.stringify(data, null, 2) + "\n",
      extension,
      basename: "VapiCore-recipe",
      result: { exported: 1, skipped: 0, unresolved: 0 }
    };
  }
  const details = rows.map((row) => db.getRecipeWithLines(row.id)!);
  const built = buildAtfRecipeExport(details, new Map(ingredients.map((row) => [row.id, row])), identity);
  if (!built.records.length) throw new ExchangeError("EXCHANGE_EMPTY");
  return {
    data:
      extension === "csv" ? serializeAtfRecipesCsv(built.records) : serializeAtfRecipesJson(built.records),
    csv: serializeAtfRecipesCsv(built.records),
    extension,
    basename: "ATF-recipes",
    result: {
      exported: built.records.length,
      skipped: built.skippedCount,
      unresolved: built.unresolvedFlavorCount
    }
  };
}

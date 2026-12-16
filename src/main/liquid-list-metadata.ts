import type { LiquidSummary } from "../shared/liquid-inventory";
import { liquidProductionCostSchema } from "../shared/liquid-inventory";

export const readLiquidProductionCost = (projection: unknown): LiquidSummary["production_cost"] => {
  if (typeof projection !== "string") return null;
  try {
    const values: unknown = JSON.parse(projection);
    if (!Array.isArray(values) || values.length !== 4 || (values[2] !== 0 && values[2] !== 1)) return null;
    const result = liquidProductionCostSchema.safeParse({
      totalMicros: values[0],
      currency: values[1],
      complete: values[2] === 1,
      knownRows: values[3]
    });
    return result.success ? result.data : null;
  } catch {
    return null;
  }
};

export const readLiquidListMetadata = (
  projection: unknown
): Pick<LiquidSummary, "aroma_names" | "categories_csv"> => {
  const empty = { aroma_names: [], categories_csv: null };
  if (typeof projection !== "string") return empty;
  try {
    const parsed: unknown = JSON.parse(projection);
    if (!Array.isArray(parsed) || parsed.length !== 3) return empty;
    const [formula, components, categories] = parsed;
    const names = new Set<string>();
    const addNames = (entries: unknown, flavorsOnly: boolean) => {
      if (!Array.isArray(entries)) return;
      for (const entry of entries) {
        if (!entry || typeof entry !== "object") continue;
        if (flavorsOnly && entry.kind !== "Flavor") continue;
        if (typeof entry.name === "string" && entry.name.trim()) names.add(entry.name.trim());
      }
    };
    addNames(formula, false);
    addNames(components, true);
    return {
      aroma_names: Array.from(names),
      categories_csv: typeof categories === "string" ? categories : null
    };
  } catch {
    return empty;
  }
};

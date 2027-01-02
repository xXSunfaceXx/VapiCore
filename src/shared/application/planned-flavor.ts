import { z } from "zod";
import { parseAtfIngredientId } from "../atf-identity";
import { canonicalFlavorKey, indexFlavorIdentities } from "../flavor-identity";
import type { IngredientRow } from "../types";
import { catalogEntryId, catalogRowSchema } from "./catalog-contract";

export const plannedFlavorSchema = catalogRowSchema.pick({
  flavorId: true,
  revision: true,
  manufacturer: true,
  name: true
});
export type PlannedFlavor = z.infer<typeof plannedFlavorSchema>;

// The ATF prefix alone also occurs on real, previously purchased ingredients.
export function readPlannedFlavor(line: unknown): PlannedFlavor | undefined {
  if (!line || typeof line !== "object" || !("catalogRevision" in line)) return;
  const row = line as Record<string, unknown>;
  if (row.kind !== "Flavor" || typeof row.ingredientId !== "string") return;
  const result = plannedFlavorSchema.safeParse({
    flavorId: parseAtfIngredientId(row.ingredientId),
    revision: row.catalogRevision,
    name: row.name,
    manufacturer: row.manufacturer
  });
  return result.success ? result.data : undefined;
}

type FlavorLookup = Pick<IngredientRow, "id" | "kind" | "name" | "manufacturer" | "is_stashed">;

export function indexOwnedPlannedFlavors<T extends FlavorLookup>(ingredients: readonly T[]) {
  const owned = ingredients.filter((row) => row.kind === "Flavor" && row.is_stashed === 1);
  const byId = new Map(ingredients.map((row) => [row.id, row]));
  const byName = indexFlavorIdentities(owned);
  return (plan: PlannedFlavor): T | undefined => {
    const key = canonicalFlavorKey(plan.manufacturer, plan.name);
    const direct = byId.get(catalogEntryId(plan));
    if (direct && direct.is_stashed === 1) {
      return direct.kind === "Flavor" && key && canonicalFlavorKey(direct.manufacturer, direct.name) === key
        ? direct
        : undefined;
    }
    const match = byName.get(key);
    if (!match) return;
    const atfId = parseAtfIngredientId(match.id);
    return atfId === null || atfId === plan.flavorId ? match : undefined;
  };
}

export function ownedPlannedFlavor<T extends FlavorLookup>(plan: PlannedFlavor, ingredients: readonly T[]) {
  return indexOwnedPlannedFlavors(ingredients)(plan);
}

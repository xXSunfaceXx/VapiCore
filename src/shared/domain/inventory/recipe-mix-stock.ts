import type { RecipeMixStockShortage } from "../../types";
import { roundTo } from "../../utils/math";

export const RECIPE_MIX_STOCK_SHORTAGE_MARKER = "VAPICORE_RECIPE_MIX_STOCK_SHORTAGE:";

export type RecipeMixStockRequirement = {
  key: string;
  ingredientId: string | null;
  ingredientName: string;
  manufacturer: string;
  requiredMl: number;
  availableMl: number | null;
};

const normalizeId = (value: unknown) => {
  const normalized = String(value ?? "").trim();
  return normalized || null;
};

const normalizeMl = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? roundTo(parsed, 6) : 0;
};

const normalizeAvailableMl = (value: unknown) => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? roundTo(parsed, 6) : null;
};

export const findRecipeMixStockShortages = (
  requirements: readonly RecipeMixStockRequirement[]
): RecipeMixStockShortage[] => {
  const aggregated = new Map<
    string,
    {
      requirementKey: string;
      ingredientId: string | null;
      ingredientName: string;
      manufacturer: string;
      requiredMl: number;
      availableMl: number | null;
    }
  >();

  for (const requirement of requirements) {
    const requiredMl = normalizeMl(requirement.requiredMl);
    if (requiredMl <= 0) continue;
    const ingredientId = normalizeId(requirement.ingredientId);
    const aggregationKey = ingredientId
      ? `ingredient:${ingredientId}`
      : `missing:${String(requirement.key).trim()}`;
    const availableMl = normalizeAvailableMl(requirement.availableMl);
    const current = aggregated.get(aggregationKey);
    if (current) {
      current.requiredMl = roundTo(current.requiredMl + requiredMl, 6);
      if (current.availableMl === null || availableMl === null) {
        current.availableMl = null;
      } else {
        current.availableMl = Math.min(current.availableMl, availableMl);
      }
      continue;
    }
    aggregated.set(aggregationKey, {
      requirementKey: String(requirement.key).trim(),
      ingredientId,
      ingredientName:
        String(requirement.ingredientName ?? "").trim() || ingredientId || String(requirement.key),
      manufacturer: String(requirement.manufacturer ?? "").trim(),
      requiredMl,
      availableMl
    });
  }

  return Array.from(aggregated.values())
    .flatMap<RecipeMixStockShortage>((requirement) => {
      if (requirement.ingredientId === null) {
        return [
          {
            requirementKey: requirement.requirementKey,
            ingredientId: requirement.ingredientId,
            ingredientName: requirement.ingredientName,
            manufacturer: requirement.manufacturer,
            requiredMl: requirement.requiredMl,
            availableMl: requirement.availableMl,
            shortfallMl: requirement.requiredMl,
            reason: "missing-selection"
          }
        ];
      }
      if (requirement.availableMl === null) {
        return [
          {
            ingredientId: requirement.ingredientId,
            ingredientName: requirement.ingredientName,
            manufacturer: requirement.manufacturer,
            requiredMl: requirement.requiredMl,
            availableMl: requirement.availableMl,
            shortfallMl: requirement.requiredMl,
            reason: "missing-stock"
          }
        ];
      }
      if (requirement.availableMl >= requirement.requiredMl) return [];
      return [
        {
          ingredientId: requirement.ingredientId,
          ingredientName: requirement.ingredientName,
          manufacturer: requirement.manufacturer,
          requiredMl: requirement.requiredMl,
          availableMl: requirement.availableMl,
          shortfallMl: roundTo(requirement.requiredMl - requirement.availableMl, 6),
          reason: "insufficient-stock"
        }
      ];
    })
    .sort((left, right) => {
      const leftLabel = `${left.manufacturer} ${left.ingredientName}`.trim();
      const rightLabel = `${right.manufacturer} ${right.ingredientName}`.trim();
      return leftLabel.localeCompare(rightLabel, undefined, { sensitivity: "base", numeric: true });
    });
};

export const createRecipeMixStockShortageError = (shortages: readonly RecipeMixStockShortage[]) =>
  new Error(`${RECIPE_MIX_STOCK_SHORTAGE_MARKER}${encodeURIComponent(JSON.stringify(shortages))}`);

export const parseRecipeMixStockShortages = (error: unknown): RecipeMixStockShortage[] | null => {
  const message = error instanceof Error ? error.message : String(error ?? "");
  const markerIndex = message.indexOf(RECIPE_MIX_STOCK_SHORTAGE_MARKER);
  if (markerIndex < 0) return null;
  const encodedPayload = message
    .slice(markerIndex + RECIPE_MIX_STOCK_SHORTAGE_MARKER.length)
    .trim()
    .split(/\s/, 1)[0];
  if (!encodedPayload) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(encodedPayload)) as unknown;
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((entry): entry is RecipeMixStockShortage => {
      if (!entry || typeof entry !== "object") return false;
      const row = entry as Partial<RecipeMixStockShortage>;
      return (
        (row.requirementKey === undefined || typeof row.requirementKey === "string") &&
        (row.ingredientId === null || typeof row.ingredientId === "string") &&
        typeof row.ingredientName === "string" &&
        typeof row.manufacturer === "string" &&
        typeof row.requiredMl === "number" &&
        (row.availableMl === null || typeof row.availableMl === "number") &&
        typeof row.shortfallMl === "number" &&
        (row.reason === "missing-selection" ||
          row.reason === "missing-stock" ||
          row.reason === "insufficient-stock")
      );
    });
  } catch {
    return null;
  }
};

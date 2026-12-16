import { clamp, roundTo } from "../../../shared/utils/math";
import { parseDedupCsv } from "../../../shared/utils/csv";
import type { RatingFilterValue } from "../../../shared/application/list-state-contract";
import { normalizeIngredientSearchQuery } from "../calculator/ingredient-search";

export const parseRecipeTags = (raw: string): string[] => {
  const seen = new Set<string>();
  return parseDedupCsv(String(raw ?? "").replace(/[\n;]+/g, ","), {
    separator: ",",
    max: 64,
    normalize: (token) => {
      const normalized = token.trim().replace(/\s+/g, " ");
      const key = normalized.toLowerCase();
      if (!normalized || seen.has(key)) return "";
      seen.add(key);
      return normalized;
    }
  });
};
export const matchesRating = (rating: number, filter: RatingFilterValue) => {
  const value = Number.isFinite(rating) ? clamp(roundTo(rating, 1), 0, 5) : 0;
  return !filter || (filter === "zero" ? value === 0 : value >= Number(filter));
};
export const starFilterLabel = (filled: number) => `${filled} / 5`;
export const matchesStorage = (ids: readonly string[], filter: string) =>
  !filter || (filter === "__none__" ? ids.length === 0 : ids.includes(filter));
export const matchesTag = (tags: readonly string[], filter: string) =>
  !filter || tags.some((tag) => tag.toLowerCase() === filter.trim().toLowerCase());
export const selectedCategories = (filter: {
  categories?: readonly string[];
  category?: string;
}): readonly string[] => filter.categories ?? (filter.category ? [filter.category] : []);

export const matchesCategory = (ids: readonly string[], filter: string | readonly string[]) => {
  const selected = typeof filter === "string" ? (filter ? [filter] : []) : filter;
  return !selected.length || selected.some((id) => ids.includes(id));
};
export const tagOptions = (rows: readonly { tags: string }[]) => {
  const tags = new Map<string, string>();
  for (const row of rows)
    for (const tag of parseRecipeTags(row.tags))
      if (!tags.has(tag.toLowerCase())) tags.set(tag.toLowerCase(), tag);
  return [...tags.values()].sort((left, right) => left.localeCompare(right));
};
export const categorySearchText = (
  ids: readonly string[],
  entries: readonly { id: string; label: string }[]
) => {
  const labels = new Map(entries.map((entry) => [entry.id, entry.label]));
  return ids.flatMap((id) => [id, labels.get(id)?.trim() ?? ""]).join(" ");
};
export const matchesSearch = (value: string, query: string) =>
  normalizeIngredientSearchQuery(value).includes(normalizeIngredientSearchQuery(query));

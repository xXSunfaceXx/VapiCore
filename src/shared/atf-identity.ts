import { flavorIdentityMatches, type FlavorIdentity } from "./flavor-identity";
import type { AtfCatalogRow, AtfFlavorStats } from "./types";

export const parseAtfIngredientId = (id: string): number | null => {
  const match = /^atf:([1-9]\d*)$/.exec(id);
  const value = match ? Number(match[1]) : NaN;
  return Number.isSafeInteger(value) ? value : null;
};

export const atfFlavorSlugFromUrl = (raw: string | null | undefined): string => {
  try {
    const url = new URL(raw ?? "");
    if (url.protocol !== "https:" || !["alltheflavors.com", "www.alltheflavors.com"].includes(url.hostname))
      return "";
    if (url.username || url.password || url.port) return "";
    const match = /^\/flavors?\/([^/]+)\/?$/.exec(url.pathname);
    return match ? decodeURIComponent(match[1]!).toLowerCase() : "";
  } catch {
    return "";
  }
};

export const atfCatalogIdentityMatches = (identity: FlavorIdentity, row: AtfCatalogRow): boolean =>
  [row.vendor_abbr, row.vendor_name].some((manufacturer) =>
    flavorIdentityMatches(identity, { manufacturer: manufacturer ?? "", name: row.name })
  );

export const resolveAtfCatalogMatch = (identity: FlavorIdentity, candidates: readonly AtfCatalogRow[]) => {
  const matches = candidates.filter((row) => atfCatalogIdentityMatches(identity, row));
  return matches.length === 1 ? matches[0]! : null;
};

export const atfStatsMatchIngredient = (
  ingredient: FlavorIdentity & { id: string; url?: string | null },
  stats: Partial<AtfFlavorStats>
): boolean => {
  const flavorId = parseAtfIngredientId(ingredient.id);
  const slug = atfFlavorSlugFromUrl(ingredient.url);
  if (flavorId !== null && flavorId !== stats.flavorId) return false;
  if (slug && slug !== String(stats.flavorSlug ?? "").toLowerCase()) return false;
  if (flavorId !== null || slug) return true;
  return [stats.vendorAbbr, stats.vendorName].some((manufacturer) =>
    flavorIdentityMatches(ingredient, { manufacturer: manufacturer ?? "", name: stats.flavorName ?? "" })
  );
};

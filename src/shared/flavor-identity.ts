import { normalizeManufacturerIdentityKey } from "./manufacturer";
import { normalizeIdentityText } from "./utils/text-normalize";

export type FlavorIdentity = { manufacturer: string; name: string };

export const canonicalFlavorKey = (manufacturer: string, name: string): string => {
  const manufacturerKey = normalizeManufacturerIdentityKey(manufacturer);
  const nameKey = normalizeIdentityText(name);
  return manufacturerKey && nameKey ? JSON.stringify([manufacturerKey, nameKey]) : "";
};

export const flavorIdentityMatches = (left: FlavorIdentity, right: FlavorIdentity): boolean => {
  const key = canonicalFlavorKey(left.manufacturer, left.name);
  return Boolean(key) && key === canonicalFlavorKey(right.manufacturer, right.name);
};

export const indexFlavorIdentities = <TRow extends FlavorIdentity>(rows: Iterable<TRow>) => {
  const index = new Map<string, TRow | null>();
  for (const row of rows) {
    const key = canonicalFlavorKey(row.manufacturer, row.name);
    if (key) index.set(key, index.has(key) ? null : row);
  }
  return index;
};

export const createImportedIngredientId = () => `import:${crypto.randomUUID()}`;

export const recipeFlavorKey = (flavor: FlavorIdentity): string =>
  canonicalFlavorKey(flavor.manufacturer, flavor.name) || JSON.stringify([null, flavor.name]);

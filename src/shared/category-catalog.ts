import type { CategoryCatalog, CategoryCommand, CategoryRecord } from "./category-schemas";
export * from "./category-schemas";
import iconOptions from "./application/category-icon-options.json";

export const CATEGORY_CATALOG_STATE_KEY = "category_catalog_v2";

let bundledIcons: Map<string, (typeof iconOptions.choices)[number]> | undefined;
export function findBundledCategoryIcon(path: string) {
  bundledIcons ??= new Map(iconOptions.choices.map((choice) => [choice.assetPath, choice]));
  return bundledIcons.get(path);
}

const nicotineIcon = "notomoji/natur/1F4A7-nikotin.svg";
const oldVapimojiPrefix = /^(?:category-icons\/)?vapicore-aroma\//;
const defaults: Array<[string, string, string]> = [
  ["alkohol", "Alcohol", "notomoji/getranke/1F943.svg"],
  ["baeckerei", "Bakery", "notomoji/essen/1F967.svg"],
  ["fruechte", "Fruits", "notomoji/essen/1F352.svg"],
  ["minze", "Mint", "blobmoji/essen/emoji_u1f9ca.svg"],
  ["nuesse", "Nuts", "notomoji/essen/1F330.svg"],
  ["molkerei", "Dairy", "notomoji/getranke/1F376.svg"],
  ["floral", "Floral", "twemoji/natur/1fab7.svg"],
  ["getraenke", "Drinks", "twemoji/getranke/1f964.svg"],
  ["gewuerze", "Spices", "notomoji/natur/1F33F.svg"],
  ["gemuese", "Vegetables", "twemoji/essen/1fadc.svg"],
  ["kraeuter", "Herbs", "notomoji/natur/1F33F.svg"],
  ["savory", "Savory", "notomoji/essen/1F359.svg"],
  ["suess", "Sweet", "twemoji/essen/1f36d.svg"],
  ["tabak", "Tobacco", "blobmoji/symbole/emoji_u1f342.svg"],
  ["zerealien", "Cereals", "twemoji/essen/1f37f.svg"],
  ["additiv", "Additive", "twemoji/symbole/1f9e9.svg"],
  ["nikotin", "Nicotine", nicotineIcon],
  ["pgvg", "PG/VG", "notomoji/natur/1F4A7.svg"],
  ["angemischt", "Mixed", "notomoji/uhrzeit/1F55B.svg"]
];

export const defaultCategoryRecords = (): CategoryRecord[] =>
  defaults.map(([id, label, iconFile]) => ({
    id,
    label,
    iconFile: `category-icons/${iconFile}`,
    builtIn: true,
    customLabel: false
  }));

export const withCurrentDefaultCategoryIcons = (catalog: CategoryCatalog): CategoryCatalog => ({
  ...catalog,
  entries: catalog.entries.map((entry) => {
    if (oldVapimojiPrefix.test(entry.iconFile)) {
      const currentPath = entry.iconFile.replace(oldVapimojiPrefix, "category-icons/vapimoji/");
      if (currentPath === "category-icons/vapimoji/herzhaft/brezel.svg")
        return { ...entry, iconFile: "category-icons/notomoji/essen/1F968.svg" };
      if (findBundledCategoryIcon(currentPath)) return { ...entry, iconFile: currentPath };
    }
    return entry.builtIn &&
      entry.id === "nikotin" &&
      !entry.customIcon &&
      entry.iconFile === "category-icons/openmoji/glaser/1FAD9-200D-1F7E7.svg"
      ? { ...entry, iconFile: `category-icons/${nicotineIcon}` }
      : entry;
  })
});

export const applyCategoryCommand = (
  entries: CategoryRecord[],
  command: CategoryCommand
): CategoryRecord[] => {
  if (command.kind === "reset") return defaultCategoryRecords();
  if (command.kind === "add") {
    if (entries.some((entry) => entry.id === command.id)) return entries;
    return [{ id: command.id, label: "", iconFile: "", builtIn: false, customLabel: true }, ...entries];
  }
  if (command.kind === "delete") return entries.filter((entry) => entry.id !== command.id);
  if (!entries.some((entry) => entry.id === command.id)) throw new Error("Category no longer exists.");
  return entries.map((entry) =>
    entry.id === command.id
      ? {
          ...entry,
          ...command.patch,
          ...(command.patch.iconFile === undefined ? {} : { customIcon: true }),
          customLabel: command.patch.label === undefined ? entry.customLabel : true
        }
      : entry
  );
};

import { normalizeTextKey } from "../../../shared/utils/text-normalize";
export {
  normalizeManufacturerIdentityKey,
  normalizeManufacturerIdentityLabel
} from "../../../shared/manufacturer";

const normalizeToken = (value: string) => normalizeTextKey(value);

export const isFaCfManufacturer = (valueRaw: string): boolean => {
  const value = valueRaw.trim();
  if (!value) return false;
  const token = normalizeToken(value);
  const upper = value.toUpperCase();
  if (upper === "FA" || upper === "CF" || upper === "FA/CF") return true;
  return (
    token.includes("flavorart") ||
    token.includes("flavourart") ||
    token.includes("craftflavor") ||
    token.includes("craftflacor") ||
    token.includes("flavorartcraftflavor") ||
    token.includes("flavorartcraftflacor")
  );
};

export const isMolinberryManufacturer = (valueRaw: string): boolean => {
  const value = valueRaw.trim();
  if (!value) return false;
  const token = normalizeToken(value);
  const upper = value.toUpperCase();
  if (upper === "MB") return true;
  return token.includes("molinberry");
};

export const normalizeManufacturerGroupLabel = (valueRaw: string): string => {
  const value = valueRaw.trim();
  if (!value) return "";
  if (isFaCfManufacturer(value)) return "FA/CF";
  if (isMolinberryManufacturer(value)) return "MB";
  return value;
};

export const normalizeManufacturerLabel = normalizeManufacturerGroupLabel;

export const ingredientLabel = (row: { manufacturer: string; name: string }) =>
  [normalizeManufacturerLabel(row.manufacturer), row.name].filter(Boolean).join(" · ");

export const normalizeManufacturerFilterKey = (valueRaw: string): string =>
  normalizeManufacturerGroupLabel(valueRaw).toLowerCase();

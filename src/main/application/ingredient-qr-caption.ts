import { europeanDateLocale } from "../../shared/language";
import type { IngredientQrExport } from "../../shared/application/ingredient-qr";
import {
  importTemplateHeaderKey,
  type ImportTemplateFieldKey
} from "../../shared/application/import-template";

type Translate = (scope: "import-template" | "labels", language: string, key: string) => string;

export function ingredientQrCaption(payload: IngredientQrExport, language: string, translate: Translate) {
  const locale = europeanDateLocale(language);
  const numbers = new Intl.NumberFormat(locale, { useGrouping: false, maximumSignificantDigits: 21 });
  const label = (field: ImportTemplateFieldKey) =>
    translate("import-template", language, importTemplateHeaderKey(field));
  const kind =
    payload.kind === "Flavor"
      ? translate("labels", language, "aroma")
      : payload.kind === "Nicotine"
        ? label("nicotineMgMl")
        : payload.kind === "Other"
          ? "VPG"
          : payload.kind;
  const rows = [
    ...(payload.manufacturer ? [{ label: label("manufacturer"), value: payload.manufacturer }] : []),
    { label: label("kind"), value: kind },
    {
      label: "PG / VG",
      value: numbers.format(payload.pgPct) + " % / " + numbers.format(payload.vgPct) + " %"
    }
  ];
  if (payload.nicotineMgMl != null)
    rows.push({ label: label("nicotineMgMl"), value: numbers.format(payload.nicotineMgMl) + " mg/ml" });
  if (payload.stockMl != null) rows.push({ label: label("stockMl"), value: numbers.format(payload.stockMl) });
  if (payload.atfUrl) rows.push({ label: label("atfUrl"), value: payload.atfUrl });
  return { name: payload.name, rows };
}

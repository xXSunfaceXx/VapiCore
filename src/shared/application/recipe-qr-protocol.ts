import { z } from "zod";
import { recipeShareLineSchema, recipeSharePayloadSchema } from "../contracts/recipe-exchange";
import { recipeLinkSchema } from "./recipe-input-contract";
import { MAX_QR_TEXT_BYTES, MAX_QR_EXPORT_BYTES } from "./qr-image";
import { INGREDIENT_QR_PREFIX, ingredientQrPayloadSchema, type IngredientQrPayload } from "./ingredient-qr";
export const RECIPE_QR_PREFIX = "VAPIQR1:";
const legacyLineSchema = z
  .object({ n: z.unknown(), m: z.unknown(), p: z.unknown() })
  .transform((row) => recipeShareLineSchema.parse({ name: row.n, manufacturer: row.m, percent: row.p }));
const legacySchema = z.object({
  v: z.literal(1),
  n: z.string().max(512),
  l: legacyLineSchema.array().min(1).max(5000),
  steepDays: z.unknown().optional(),
  notes: z.string().optional()
});
type Share = z.infer<typeof recipeSharePayloadSchema>;
export function classifyRecipeQr(
  raw: string,
  unnamed: string
):
  | { kind: "vapicore"; payload: Share }
  | { kind: "atf-url"; url: string }
  | { kind: "ingredient"; payload: IngredientQrPayload } {
  const text = raw.trim();
  if (!text || new TextEncoder().encode(text).length > MAX_QR_TEXT_BYTES) throw new Error("QR_UNSUPPORTED");
  if (text.startsWith(INGREDIENT_QR_PREFIX)) {
    try {
      if (new TextEncoder().encode(text).length > MAX_QR_EXPORT_BYTES) throw new Error();
      return {
        kind: "ingredient",
        payload: ingredientQrPayloadSchema.parse(JSON.parse(text.slice(INGREDIENT_QR_PREFIX.length)))
      };
    } catch {
      throw new Error("QR_UNSUPPORTED");
    }
  }
  if (text.startsWith(RECIPE_QR_PREFIX) || text.startsWith("{")) {
    try {
      const value = legacySchema.parse(
        JSON.parse(text.startsWith(RECIPE_QR_PREFIX) ? text.slice(RECIPE_QR_PREFIX.length) : text)
      );
      const days = Number(value.steepDays);
      return {
        kind: "vapicore",
        payload: recipeSharePayloadSchema.parse({
          formatVersion: 3,
          documentType: "vapicore-recipe",
          appVersion: "VAPIQR1",
          exportedAt: new Date().toISOString(),
          recipe: {
            name: value.n.trim() || unnamed,
            ...(Number.isFinite(days) && days >= 0 ? { steepDays: Math.trunc(days) } : {}),
            ...(value.notes !== undefined ? { notes: value.notes } : {})
          },
          lines: value.l
        })
      };
    } catch {
      throw new Error("QR_UNSUPPORTED");
    }
  }
  try {
    const url = new URL(text);
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("QR_UNSUPPORTED");
    url.protocol = "https:";
    url.hash = "";
    return { kind: "atf-url", url: recipeLinkSchema.parse(url.toString()) };
  } catch {
    throw new Error("QR_UNSUPPORTED");
  }
}
export function buildRecipeQrText(data: Share) {
  const share = recipeSharePayloadSchema.parse(data);
  if (!share.lines.length) throw new Error("EXCHANGE_EMPTY");
  const text =
    RECIPE_QR_PREFIX +
    JSON.stringify({
      v: 1,
      n: share.recipe.name,
      l: share.lines.map((row) => ({ i: "", n: row.name, m: row.manufacturer, p: row.percent })),
      ...(share.recipe.steepDays != null ? { steepDays: share.recipe.steepDays } : {})
    });
  if (new TextEncoder().encode(text).length > MAX_QR_EXPORT_BYTES) throw new Error("QR_EXPORT_TOO_LARGE");
  return text;
}

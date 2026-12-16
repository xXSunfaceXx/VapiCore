import type { VapiDB } from "../db";
import type { RecipeDetail } from "../../shared/types";
import { encodeUserError } from "../../shared/user-error";
import { getIngredientModePolicy } from "../../shared/domain/mixing/ingredient-mode";

type ModePayload = {
  target?: { nicBaseOnlyMode?: unknown; vpgOnlyMode?: unknown };
  lines?: { ingredientId?: unknown; kind?: unknown }[];
};

export function recipeIngredientModeConflict(
  database: Pick<VapiDB, "listIngredientsByIds">,
  detail: NonNullable<RecipeDetail>
) {
  if (detail.recipe.is_premix) return null;
  let payload: ModePayload | null;
  try {
    payload = JSON.parse(detail.recipe.payload_json ?? "{}");
  } catch {
    return null;
  }
  const modePolicy = getIngredientModePolicy({
    nicBaseOnlyMode: payload?.target?.nicBaseOnlyMode === true,
    vpgOnlyMode: payload?.target?.vpgOnlyMode === true
  });
  if (!modePolicy) return null;
  const active = detail.lines.filter((line) => Number.isFinite(line.percent) && line.percent > 0);
  if (!active.length) return null;
  const ingredients = new Map(
    database
      .listIngredientsByIds([...new Set(active.map((line) => line.ingredient_id))])
      .map((ingredient) => [ingredient.id, ingredient])
  );
  const snapshotKinds = new Map(
    (Array.isArray(payload?.lines) ? payload.lines : []).flatMap((line) =>
      typeof line?.ingredientId === "string" ? [[line.ingredientId, line.kind] as const] : []
    )
  );
  if (
    active.some((line) =>
      modePolicy.conflicts(
        ingredients.get(line.ingredient_id)?.kind ?? snapshotKinds.get(line.ingredient_id),
        line.percent
      )
    )
  ) {
    return modePolicy.error;
  }
  return null;
}

export function validateRecipeIngredientMode(
  database: Pick<VapiDB, "listIngredientsByIds">,
  detail: NonNullable<RecipeDetail>
) {
  if (recipeIngredientModeConflict(database, detail))
    throw new Error(encodeUserError({ code: "MIX_INVALID" }));
}

import type { IngredientRow, PremixMixCommand } from "../types";

const sourceFields = [
  { key: "pg", commandKey: "selectedPgIngredientId", kind: "PG" },
  { key: "vg", commandKey: "selectedVgIngredientId", kind: "VG" },
  { key: "vpg", commandKey: "selectedVpgIngredientId", kind: "Other" },
  { key: "nicotine", commandKey: "selectedNicIngredientId", kind: "Nicotine" }
] as const;

export function unavailablePremixSources(
  command: PremixMixCommand,
  ingredients: readonly Pick<IngredientRow, "id" | "kind">[]
) {
  const byId = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
  return sourceFields.flatMap((field) => {
    const ignored =
      field.key === "nicotine"
        ? !command.nicBaseOnlyMode && command.targetNicMgMl === 0
        : command.nicBaseOnlyMode || (command.vpgOnlyMode && field.key !== "vpg");
    const selected = command[field.commandKey];
    return !ignored && selected && byId.get(selected)?.kind !== field.kind ? [field.key] : [];
  });
}

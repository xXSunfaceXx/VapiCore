import { describe, expect, it } from "vitest";
import type { IngredientRow } from "../../types";
import { newIngredient } from "../../../renderer/application/ingredients/model";
import { calcRecipe, type RecipeInput } from "./calculate-mix";

const ingredient = (id: string, kind: IngredientRow["kind"]) => ({
  ...newIngredient(),
  id,
  name: id,
  manufacturer: "Test",
  kind,
  nic_strength_mg_ml: kind === "Nicotine" ? 20 : null
});
const input: RecipeInput = {
  totalMl: 100,
  targetNicMgPerMl: 0,
  targetPgPct: 50,
  targetVgPct: 50,
  nicBaseStrength: 20,
  nicBaseCarrier: "PG",
  nicBaseDensity: 1.04,
  nicBaseOnlyMode: true,
  selectedNicIngredientId: "nic"
};
const conflict = "ui.warnings.nicBaseOnlyIngredientConflict";

describe("nicotine-only ingredient policy in the shared calculation", () => {
  it.each([undefined, "missing", "zero", "wrong-kind"])(
    "requires an actual nicotine base for the remaining volume (%s)",
    (id) => {
      const ingredients = {
        extra: ingredient("extra", "Flavor"),
        zero: { ...ingredient("zero", "Nicotine"), nic_strength_mg_ml: 0 },
        "wrong-kind": ingredient("wrong-kind", "PG")
      };
      const result = calcRecipe(ingredients, [{ id: "flavor", aromaId: "extra", percent: 10 }], {
        ...input,
        selectedNicIngredientId: id
      });
      expect(result.errors).toEqual(["ui.warnings.nicBaseRequired"]);
      expect(result.totals).toMatchObject({ nicBaseMl: 0, sumMl: 10 });
    }
  );
  it.each(["PG", "VG", "Other"] as const)(
    "rejects a positive additional %s dose without deleting it",
    (kind) => {
      const ingredients = { nic: ingredient("nic", "Nicotine"), extra: ingredient("extra", kind) };
      const lines = [{ id: "extra", aromaId: "extra", percent: 20 }];
      const before = JSON.stringify({ input, ingredients, lines });
      const result = calcRecipe(ingredients, lines, input);
      expect(result.status).toBe("invalid");
      expect(result.errors).toEqual([conflict]);
      expect(result.lines.extra?.ml).toBe(20);
      expect(result.totals.nicBaseMl).toBe(80);
      expect(result.totals.sumMl).toBe(100);
      expect(JSON.stringify({ input, ingredients, lines })).toBe(before);
    }
  );
  it("reports the mode conflict once for several incompatible lines", () => {
    const ingredients = {
      nic: ingredient("nic", "Nicotine"),
      pg: ingredient("pg", "PG"),
      vg: ingredient("vg", "VG"),
      vpg: ingredient("vpg", "Other")
    };
    const result = calcRecipe(
      ingredients,
      ["pg", "vg", "vpg"].map((id) => ({ id, aromaId: id, percent: 10 })),
      input
    );
    expect(result.errors.filter((key) => key === conflict)).toHaveLength(1);
  });
  it.each(["PG", "VG", "Other"] as const)("allows an unused %s row and retains it", (kind) => {
    const ingredients = { nic: ingredient("nic", "Nicotine"), extra: ingredient("extra", kind) };
    const lines = [{ id: "extra", aromaId: "extra", percent: 0 }];
    const result = calcRecipe(ingredients, lines, input);
    expect(result.status).toBe("valid");
    expect(result.lines.extra?.ml).toBe(0);
    expect(result.totals.nicBaseMl).toBe(100);
    expect(lines).toHaveLength(1);
  });
  it.each(["Flavor", "Nicotine"] as const)(
    "keeps additional %s and the correct nicotine concentration",
    (kind) => {
      const ingredients = { nic: ingredient("nic", "Nicotine"), extra: ingredient("extra", kind) };
      const result = calcRecipe(ingredients, [{ id: "extra", aromaId: "extra", percent: 10 }], input);
      expect(result.status).toBe("valid");
      expect(result.totals.sumMl).toBe(100);
      expect(result.totals.nicBaseMl).toBe(90);
      expect(result.totals.nicAchievedMgPerMl).toBe(kind === "Flavor" ? 18 : 20);
    }
  );
  it.each(["PG", "VG", "Other"] as const)("does not restrict %s in normal or premix calculations", (kind) => {
    const ingredients = { nic: ingredient("nic", "Nicotine"), extra: ingredient("extra", kind) };
    const lines = [{ id: "extra", aromaId: "extra", percent: 20 }];
    const regular = calcRecipe(ingredients, lines, { ...input, nicBaseOnlyMode: false });
    expect(regular.status).toBe("valid");
    expect(regular.lines.extra?.ml).toBe(20);
    const premix = calcRecipe(ingredients, lines, { ...input, nicBaseOnlyMode: false, isPreMix: true });
    expect(premix.errors).not.toContain(conflict);
    expect(premix.lines.extra?.ml).toBe(0);
  });
});

import { describe, expect, it } from "vitest";
import type { IngredientRow } from "../../types";
import { newIngredient } from "../../../renderer/application/ingredients/model";
import { calcRecipe, type RecipeInput } from "./calculate-mix";

const source = (id: string, kind: IngredientRow["kind"], pg = 100) => ({
  ...newIngredient(),
  id,
  name: id,
  manufacturer: "Test",
  kind,
  pg_pct: pg,
  vg_pct: 100 - pg,
  nic_strength_mg_ml: kind === "Nicotine" ? 20 : null
});
const input: RecipeInput = {
  totalMl: 100,
  targetNicMgPerMl: 0,
  targetPgPct: 50,
  targetVgPct: 50,
  nicBaseStrength: 20,
  nicBaseCarrier: "Mixed",
  nicBaseDensity: 1.15,
  selectedNicIngredientId: "nic",
  selectedVpgIngredientId: "vpg",
  vpgOnlyMode: true
};
const conflict = "ui.warnings.vpgOnlyIngredientConflict";
const ingredients = {
  vpg: source("vpg", "Other", 30),
  nic: source("nic", "Nicotine", 50),
  flavor: source("flavor", "Flavor")
};

describe("VPG-only additional ingredient policy", () => {
  it.each(["PG", "VG"] as const)(
    "rejects positive additional %s without changing amounts or inputs",
    (kind) => {
      const sources = { ...ingredients, extra: source("extra", kind, kind === "PG" ? 100 : 0) };
      const lines = [{ id: "extra", aromaId: "extra", percent: 20 }];
      const before = JSON.stringify({ input, sources, lines });
      const result = calcRecipe(sources, lines, input);
      expect(result.status).toBe("invalid");
      expect(result.errors).toEqual([conflict]);
      expect(result.lines.extra?.ml).toBe(20);
      expect(result.totals).toMatchObject({ sumMl: 100, vpgMl: 80, pgMl: 0, vgMl: 0 });
      expect(JSON.stringify({ input, sources, lines })).toBe(before);
    }
  );
  it("reports several conflicting bases once", () => {
    const sources = { ...ingredients, pg: source("pg", "PG"), vg: source("vg", "VG", 0) };
    const result = calcRecipe(
      sources,
      ["pg", "vg"].map((id) => ({ id, aromaId: id, percent: 10 })),
      input
    );
    expect(result.errors.filter((key) => key === conflict)).toHaveLength(1);
  });
  it.each(["PG", "VG"] as const)("allows an unused %s row", (kind) => {
    const sources = { ...ingredients, extra: source("extra", kind) };
    const result = calcRecipe(sources, [{ id: "extra", aromaId: "extra", percent: 0 }], input);
    expect(result.status).toBe("valid");
    expect(result.totals.vpgMl).toBe(100);
    expect(result.lines.extra?.ml).toBe(0);
  });
  it("allows flavor, nicotine shots and fixed VPG with the actual ratio and target volume", () => {
    const result = calcRecipe(
      ingredients,
      [
        { id: "flavor", aromaId: "flavor", percent: 10 },
        { id: "fixed-vpg", aromaId: "vpg", percent: 20 },
        { id: "fixed-shot", aromaId: "nic", percent: 10 }
      ],
      { ...input, targetNicMgPerMl: 6 }
    );
    expect(result.status).toBe("valid");
    expect(result.totals).toMatchObject({
      sumMl: 100,
      vpgMl: 40,
      nicBaseMl: 20,
      pgMl: 0,
      vgMl: 0,
      nicAchievedMgPerMl: 6
    });
    expect(result.lines["fixed-vpg"]?.ml).toBe(20);
    expect(result.lines["fixed-shot"]?.ml).toBe(10);
    const pg =
      result.totals.vpgPgMl +
      result.totals.nicBaseMl * 0.5 +
      Object.values(result.lines).reduce((sum, line) => sum + line.pgPct, 0);
    expect(pg).toBeCloseTo(43, 8);
  });
  it.each(["PG", "VG"] as const)("retains ordinary mixed-base and premix behavior with %s", (kind) => {
    const sources = { ...ingredients, extra: source("extra", kind, kind === "PG" ? 100 : 0) };
    const lines = [{ id: "extra", aromaId: "extra", percent: 20 }];
    const normal = calcRecipe(sources, lines, { ...input, vpgOnlyMode: false });
    expect(normal.status).toBe("valid");
    expect(normal.lines.extra?.ml).toBe(20);
    expect(normal.totals.sumMl).toBeCloseTo(100, 8);
    const premix = calcRecipe(sources, lines, { ...input, isPreMix: true });
    expect(premix.errors).not.toContain(conflict);
    expect(premix.lines.extra?.ml).toBe(0);
  });
  it("keeps nicotine-only precedence for conflicting legacy flags", () => {
    const result = calcRecipe(ingredients, [{ id: "fixed-vpg", aromaId: "vpg", percent: 20 }], {
      ...input,
      nicBaseOnlyMode: true
    });
    expect(result.errors).toContain("ui.warnings.nicBaseOnlyIngredientConflict");
    expect(result.errors).not.toContain(conflict);
  });
});

import { APP_BUNDLED_LANGUAGE_OPTIONS } from "../../../shared/language";
import { describe, expect, it } from "vitest";
import type { IngredientRow } from "../../../shared/types";
import { newIngredient } from "../ingredients/model";
import { workflowText } from "../text";
import { calculationFor, calculationRows, calculationShortages, newCalculatorDraft } from "./model";
import { calculationCost, costLabel } from "./cost";
import { calculatorIssues, shortageText } from "./feedback";

const fixture = () => {
  const ingredients: IngredientRow[] = [
    { ...newIngredient(), id: "flavor", name: "Almond", manufacturer: "CAP", cost_per_ml: 0.5, stock_ml: 7 },
    { ...newIngredient(), id: "pg", name: "PG", kind: "PG" as const, cost_per_ml: 0.1, stock_ml: 100 },
    {
      ...newIngredient(),
      id: "vg",
      name: "VG",
      kind: "VG" as const,
      carrier: "VG" as const,
      pg_pct: 0,
      vg_pct: 100,
      cost_per_ml: 0.2,
      stock_ml: 100
    },
    {
      ...newIngredient(),
      id: "nic",
      name: "Nic",
      kind: "Nicotine" as const,
      nic_strength_mg_ml: 20,
      cost_per_ml: 0.3,
      stock_ml: 100
    },
    {
      ...newIngredient(),
      id: "vpg",
      name: "VPG",
      kind: "Other" as const,
      carrier: "Mixed" as const,
      pg_pct: 50,
      vg_pct: 50,
      cost_per_ml: 0.15,
      stock_ml: 100
    }
  ];
  const draft = newCalculatorDraft();
  draft.name = "Example";
  draft.lines = [{ id: "line", aromaId: "flavor", kind: "Flavor", percent: 10 }];
  draft.input = {
    ...draft.input,
    selectedPgIngredientId: "pg",
    selectedVgIngredientId: "vg",
    selectedNicIngredientId: "nic"
  };
  const rows = () => calculationRows(draft, ingredients);
  const cost = () => calculationCost(rows(), ingredients);
  const issues = (attempted = true) =>
    calculatorIssues(draft, rows(), ingredients, calculationFor(draft, ingredients), attempted);
  return { ingredients, draft, rows, cost, issues };
};

describe("calculator cost estimate from original quantities and price fallback", () => {
  it.each(["PG", "VG"] as const)(
    "marks an unselected %s dose in VPG-only mode without changing it",
    (kind) => {
      const state = fixture();
      state.draft.input.vpgOnlyMode = true;
      state.draft.input.selectedVpgIngredientId = "vpg";
      state.draft.lines.push({ id: "invalid-base", aromaId: "", kind, percent: 20 });
      const before = JSON.stringify(state.draft);
      expect(
        state.issues(false).find((issue) => issue.key === "ui.warnings.vpgOnlyIngredientConflict")?.targets
      ).toEqual(["invalid-base", "percent:invalid-base"]);
      expect(JSON.stringify(state.draft)).toBe(before);
      state.draft.lines[1]!.percent = 0;
      expect(state.issues(false).some((issue) => issue.key === "ui.warnings.vpgOnlyIngredientConflict")).toBe(
        false
      );
    }
  );
  it.each(["PG", "VG", "Other"] as const)(
    "marks only incompatible %s rows, including an unselected draft row",
    (kind) => {
      const state = fixture();
      state.draft.input.nicBaseOnlyMode = true;
      state.draft.lines.push({ id: "invalid-base", aromaId: "", kind, percent: 20 });
      const before = JSON.stringify(state.draft);
      const modeIssue = state
        .issues(false)
        .find((issue) => issue.key === "ui.warnings.nicBaseOnlyIngredientConflict");
      expect(modeIssue?.targets).toEqual(["invalid-base", "percent:invalid-base"]);
      expect(JSON.stringify(state.draft)).toBe(before);
      state.draft.lines[1]!.percent = 0;
      expect(
        state.issues(false).some((issue) => issue.key === "ui.warnings.nicBaseOnlyIngredientConflict")
      ).toBe(false);
    }
  );
  it("counts flavor, separated bases and nicotine exactly once, including repeated ingredients", () => {
    const state = fixture();
    expect(state.cost()).toMatchObject({ totalMicros: 19_000_000, complete: true, knownRows: 3 });
    state.draft.input.targetNicMgPerMl = 2;
    expect(state.cost().totalMicros).toBe(21_000_000);
    state.draft.lines.push({ ...state.draft.lines[0]!, id: "duplicate", percent: 5 });
    expect(state.cost().totalMicros).toBe(23_000_000);
  });
  it("uses physical concentrate volume, with nicotine only when enabled", () => {
    const state = fixture();
    state.draft.input.isPreMix = true;
    state.draft.input.totalMl = 500;
    state.draft.input.targetNicMgPerMl = 2;
    expect(state.cost()).toMatchObject({ totalMicros: 25_000_000, knownRows: 1 });
    state.draft.input.allowNicInPreMix = true;
    expect(state.cost()).toMatchObject({ totalMicros: 40_000_000, knownRows: 2 });
  });
  it("uses actual VPG amounts and nicotine-only fill without charging hidden bases", () => {
    const state = fixture();
    state.draft.showVpg = true;
    state.draft.input.selectedVpgIngredientId = "vpg";
    expect(state.cost().totalMicros).toBe(19_000_000);
    state.draft.input.vpgOnlyMode = true;
    expect(state.cost().totalMicros).toBe(18_500_000);
    state.draft.input.vpgOnlyMode = false;
    state.draft.input.nicBaseOnlyMode = true;
    expect(state.cost().totalMicros).toBe(32_000_000);
  });
  it("distinguishes missing prices from explicit zero, retains original purchase fallback, and marks partial costs", () => {
    const state = fixture();
    state.ingredients[0]!.cost_per_ml = null;
    expect(state.cost()).toMatchObject({ totalMicros: 14_000_000, missingRows: 1, complete: false });
    expect(costLabel(state.cost(), "de", "EUR")).toContain("≥");
    Object.assign(state.ingredients[0]!, { purchase_cost: 10, purchase_volume_ml: 20 });
    expect(state.cost().totalMicros).toBe(19_000_000);
    state.ingredients[0]!.cost_per_ml = 0;
    expect(state.cost()).toMatchObject({ totalMicros: 14_000_000, complete: true });
    for (const ingredient of state.ingredients)
      Object.assign(ingredient, { cost_per_ml: null, purchase_cost: null });
    expect(costLabel(state.cost(), "fr", "EUR")).toBe("—");
    expect(state.cost().missingRows).toBe(3);
  });
  it("formats all supported currencies and suppresses unsafe totals instead of displaying a false price", () => {
    const state = fixture();
    expect(costLabel(state.cost(), "en", "USD")).toBe("$19.00");
    expect(costLabel(state.cost(), "en", "GBP")).toBe("£19.00");
    state.ingredients[0]!.cost_per_ml = Number.MAX_VALUE;
    expect(state.cost().overflow).toBe(true);
    expect(costLabel(state.cost(), "de", "EUR")).toBe("—");
    for (const ingredient of state.ingredients) ingredient.cost_per_ml = 90_000_000;
    expect(state.cost().overflow).toBe(false);
    state.draft.input.totalMl = 101;
    expect(state.cost().overflow).toBe(true);
  });
  it("never reports a complete estimate for an unselected nonzero ingredient line", () => {
    const state = fixture();
    state.draft.lines.push({ id: "missing", aromaId: "", kind: "Flavor", percent: 5 });
    expect(state.cost()).toMatchObject({ complete: false, missingRows: 0 });
    state.draft.input.selectedPgIngredientId = undefined;
    state.draft.input.selectedVgIngredientId = undefined;
    expect(state.cost()).toMatchObject({ complete: false, missingRows: 0 });
    state.ingredients[0]!.cost_per_ml = null;
    expect(state.cost()).toMatchObject({ complete: false, missingRows: 1 });
  });
});

describe("calculator diagnostic targets", () => {
  it("omits a weak base from the preview while keeping the selection and a single nicotine error", () => {
    const state = fixture();
    state.draft.input.targetNicMgPerMl = 6;
    state.ingredients.find((ingredient) => ingredient.id === "nic")!.nic_strength_mg_ml = 3;
    state.draft.lines[0]!.percent = 3;
    const preview = calculationFor(state.draft, state.ingredients);
    expect(preview.status).toBe("invalid");
    expect(preview.totals).toMatchObject({
      sumMl: 100,
      nicBaseMl: 0,
      nicBaseGrams: 0,
      nicAchievedMgPerMl: 0
    });
    expect(state.rows()[0]).toMatchObject({ ingredientId: "nic", ml: 0, grams: 0 });
    expect(state.issues(false)).toEqual([
      { id: "ui.warnings.nicBaseTooWeak", key: "ui.warnings.nicBaseTooWeak", targets: ["nicotine-base"] }
    ]);
    state.draft.input.targetNicMgPerMl = 0.6;
    expect(state.issues(false)).toEqual([]);
    expect(calculationFor(state.draft, state.ingredients).totals.nicBaseMl).toBeCloseTo(20);
  });
  it("attributes a carrier overflow to the selected base only if removing it resolves the ratio", () => {
    const state = fixture();
    state.draft.input.targetNicMgPerMl = 9;
    expect(state.issues(false)).toEqual([
      {
        id: "ui.warnings.nicBaseCarrierConflict",
        key: "ui.warnings.nicBaseCarrierConflict",
        targets: ["nicotine-base"]
      }
    ]);
    expect(calculationFor(state.draft, state.ingredients).totals).toMatchObject({
      sumMl: 100,
      nicBaseMl: 0,
      pgMl: 40,
      vgMl: 50
    });
    state.draft.lines[0]!.percent = 60;
    state.draft.input.targetNicMgPerMl = 1;
    expect(state.issues(false).map((issue) => issue.key)).toContain("ui.warnings.carrierTargetNotReached");
    expect(calculationFor(state.draft, state.ingredients).totals.nicBaseMl).toBeGreaterThan(0);
  });
  it.each([0, 20])(
    "attributes excess nicotine only to the contributing dose rows with a %s mg/ml fixed base",
    (strength) => {
      const state = fixture();
      state.draft.input.targetNicMgPerMl = 1;
      state.ingredients.find((ingredient) => ingredient.id === "nic")!.nic_strength_mg_ml = strength;
      state.ingredients.push({ ...newIngredient(), id: "shot", kind: "Nicotine", nic_strength_mg_ml: 20 });
      state.draft.lines.push({ id: "dose", aromaId: "shot", kind: "Nicotine", percent: 10 });
      const excess = { key: "ui.warnings.nicExceeded", id: "ui.warnings.nicExceeded" };
      expect(calculationFor(state.draft, state.ingredients).totals).toMatchObject({
        sumMl: 100,
        nicBaseMl: 0,
        nicAchievedMgPerMl: 2
      });
      expect(state.issues(false)).toEqual([{ ...excess, targets: ["dose", "percent:dose"] }]);
      state.ingredients[0]!.nic_strength_mg_ml = 2;
      expect(state.issues(false)).toEqual([
        { ...excess, targets: ["line", "percent:line", "dose", "percent:dose"] }
      ]);
    }
  );
  it("counts nicotine in independently dosed lines in both a valid mix and the preview without a weak fixed base", () => {
    const state = fixture();
    state.ingredients.push({ ...newIngredient(), id: "shot", kind: "Nicotine", nic_strength_mg_ml: 20 });
    state.draft.lines.push({ id: "dose", aromaId: "shot", kind: "Nicotine", percent: 10 });
    state.draft.input.targetNicMgPerMl = 3;
    expect(calculationFor(state.draft, state.ingredients)).toMatchObject({
      status: "valid",
      totals: { sumMl: 100, nicBaseMl: 5, nicFromLinesMg: 200, nicAchievedMgPerMl: 3 }
    });
    state.draft.input.targetNicMgPerMl = 6;
    state.ingredients.find((ingredient) => ingredient.id === "nic")!.nic_strength_mg_ml = 3;
    expect(calculationFor(state.draft, state.ingredients)).toMatchObject({
      status: "invalid",
      errors: ["ui.warnings.nicBaseTooWeak"],
      totals: { sumMl: 100, nicBaseMl: 0, nicFromLinesMg: 200, nicAchievedMgPerMl: 2 },
      lines: { dose: { ml: 10, nicMgTotal: 200 } }
    });
  });
  it("keeps the original error for an invalid target volume", () => {
    const state = fixture();
    state.draft.input.totalMl = 0;
    expect(state.issues()).toEqual([
      { id: "ui.warnings.invalidVolume", key: "ui.warnings.invalidVolume", targets: ["target-volume"] }
    ]);
  });
  it("rejects blank, nonfinite and out-of-range fields rather than saving clamped values", () => {
    const state = fixture();
    state.draft.name = " ";
    state.draft.steepDays = Number.NaN;
    expect(state.issues(false)).toEqual([]);
    expect(state.issues().map((issue) => issue.id)).toEqual(["name", "steep-days"]);
    state.draft.lines[0]!.percent = Number.NaN;
    state.draft.input.targetNicMgPerMl = -1;
    state.draft.input.targetPgPct = Number.NaN;
    expect(state.issues().flatMap((issue) => issue.targets)).toEqual(
      expect.arrayContaining(["percent:line", "target-nicotine", "pg-base", "vg-base"])
    );
  });
  it("marks every unresolved dose before saving and clears the warning after selecting ingredients", () => {
    const state = fixture();
    state.draft.lines.push(
      { id: "deleted", aromaId: "old", kind: "Flavor", percent: 5 },
      { id: "positive", aromaId: "", kind: "Flavor", percent: 1 },
      { id: "blank", aromaId: "", kind: "Flavor", percent: 0 }
    );
    for (const attempted of [false, true]) {
      expect(state.issues(attempted)).toEqual([
        expect.objectContaining({ key: "ui.warnings.ingredientMissing", targets: ["deleted", "positive"] })
      ]);
    }
    state.draft.lines[1]!.aromaId = "flavor";
    expect(state.issues(false)[0]?.targets).toEqual(["positive"]);
    state.draft.lines[2]!.percent = 0;
    expect(state.issues(false)).toEqual([]);
    expect(state.cost().complete).toBe(true);
  });
  it("marks type changes before saving and ignores hidden nonflavor premix lines", () => {
    const state = fixture();
    state.draft.lines[0]!.aromaId = "pg";
    expect(state.issues(false)).toContainEqual(
      expect.objectContaining({ id: "selection:line", key: "calculatorSelectionChanged", targets: ["line"] })
    );
    state.draft.lines[0]!.aromaId = "";
    state.draft.lines[0]!.kind = "PG";
    state.draft.input.isPreMix = true;
    state.draft.input.addToPremixStock = true;
    expect(state.issues()).toEqual([]);
  });
  it("allows formula calculation without selected separated bases; stock mode reports every requirement", () => {
    const state = fixture();
    state.draft.input.selectedPgIngredientId = undefined;
    expect(state.issues()).toEqual([]);
    const shortages = calculationShortages(state.draft, state.ingredients);
    expect(shortages.find((shortage) => shortage.requirementKey === "pg")).toMatchObject({
      reason: "missing-selection",
      requiredMl: 40
    });
    const text = shortageText(
      shortages.find((shortage) => shortage.requirementKey === "pg")!,
      state.rows(),
      state.ingredients,
      "de",
      workflowText("de")
    );
    expect(text).toContain("PG");
    expect(text).toContain("40 ml");
  });
  it("aggregates duplicate deficits and explains total package availability in DE/EN/FR", () => {
    const state = fixture();
    state.draft.lines.push({ ...state.draft.lines[0]!, id: "second", percent: 5 });
    Object.assign(state.ingredients[0]!, {
      package_management_enabled: 1,

      stock_ml: 10
    });
    const shortages = calculationShortages(state.draft, state.ingredients);
    expect(shortages).toHaveLength(1);
    expect(shortages[0]).toMatchObject({ requiredMl: 15, availableMl: 10, shortfallMl: 5 });
    for (const language of APP_BUNDLED_LANGUAGE_OPTIONS) {
      const text = shortageText(
        shortages[0]!,
        state.rows(),
        state.ingredients,
        language,
        workflowText(language)
      );
      expect(text).toContain("CAP · Almond");
      expect(text).not.toMatch(/calculatorPackageShortage|\{\{/);
    }
    expect(shortageText(shortages[0]!, state.rows(), state.ingredients, "de", workflowText("de"))).toContain(
      "in Gebinden verfügbar 10 ml"
    );
  });
});

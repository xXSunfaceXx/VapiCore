import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { createProfileService, PROFILE_DATABASE_FILENAME, type ProfileService } from "./profile-service";
import { VapiDB } from "../db";
import { newIngredient } from "../../renderer/application/ingredients/model";
import { draftFromRecipe, newCalculatorDraft } from "../../renderer/application/calculator/model";
import { calculationFromDraft } from "../../renderer/application/calculator/command";

const roots: string[] = [];
const services: ProfileService[] = [];
const fixture = async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vapicore-recipe-sources-"));
  roots.push(root);
  const directory = path.join(root, "profile");
  const service = createProfileService({ profileDirectory: directory });
  services.push(service);
  await service.setup({
    language: "de",
    theme: "dark",
    protection: { mode: "plain" },
    networkEnabled: false,
    inventoryAutomationEnabled: false,
    packageManagementEnabled: false,
    recipePackageManagementEnabled: false,
    statisticsEnabled: false,
    totpSetupAfterSetup: false
  });
  const common = { ...newIngredient(), manufacturer: "Test", stock_ml: 1000 };
  const ingredients = await service.saveIngredients([
    { ...common, id: "flavor", name: "Aroma" },
    { ...common, id: "pg", name: "PG", kind: "PG" },
    { ...common, id: "vg", name: "VG", kind: "VG", carrier: "VG", pg_pct: 0, vg_pct: 100 },
    { ...common, id: "vpg", name: "VPG", kind: "Other", carrier: "Mixed", pg_pct: 50, vg_pct: 50 },
    { ...common, id: "nicotine", name: "Nicotine", kind: "Nicotine", nic_strength_mg_ml: 20 }
  ]);
  const draft = newCalculatorDraft();
  draft.name = "Source recipe";
  draft.steepDays = 7;
  draft.lines = [{ id: "flavor-line", aromaId: "flavor", kind: "Flavor", percent: 5 }];
  Object.assign(draft.input, {
    targetNicMgPerMl: 3,
    selectedPgIngredientId: "pg",
    selectedVgIngredientId: "vg",
    selectedVpgIngredientId: "vpg",
    selectedNicIngredientId: "nicotine"
  });
  const command = () => ({
    operationId: randomUUID(),
    ...calculationFromDraft(draft, ingredients, "source-recipe"),
    fromStock: false,
    startSteeping: false,
    outputPackage: null
  });
  const change = async (id: string, remove: boolean) => {
    if (remove) {
      const database = new VapiDB(path.join(directory, PROFILE_DATABASE_FILENAME), null, {
        fileMustExist: true
      });
      try {
        database.deleteIngredient(id);
      } finally {
        database.close();
      }
    } else {
      const original = (await service.listIngredients()).find((entry) => entry.id === id)!;
      await service.saveIngredients([
        { ...original, kind: id === "flavor" ? "Other" : "Flavor", nic_strength_mg_ml: null }
      ]);
    }
  };
  const snapshot = async () => ({
    ingredients: await service.listIngredients(),
    recipes: await service.listRecipes(),
    liquids: await service.listLiquids()
  });
  const remix = async (fromStock: boolean) => {
    const context = await service.getRecipeRemixContext({ id: "source-recipe" });
    return {
      operationId: randomUUID(),
      recipeId: "source-recipe",
      expectedRevision: context.detail.recipe.row_revision!,
      amountMl: 100,
      fromStock,
      startSteeping: true,
      outputPackage: null
    };
  };
  return { service, directory, draft, ingredients, command, change, snapshot, remix };
};
afterEach(async () => {
  for (const service of services.splice(0)) await service.close();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});
const sources = ["pg", "vg", "vpg", "nicotine", "flavor"];
const changes = sources.flatMap((id) => [false, true].map((remove) => ({ id, remove })));

describe("recipe source identity at the Main boundary", () => {
  it("can resave and mix at zero strength after deleting the former nicotine base", async () => {
    const state = await fixture();
    const { recipe } = (await state.service.saveCalculation(state.command())).detail;
    await state.change("nicotine", true);
    const ingredients = await state.service.listIngredients();
    const draft = draftFromRecipe((await state.service.getRecipe({ id: recipe.id }))!, ingredients);
    expect(draft.input.selectedNicIngredientId).toBe("nicotine");
    const command = () => ({
      operationId: randomUUID(),
      ...calculationFromDraft(draft, ingredients, "unused"),
      fromStock: true,
      startSteeping: false,
      outputPackage: null
    });
    await expect(state.service.saveCalculation(command())).rejects.toThrow("RECIPE_SOURCE_CHANGED");
    draft.input.targetNicMgPerMl = 0;
    const result = await state.service.saveCalculation(command());
    expect(result.producedMl).toBe(100);
    expect(result.detail.recipe).toMatchObject({ id: recipe.id, target_nic_mg_ml: 0 });
    expect(JSON.parse(result.detail.recipe.payload_json!).target.selectedNicIngredientId).toBeUndefined();
    expect(await state.service.listLiquids()).toMatchObject([{ nic_mg_ml: 0, stock_ml: 100 }]);
  });
  it.each(["formula", "manual"])(
    "allows deliberately unselected bases with zero stock (%s)",
    async (mode) => {
      const state = await fixture();
      await state.service.saveIngredients(
        state.ingredients.map((ingredient) => ({ ...ingredient, stock_ml: 0 }))
      );
      for (const key of [
        "selectedPgIngredientId",
        "selectedVgIngredientId",
        "selectedVpgIngredientId",
        "selectedNicIngredientId"
      ] as const)
        delete state.draft.input[key];
      state.draft.input.targetNicMgPerMl = 0;
      const before = await state.service.listIngredients();
      expect(
        (await state.service.saveCalculation({ ...state.command(), startSteeping: mode === "manual" }))
          .producedMl
      ).toBe(mode === "manual" ? 100 : 0);
      expect(await state.service.listIngredients()).toEqual(before);
    }
  );
  it.each(["nicotine", "vpg", "premix", "premix-nicotine"])(
    "ignores inactive base choices (%s)",
    async (mode) => {
      const state = await fixture();
      state.draft.input.nicBaseOnlyMode = mode === "nicotine";
      state.draft.input.vpgOnlyMode = mode === "vpg";
      state.draft.input.isPreMix = mode.startsWith("premix");
      state.draft.input.allowNicInPreMix = mode === "premix-nicotine";
      const command = { ...state.command(), fromStock: true };
      const inactive = [
        "pg",
        "vg",
        ...(mode !== "vpg" ? ["vpg"] : []),
        ...(mode === "premix" ? ["nicotine"] : [])
      ];
      for (const id of inactive) await state.change(id, true);
      const result = await state.service.saveCalculation(command);
      expect(result.producedMl).toBeGreaterThan(0);
      expect(JSON.parse(result.detail.recipe.payload_json!).target).toMatchObject(
        JSON.parse(command.recipe.payload_json!).target
      );
    }
  );
  it.each([false, true])(
    "honors confirmed receipts after source deletion and profile reopen (remix=%s)",
    async (remix) => {
      const state = await fixture();
      const calculation = { ...state.command(), fromStock: !remix };
      const saved = await state.service.saveCalculation(calculation);
      const remixCommand = remix ? await state.remix(true) : null;
      const result = remixCommand ? await state.service.commitRecipeRemix(remixCommand) : saved;
      for (const id of sources) await state.change(id, true);
      const before = await state.snapshot();
      await state.service.close();
      const reopened = createProfileService({ profileDirectory: state.directory });
      services.push(reopened);
      await reopened.getStatus();
      expect(
        remixCommand
          ? await reopened.commitRecipeRemix(remixCommand)
          : await reopened.saveCalculation(calculation)
      ).toEqual(result);
      expect(await reopened.listIngredients()).toEqual(before.ingredients);
      expect(await reopened.listRecipes()).toEqual(before.recipes);
      expect(await reopened.listLiquids()).toEqual(before.liquids);
    }
  );
  it("allows an explicitly corrected calculator selection without altering the failed command", async () => {
    const state = await fixture();
    const original = { ...state.command(), fromStock: true };
    await state.change("vpg", false);
    await expect(state.service.saveCalculation(original)).rejects.toThrow("RECIPE_SOURCE_CHANGED");
    const replacement = {
      ...state.ingredients.find((ingredient) => ingredient.id === "vpg")!,
      id: "replacement",
      row_revision: undefined
    };
    await state.service.saveIngredients([replacement]);
    state.ingredients.push(replacement);
    state.draft.input.selectedVpgIngredientId = replacement.id;
    const corrected = { ...state.command(), fromStock: true };
    expect((await state.service.saveCalculation(corrected)).producedMl).toBe(100);
    expect(JSON.parse(original.recipe.payload_json!).target.selectedVpgIngredientId).toBe("vpg");
    const before = await state.snapshot();
    expect((await state.service.saveCalculation(corrected)).producedMl).toBe(100);
    expect(await state.snapshot()).toEqual(before);
  });
  it.each(changes.flatMap((change) => ["formula", "manual", "stock"].map((mode) => ({ ...change, mode }))))(
    "rejects stale calculator source $id (remove=$remove, mode=$mode) atomically",
    async ({ id, remove, mode }) => {
      const state = await fixture();
      const command = { ...state.command(), fromStock: mode === "stock", startSteeping: mode === "manual" };
      await state.change(id, remove);
      const before = await state.snapshot();
      await expect(state.service.saveCalculation(command)).rejects.toThrow("RECIPE_SOURCE_CHANGED");
      expect(await state.snapshot()).toEqual(before);
    }
  );
  it.each(changes)("rejects stale stock-remix source $id (remove=$remove)", async ({ id, remove }) => {
    const state = await fixture();
    await state.service.saveCalculation(state.command());
    const command = await state.remix(true);
    await state.change(id, remove);
    const before = await state.snapshot();
    await expect(state.service.commitRecipeRemix(command)).rejects.toThrow("RECIPE_SOURCE_CHANGED");
    expect(await state.snapshot()).toEqual(before);
  });
  it.each(changes)(
    "preserves manual snapshot production after $id changes (remove=$remove)",
    async ({ id, remove }) => {
      const state = await fixture();
      const saved = await state.service.saveCalculation(state.command());
      const command = await state.remix(false);
      await state.change(id, remove);
      const before = await state.snapshot();
      expect(await state.service.commitRecipeRemix(command)).toEqual({ producedMl: 100 });
      const after = await state.snapshot();
      expect(after.ingredients).toEqual(before.ingredients);
      expect(after.recipes).toEqual(before.recipes);
      expect(after.liquids).toHaveLength(1);
      const liquid = (await state.service.getLiquid({ id: after.liquids[0]!.id }))!;
      expect(liquid.liquid.steep_started_at).not.toBeNull();
      expect(JSON.parse(liquid.liquid.snapshot_json)).toMatchObject({ recipe: saved.detail.recipe });
    }
  );
});

import { newOutputDraft, outputTarget } from "../../renderer/application/production/output-model";
import { newMixDraft, mixDraftSources } from "../../renderer/application/production/mix-draft";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { VapiDB } from "../db";
import { openSqliteDatabase } from "../sqlite-driver";
import { createProfileService, PROFILE_DATABASE_FILENAME, type ProfileService } from "./profile-service";
import { newIngredient } from "../../renderer/application/ingredients/model";
import { newCalculatorDraft } from "../../renderer/application/calculator/model";
import { recipeDetails } from "../../renderer/application/calculator/recipe-details";
import { recipeRemixPreviewSchema } from "../../shared/application/recipe-remix-contract";
import { calculationFromDraft } from "../../renderer/application/calculator/command";

const services: ProfileService[] = [];
const roots: string[] = [];
const harness = async (automation = false, packages = false) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vapicore-calculation-test-"));
  roots.push(root);
  const service = createProfileService({ profileDirectory: path.join(root, "profile") });
  services.push(service);
  await service.setup({
    language: "de",
    theme: "dark",
    protection: { mode: "plain" },
    networkEnabled: false,
    inventoryAutomationEnabled: automation,
    packageManagementEnabled: false,
    recipePackageManagementEnabled: packages,
    statisticsEnabled: false,
    totpSetupAfterSetup: false
  });
  const ingredients = await service.saveIngredients([
    { ...newIngredient(), id: "flavor", name: "Almond", manufacturer: "CAP", stock_ml: 20 },
    { ...newIngredient(), id: "pg", name: "PG", manufacturer: "Test", kind: "PG", stock_ml: 100 },
    {
      ...newIngredient(),
      id: "vg",
      name: "VG",
      manufacturer: "Test",
      kind: "VG",
      carrier: "VG",
      pg_pct: 0,
      vg_pct: 100,
      density_g_ml: 1.26,
      stock_ml: 100
    }
  ]);
  const draft = newCalculatorDraft();
  draft.name = "Test recipe";
  draft.steepDays = 12;
  draft.lines = [{ id: "line", aromaId: "flavor", kind: "Flavor", percent: 10 }];
  draft.input.selectedPgIngredientId = "pg";
  draft.input.selectedVgIngredientId = "vg";
  const command = () => ({
    operationId: randomUUID(),
    ...calculationFromDraft(draft, ingredients, "recipe:test"),
    fromStock: false,
    startSteeping: false
  });
  const withDb = <Value>(action: (db: VapiDB) => Value) => {
    const db = new VapiDB(path.join(root, "profile", PROFILE_DATABASE_FILENAME), null, {
      fileMustExist: true
    });
    try {
      return action(db);
    } finally {
      db.close();
    }
  };
  const remix = async (amountMl = 100) => {
    const context = await service.getRecipeRemixContext({ id: "recipe:test" });
    return {
      operationId: randomUUID(),
      recipeId: "recipe:test",
      expectedRevision: context.detail.recipe.row_revision!,
      amountMl,
      fromStock: automation,
      startSteeping: true,
      outputPackage: outputTarget(newOutputDraft(amountMl, randomUUID(), "Bottle"), context.output, amountMl)
    };
  };
  return {
    service,
    file: path.join(root, "profile", PROFILE_DATABASE_FILENAME),
    ingredients,
    draft,
    command,
    withDb,
    remix,
    reopen: () => {
      const next = createProfileService({ profileDirectory: path.join(root, "profile") });
      services.push(next);
      return next;
    }
  };
};
afterEach(async () => {
  for (const service of services.splice(0)) await service.close();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});
describe("recipe remix and calculator destination native workflows", () => {
  describe.each([false, true])("small stock deductions (packages=%s)", (packages) => {
    const prepare = async (target: number, stockMl: number) => {
      const state = await harness(true);
      state.draft.input.totalMl = target;
      state.draft.lines[0]!.percent = 0.01;
      await state.service.saveIngredients([
        { ...state.ingredients.find((row) => row.id === "flavor")!, stock_ml: stockMl }
      ]);
      if (packages) {
        state.withDb((db) => {
          db.setPackageManagementEnabled(true);
          if (!stockMl) return;
          db.replaceIngredientPackages(
            "flavor",
            db.getIngredient("flavor")!.package_inventory_revision!,
            [0.0001, stockMl - 0.0001].map((ml, index) => ({
              id: "flavor-" + index,
              label: String(index),
              capacity_ml: ml,
              remaining_ml: ml,
              storage_container_id: null,
              storage_position: null
            }))
          );
        });
      }
      return state;
    };
    describe.each(["calculator", "remix"])("%s", (source) => {
      const snapshot = (state: Awaited<ReturnType<typeof prepare>>, receipt: string) =>
        state.withDb((db) => ({
          receipt: db.getAppState(receipt),
          bottles: packages ? db.getIngredientPackagesSnapshot("flavor") : null,
          ingredients: db.listIngredients(),
          recipes: db.listRecipes(),
          ledger: db.listInventoryLedger(),
          batches: db.listMixBatches()
        }));
      it.each([10, 0.000499])(
        "rechecks the stored result after reopening with %s ml available",
        async (stock) => {
          const state = await prepare(5, stock);
          const command = { ...state.command(), fromStock: true };
          const key =
            "mutation-receipt:" +
            (source === "remix" ? "flat-recipe-remix:" : "flat-calculation:") +
            command.operationId;
          let submit: (service: ProfileService, changed?: boolean) => Promise<{ producedMl: number }>;
          if (source === "remix") {
            await state.service.saveCalculation(state.command());
            const context = await state.service.getRecipeRemixContext({ id: command.recipe.id });
            const request = {
              recipeId: command.recipe.id,
              expectedRevision: context.detail.recipe.row_revision!,
              amountMl: 5,
              fromStock: true,
              sources: context.sources
            };
            const preview = await state.service.previewRecipeRemix(request);
            expect(preview.canCommit).toBe(stock === 10);
            expect(preview.missingFlavors ?? []).toMatchObject(
              stock === 10 ? [] : [{ ingredientId: "flavor", availableMl: stock, shortfallMl: 0.000001 }]
            );
            submit = (service, changed = false) =>
              service.commitRecipeRemix({
                ...request,
                operationId: command.operationId,
                previewToken: preview.previewToken,
                startSteeping: changed,
                outputPackage: null
              });
          } else {
            submit = (service, changed = false) =>
              service.saveCalculation({ ...command, startSteeping: changed });
          }
          const before = snapshot(state, key);
          expect(before.receipt).toBeNull();
          if (stock === 10) await submit(state.service);
          else await expect(submit(state.service)).rejects.toThrow();
          const after = snapshot(state, key);
          await state.service.close();
          const reopened = state.reopen();
          expect((await reopened.getStatus()).phase).toBe("ready");
          if (stock === 10) {
            expect(after.receipt).toBeTruthy();
            expect(after.batches).toHaveLength(1);
            expect(after.batches[0]!.components.find((row) => row.item_id === "flavor")).toMatchObject({
              amount_ml: 0.0005,
              tracked_ml: 0.0005
            });
            expect(
              after.ledger
                .filter((row) => row.item_id === "flavor" && row.event_type === "mix-consumption")
                .map((row) => row.delta_ml)
            ).toEqual([-0.0005]);
            if (packages) expect(after.bottles?.packages.map((row) => row.remaining_ml)).toEqual([0, 9.9995]);
            expect((await submit(reopened)).producedMl).toBe(5);
            await expect(submit(reopened, true)).rejects.toThrow(/different command/);
          } else expect(after).toEqual(before);
          expect(await reopened.listLiquids()).toHaveLength(stock === 10 ? 1 : 0);
          expect(snapshot(state, key)).toEqual(after);
        }
      );
      if (source === "calculator")
        it("rolls back the entire mix when saving its receipt fails", async () => {
          const state = await prepare(5, 10);
          const request = { ...state.command(), fromStock: true };
          const key = "mutation-receipt:flat-calculation:" + request.operationId;
          const before = snapshot(state, key);
          const db = openSqliteDatabase(state.file, { fileMustExist: true });
          try {
            db.exec(
              "CREATE TRIGGER stop_receipt BEFORE INSERT ON app_state WHEN NEW.key LIKE 'mutation-receipt:flat-calculation:%' BEGIN SELECT RAISE(ABORT,'stop_receipt'); END"
            );
            await expect(state.service.saveCalculation(request)).rejects.toThrow(/stop_receipt/);
            db.exec("DROP TRIGGER stop_receipt");
          } finally {
            db.close();
          }
          expect(snapshot(state, key)).toEqual(before);
          await state.service.close();
          const reopened = state.reopen();
          expect((await reopened.getStatus()).phase).toBe("ready");
          expect(await reopened.listLiquids()).toHaveLength(0);
          expect(snapshot(state, key)).toEqual(before);
        });
      const production = async (target: number, stockMl: number) => {
        const state = await prepare(target, stockMl);
        if (source === "remix") {
          await state.service.saveCalculation(state.command());
          const request = await state.remix(target);
          return { state, submit: () => state.service.commitRecipeRemix(request) };
        }
        const request = { ...state.command(), fromStock: true };
        return { state, submit: () => state.service.saveCalculation(request) };
      };
      it.each([
        [4, 0.0004, 9.9996],
        [5, 0.0005, 9.9995],
        [6, 0.0006, 9.9994]
      ] as const)(
        "tracks %s ml target exactly once in packages, ledger, snapshot and statistics",
        async (target, used, left) => {
          const { state, submit } = await production(target, 10);
          const first = await submit();
          expect(await submit()).toEqual(first);
          state.withDb((db) => {
            expect(db.getIngredient("flavor")!.stock_ml).toBe(left);
            if (packages) {
              expect(
                db.getIngredientPackagesSnapshot("flavor")!.packages.map((row) => row.remaining_ml)
              ).toEqual([0, left]);
            }
            const usage = db
              .listInventoryLedger()
              .filter((entry) => entry.event_type === "mix-consumption" && entry.item_id === "flavor");
            expect(usage.map((entry) => entry.delta_ml)).toEqual([-used]);
            const batches = db.listMixBatches();
            expect(batches).toHaveLength(1);
            expect(batches[0]!.components.find((row) => row.item_id === "flavor")).toMatchObject({
              amount_ml: used,
              tracked_ml: used,
              untracked_ml: 0
            });
            const stats = db.queryStatistics({ granularity: "day", fromDate: null, toDate: null });
            expect(stats.buckets.reduce((sum, bucket) => sum + bucket.consumption.flavorMl, 0)).toBeCloseTo(
              used,
              8
            );
          });
        }
      );
      it("rejects a small deduction from an empty ingredient without recording a batch", async () => {
        const { state, submit } = await production(5, 0);
        const before = state.withDb((db) => db.listInventoryLedger());
        await expect(submit()).rejects.toThrow("VAPICORE_RECIPE_MIX_STOCK_SHORTAGE");
        expect(await state.service.listLiquids()).toEqual([]);
        state.withDb((db) => {
          expect(db.listInventoryLedger()).toEqual(before);
          expect(db.listMixBatches()).toEqual([]);
        });
      });
    });
  });
  it.each([false, true])(
    "uses the previewed ingredients and costs for the liquid only (stock=%s)",
    async (automation) => {
      const state = await harness(automation);
      await state.service.saveIngredients([
        ...state.ingredients.map((row) => ({ ...row, cost_per_ml: 0.1 })),
        {
          ...state.ingredients[1]!,
          row_revision: undefined,
          id: "replacement",
          name: "Alternative PG",
          density_g_ml: 1.05,
          cost_per_ml: 0.25
        }
      ]);
      const saved = await state.service.saveCalculation(state.command());
      const detailBefore = await state.service.getRecipe({ id: saved.detail.recipe.id });
      const context = await state.service.getRecipeRemixContext({ id: saved.detail.recipe.id });
      expect(context.options.pg.map((row) => row.id)).toContain("replacement");
      const request = {
        recipeId: saved.detail.recipe.id,
        expectedRevision: saved.detail.recipe.row_revision!,
        amountMl: 100,
        fromStock: automation,
        sources: {
          ...context.sources,
          selectedPgIngredientId: "replacement",
          targetPgPct: 60,
          targetVgPct: 40
        }
      };
      const preview = await state.service.previewRecipeRemix(request);
      expect(preview).toMatchObject({
        canCommit: true,
        shortages: [],
        costComplete: true,
        costMicros: 17_500_000,
        achievedPgPct: 60,
        achievedVgPct: 40
      });
      expect(preview.components).toContainEqual(
        expect.objectContaining({ kind: "PG", name: "Alternative PG", ml: 50, grams: 52.5, percent: 50 })
      );
      const commit = {
        ...request,
        operationId: randomUUID(),
        previewToken: preview.previewToken,
        startSteeping: false,
        outputPackage: null
      };
      const mixed = await state.service.commitRecipeRemix(commit);
      expect(await state.service.commitRecipeRemix(commit)).toEqual(mixed);
      expect(await state.service.getRecipe({ id: saved.detail.recipe.id })).toEqual(detailBefore);
      const stock = await state.service.listIngredients();
      expect(stock.find((row) => row.id === "pg")!.stock_ml).toBe(100);
      expect(stock.find((row) => row.id === "replacement")!.stock_ml).toBe(automation ? 50 : 100);
      const liquids = await state.service.listLiquids();
      expect(liquids).toHaveLength(1);
      expect(liquids[0]?.production_cost).toMatchObject({ totalMicros: 17_500_000, complete: true });
      const result = (await state.service.getLiquid({ id: liquids[0]!.id }))!;
      expect(result.liquid).toMatchObject({
        pg_pct: 60,
        vg_pct: 40,
        produced_ml: 100
      });
      expect(JSON.parse(result.liquid.snapshot_json).components).toContainEqual(
        expect.objectContaining({ kind: "PG", name: "Alternative PG", amountMl: 50 })
      );
    }
  );
  it.each([false, true])(
    "remixes a 6 mg/ml recipe with a weaker nicotine-only source (stock=%s)",
    async (automation) => {
      const state = await harness(automation);
      const shots = await state.service.saveIngredients(
        [20, 3].map((strength) => ({
          ...newIngredient(),
          id: `nic-${strength}`,
          name: `Shot ${strength}`,
          manufacturer: "Test",
          kind: "Nicotine" as const,
          nic_strength_mg_ml: strength,
          carrier: "Mixed" as const,
          pg_pct: 30,
          vg_pct: 70,
          stock_ml: 100,
          cost_per_ml: 0.1
        }))
      );
      await state.service.saveIngredients([{ ...state.ingredients[0]!, cost_per_ml: 0.5 }]);
      state.draft.input.targetNicMgPerMl = 6;
      state.draft.input.selectedNicIngredientId = "nic-20";
      const saved = await state.service.saveCalculation({
        operationId: randomUUID(),
        ...calculationFromDraft(state.draft, [...state.ingredients, ...shots], "recipe:test"),
        startSteeping: false,
        fromStock: false
      });
      const recipeId = saved.detail.recipe.id;
      const context = await state.service.getRecipeRemixContext({ id: recipeId });
      expect(context.sources).toMatchObject({ targetNicMgMl: 6, selectedNicIngredientId: "nic-20" });
      const drawerDraft = newMixDraft(100, context.sources, newOutputDraft(100, randomUUID()));
      const sources = mixDraftSources({ ...drawerDraft, nicOnly: true, nicotineId: "nic-3" });
      expect(sources).toMatchObject({ targetNicMgMl: 0, targetPgPct: 0, targetVgPct: 0 });
      const request = {
        recipeId,
        expectedRevision: saved.detail.recipe.row_revision!,
        amountMl: 100,
        fromStock: automation,
        sources: automation ? { ...sources, targetNicMgMl: 6, targetPgPct: 50, targetVgPct: 50 } : sources
      };
      const missing = await state.service.previewRecipeRemix({
        ...request,
        sources: { ...request.sources, selectedNicIngredientId: null }
      });
      expect(missing.canCommit).toBe(false);
      expect(missing.errors).toContain("ui.warnings.nicBaseRequired");
      const preview = await state.service.previewRecipeRemix(request);
      expect(preview).toMatchObject({
        canCommit: true,
        achievedNicMgMl: 2.7,
        costComplete: true,
        costMicros: 14_000_000,
        achievedPgPct: expect.closeTo(37, 8),
        achievedVgPct: expect.closeTo(63, 8)
      });
      expect(preview.components).toContainEqual(
        expect.objectContaining({ kind: "Nicotine", name: "Shot 3", ml: 90 })
      );
      await state.service.commitRecipeRemix({
        ...request,
        operationId: randomUUID(),
        previewToken: preview.previewToken,
        startSteeping: true,
        outputPackage: null
      });
      const [liquid] = await state.service.listLiquids();
      expect(liquid).toMatchObject({
        produced_ml: 100,
        nic_mg_ml: 2.7,
        production_cost: { totalMicros: 14_000_000, complete: true },
        pg_pct: expect.closeTo(37, 8),
        vg_pct: expect.closeTo(63, 8)
      });
      expect(await state.service.getRecipe({ id: recipeId })).toEqual(context.detail);
      const stock = await state.service.listIngredients();
      expect(stock.find((i) => i.id === "nic-3")?.stock_ml).toBe(automation ? 10 : 100);
      expect(stock.find((i) => i.id === "nic-20")?.stock_ml).toBe(100);
    }
  );
  it.each([false, true])(
    "withholds unachievable recipe dosages until corrected (stock=%s)",
    async (automation) => {
      const state = await harness(automation);
      state.draft.lines[0]!.percent = 3;
      await state.service.saveCalculation(state.command());
      await state.service.saveIngredients([
        {
          ...newIngredient(),
          id: "weak",
          name: "Weak",
          manufacturer: "Test",
          kind: "Nicotine",
          nic_strength_mg_ml: 3,
          carrier: "Mixed",
          pg_pct: 25,
          vg_pct: 75,
          stock_ml: 25
        }
      ]);
      const request = await state.remix();
      const context = await state.service.getRecipeRemixContext({ id: request.recipeId });
      const sources = { ...context.sources, selectedNicIngredientId: "weak", targetNicMgMl: 6 };
      const preview = (overrides = {}) =>
        state.service.previewRecipeRemix({
          amountMl: request.amountMl,
          recipeId: request.recipeId,
          expectedRevision: request.expectedRevision,
          fromStock: automation,
          sources: { ...sources, ...overrides }
        });
      const failed = recipeRemixPreviewSchema.parse(await preview());
      expect(failed).toMatchObject({
        canCommit: false,
        components: [],
        shortages: [],
        costComplete: false,
        costMicros: 0,
        errors: ["ui.warnings.nicBaseTooWeak"]
      });
      await expect(
        state.service.commitRecipeRemix({ ...request, sources, previewToken: failed.previewToken })
      ).rejects.toThrow();
      expect(await state.service.listLiquids()).toEqual([]);
      expect(await state.service.getRecipe({ id: request.recipeId })).toEqual(context.detail);
      expect(await preview({ targetNicMgMl: 0.6 })).toMatchObject({
        canCommit: true,
        errors: [],
        components: expect.arrayContaining([expect.objectContaining({ kind: "Nicotine", ml: 20 })])
      });
      expect((await preview({ targetNicMgMl: 0.6, targetPgPct: 98, targetVgPct: 2 })).errors).toEqual([
        "ui.warnings.nicBaseCarrierConflict"
      ]);
    }
  );
  it.each([
    { source: "saved", produced: false, density: 1.3 },
    { source: "saved", produced: true, density: 1.3 },
    { source: "saved", produced: true, density: 1.04 },
    { source: "old pair", produced: false, density: 1.3 },
    { source: "unknown", produced: false, density: null }
  ])(
    "retains $source mass after deletion and restart (produced=$produced, density=$density)",
    async ({ source, produced, density }) => {
      const state = await harness();
      state.draft.input.totalMl = 100;
      const ingredients = await state.service.saveIngredients(
        state.ingredients.map((row) => (row.id === "flavor" ? { ...row, density_g_ml: density ?? 1.3 } : row))
      );
      const command = {
        ...state.command(),
        ...calculationFromDraft(state.draft, ingredients, "recipe:test"),
        fromStock: produced,
        startSteeping: produced
      };
      const payload = JSON.parse(command.recipe.payload_json!);
      payload.lines[0].density_g_ml = 8;
      const saved = await state.service.saveCalculation({
        ...command,
        recipe: { ...command.recipe, payload_json: JSON.stringify(payload) }
      });
      expect(JSON.parse(saved.detail.recipe.payload_json!).lines[0].density_g_ml).toBe(density ?? 1.3);
      if (source !== "saved") {
        delete payload.lines[0].density_g_ml;
        if (source === "old pair") Object.assign(payload.lines[0], { ml: 5, grams: 6.5 });
        state.withDb((db) =>
          db.saveRecipeEdit(
            { ...saved.detail.recipe, payload_json: JSON.stringify(payload) },
            saved.detail.lines
          )
        );
      }
      const first = (await state.service.listIngredients()).find((i) => i.id === "flavor")!;
      const [changed] = await state.service.saveIngredients([{ ...first, density_g_ml: 1.5 }]);
      const before = await state.service.getRecipeRemixContext({ id: command.recipe.id });
      const request = {
        amountMl: 100,
        recipeId: command.recipe.id,
        expectedRevision: before.detail.recipe.row_revision!,
        sources: before.sources,
        fromStock: false
      };
      expect((await state.service.previewRecipeRemix(request)).components[0]!.grams).toBe(15);
      await state.service.applyListAction({
        operationId: randomUUID(),
        group: "ingredients",
        action: "delete",
        targets: [{ id: "flavor", revision: changed!.row_revision! }]
      });
      await state.service.close();
      const reopened = state.reopen();
      await reopened.getStatus();
      const preview = recipeRemixPreviewSchema.parse(await reopened.previewRecipeRemix(request));
      const grams = density === null ? null : 10 * density;
      expect(preview).toMatchObject({ canCommit: true, costComplete: false });
      expect(preview.components[0]).toMatchObject({ ml: 10, grams });
      if (source !== "old pair")
        expect(recipeDetails(before.detail, await reopened.listIngredients()).rows[0]!.grams).toBe(grams);
      expect(preview.totalGrams).toEqual(
        grams === null ? null : expect.closeTo(grams + 40 * 1.04 + 50 * 1.26, 6)
      );
      expect((await reopened.previewRecipeRemix({ ...request, fromStock: true })).canCommit).toBe(false);
      const previous = state.withDb((db) => db.listMixBatches());
      const commit = {
        ...request,
        operationId: randomUUID(),
        startSteeping: false,
        outputPackage: null,
        previewToken: preview.previewToken
      };
      const result = await reopened.commitRecipeRemix(commit);
      expect(await reopened.commitRecipeRemix(commit)).toEqual(result);
      const next = state.withDb((db) => db.listMixBatches());
      expect(next).toHaveLength(previous.length + 1);
      expect(next).toEqual(expect.arrayContaining(previous));
      const batch = next.find((row) => !previous.some((old) => old.batch.id === row.batch.id))!;
      const component = batch.components.find((c) => c.item_id === "flavor")!;
      expect(JSON.parse(component.component_snapshot_json).ingredient.density_g_ml).toBe(density);
      const totals = JSON.parse(batch.batch.recipe_snapshot_json).calculation.totals;
      expect(totals).toMatchObject({ flavorGrams: grams, sumGrams: preview.totalGrams });
    }
  );
  it("uses the saved flavor in manual production when its ID now belongs to another kind", async () => {
    const state = await harness();
    const saved = await state.service.saveCalculation(state.command());
    await state.service.saveIngredients([
      { ...state.ingredients[0]!, kind: "PG", name: "Retyped PG", cost_per_ml: 123 }
    ]);
    const context = await state.service.getRecipeRemixContext({ id: saved.detail.recipe.id });
    const request = {
      recipeId: saved.detail.recipe.id,
      expectedRevision: saved.detail.recipe.row_revision!,
      amountMl: 100,
      fromStock: false,
      sources: context.sources
    };
    const manual = await state.service.previewRecipeRemix(request);
    expect(manual.canCommit).toBe(true);
    expect(manual.components).toContainEqual(
      expect.objectContaining({ kind: "Flavor", name: "Almond", ml: 10 })
    );
    expect(manual.costMicros).toBe(0);
    await state.service.saveIngredients([
      {
        ...newIngredient(),
        id: "mix",
        name: "Mix",
        manufacturer: "Test",
        kind: "Other",
        pg_pct: 50,
        vg_pct: 50,
        carrier: "Mixed",
        stock_ml: 100
      }
    ]);
    const vpgRequest = {
      ...request,
      sources: {
        ...request.sources,
        vpgOnlyMode: true,
        selectedPgIngredientId: null,
        selectedVgIngredientId: null,
        selectedVpgIngredientId: "mix"
      }
    };
    const restricted = await state.service.previewRecipeRemix(vpgRequest);
    expect(restricted).toMatchObject({
      canCommit: false,
      errors: expect.arrayContaining(["ui.warnings.vpgOnlyIngredientConflict"])
    });
    await expect(
      state.service.commitRecipeRemix({
        ...vpgRequest,
        operationId: randomUUID(),
        previewToken: restricted.previewToken,
        startSteeping: false,
        outputPackage: null
      })
    ).rejects.toThrow();
    const stock = await state.service.previewRecipeRemix({ ...request, fromStock: true });
    expect(stock).toMatchObject({ canCommit: false, errors: ["premixSourceUnavailable"] });
    const commit = {
      ...request,
      operationId: randomUUID(),
      previewToken: manual.previewToken,
      startSteeping: false,
      outputPackage: null
    };
    await expect(
      state.service.commitRecipeRemix({ ...commit, fromStock: true, previewToken: stock.previewToken })
    ).rejects.toThrow("RECIPE_SOURCE_CHANGED");
    await state.service.commitRecipeRemix(commit);
    const liquid = (await state.service.listLiquids())[0]!;
    expect(liquid.stock_ml).toBe(100);
    expect((await state.service.listIngredients()).find((row) => row.id === "flavor")?.stock_ml).toBe(20);
  });
  it("recalculates nicotine and VPG quantities and refuses a changed preview before any production", async () => {
    const state = await harness();
    const [base] = await state.service.saveIngredients([
      {
        ...state.ingredients[0]!,
        row_revision: undefined,
        id: "nic-20",
        name: "Shot",
        kind: "Nicotine",
        nic_strength_mg_ml: 20,
        pg_pct: 50,
        vg_pct: 50,
        carrier: "Mixed",
        stock_ml: 100,
        cost_per_ml: 0.11
      },
      {
        ...state.ingredients[1]!,
        row_revision: undefined,
        id: "neutral",
        name: "VPG",
        kind: "Other",
        pg_pct: 50,
        vg_pct: 50,
        carrier: "Mixed",
        stock_ml: 100
      }
    ]);
    const recipe = await state.service.saveCalculation(state.command());
    const context = await state.service.getRecipeRemixContext({ id: recipe.detail.recipe.id });
    const request = {
      recipeId: recipe.detail.recipe.id,
      expectedRevision: recipe.detail.recipe.row_revision!,
      amountMl: 100,
      fromStock: false,
      sources: {
        ...context.sources,
        targetNicMgMl: 2,
        selectedNicIngredientId: "nic-20",
        selectedVpgIngredientId: "neutral",
        vpgOnlyMode: true
      }
    };
    const preview = await state.service.previewRecipeRemix(request);
    expect(preview).toMatchObject({ canCommit: true, achievedNicMgMl: 2 });
    expect(preview.components).toContainEqual(expect.objectContaining({ name: "Shot", ml: 10 }));
    expect(preview.components).toContainEqual(expect.objectContaining({ name: "VPG", ml: 80 }));
    await state.service.saveIngredients([{ ...base!, nic_strength_mg_ml: 10 }]);
    await expect(
      state.service.commitRecipeRemix({
        ...request,
        previewToken: preview.previewToken,
        operationId: randomUUID(),
        outputPackage: null,
        startSteeping: true
      })
    ).rejects.toThrow("RECIPE_REMIX_CHANGED");
    expect(await state.service.listLiquids()).toHaveLength(0);
    const fresh = await state.service.previewRecipeRemix(request);
    expect(fresh.components).toContainEqual(expect.objectContaining({ name: "Shot", ml: 20 }));
    const wrong = { ...request, sources: { ...request.sources, selectedNicIngredientId: "vg" } };
    const invalid = await state.service.previewRecipeRemix(wrong);
    expect(invalid.canCommit).toBe(false);
    await expect(
      state.service.commitRecipeRemix({
        ...wrong,
        previewToken: invalid.previewToken,
        operationId: randomUUID(),
        outputPackage: null,
        startSteeping: true
      })
    ).rejects.toThrow();
    expect(await state.service.listLiquids()).toHaveLength(0);
  });
  it.each([false, true])(
    "rejects an incompatible saved VPG-only formula before remix (automation=%s)",
    async (automation) => {
      const state = await harness(automation);
      await state.service.saveIngredients([
        {
          ...newIngredient(),
          id: "vpg",
          name: "Mixed base",
          manufacturer: "Test",
          kind: "Other",
          carrier: "Mixed",
          pg_pct: 50,
          vg_pct: 50,
          stock_ml: 100
        }
      ]);
      state.draft.lines.push({ id: "pg-extra", aromaId: "pg", kind: "PG", percent: 10 });
      await state.service.saveCalculation(state.command());
      state.withDb((database) => {
        const detail = database.getRecipeWithLines("recipe:test")!;
        const payload = JSON.parse(detail.recipe.payload_json!);
        payload.target.vpgOnlyMode = true;
        payload.target.selectedVpgIngredientId = "vpg";
        database.saveRecipeEdit({ ...detail.recipe, payload_json: JSON.stringify(payload) }, detail.lines);
      });
      const before = {
        recipes: await state.service.listRecipes(),
        ingredients: await state.service.listIngredients()
      };
      await expect(state.service.commitRecipeRemix(await state.remix())).rejects.toThrow();
      expect(await state.service.listRecipes()).toEqual(before.recipes);
      expect(await state.service.listIngredients()).toEqual(before.ingredients);
      expect(await state.service.listLiquids()).toHaveLength(0);
    }
  );
  it.each([false, true])(
    "rejects an incompatible saved nicotine-only formula before remix (automation=%s)",
    async (automation) => {
      const state = await harness(automation);
      state.draft.lines.push({ id: "pg-extra", aromaId: "pg", kind: "PG", percent: 10 });
      await state.service.saveCalculation(state.command());
      state.withDb((database) => {
        const detail = database.getRecipeWithLines("recipe:test")!;
        const payload = JSON.parse(detail.recipe.payload_json!);
        payload.target.nicBaseOnlyMode = true;
        database.saveRecipeEdit({ ...detail.recipe, payload_json: JSON.stringify(payload) }, detail.lines);
      });
      const before = {
        recipes: await state.service.listRecipes(),
        ingredients: await state.service.listIngredients()
      };
      await expect(state.service.commitRecipeRemix(await state.remix())).rejects.toThrow();
      expect(await state.service.listRecipes()).toEqual(before.recipes);
      expect(await state.service.listIngredients()).toEqual(before.ingredients);
      expect(await state.service.listLiquids()).toHaveLength(0);
    }
  );
  it("combines repeated flavor lines and keeps base shortages out of the missing flavors table", async () => {
    const { service, command, draft, ingredients } = await harness();
    draft.lines.push({ ...draft.lines[0]!, id: "repeat", percent: 5 });
    const saved = await service.saveCalculation(command());
    await service.saveIngredients([
      { ...ingredients.find((row) => row.id === "flavor")!, stock_ml: 12 },
      { ...ingredients.find((row) => row.id === "pg")!, stock_ml: 0 }
    ]);
    const recipeId = saved.detail.recipe.id;
    const context = await service.getRecipeRemixContext({ id: recipeId });
    const preview = async (amountMl: number, fromStock: boolean) =>
      recipeRemixPreviewSchema.parse(
        await service.previewRecipeRemix({
          recipeId,
          expectedRevision: context.detail.recipe.row_revision!,
          sources: context.sources,
          amountMl,
          fromStock
        })
      );
    const blocked = await preview(100, true);
    expect(blocked.canCommit).toBe(false);
    expect(blocked.shortages.map((row) => row.ingredientId)).toContain("pg");
    expect(blocked.missingFlavors).toEqual([
      {
        ingredientId: "flavor",
        name: "Almond",
        manufacturer: "CAP",
        catalog: false,
        availableMl: 12,
        shortfallMl: 3
      }
    ]);
    const smaller = await preview(80, true);
    expect(smaller.canCommit).toBe(false);
    expect(smaller.missingFlavors ?? []).toEqual([]);
    const manual = await preview(100, false);
    expect(manual.canCommit).toBe(true);
    expect(manual.missingFlavors ?? []).toEqual([]);
  });
  it("creates a manual liquid with no ingredient stock and optional steeping, not recipe stock", async () => {
    const state = await harness();
    await state.service.saveIngredients(state.ingredients.map((row) => ({ ...row, stock_ml: 0 })));
    await state.service.saveCalculation(state.command());
    await state.service.commitRecipeRemix(await state.remix(50));
    const first = (await state.service.listLiquids())[0]!;
    expect(first).toMatchObject({ stock_ml: 50, steep_days: 12 });
    expect(first.steep_started_at).not.toBeNull();
    await state.service.commitRecipeRemix({ ...(await state.remix(25)), startSteeping: false });
    const second = (await state.service.listLiquids()).find((row) => row.id !== first.id)!;
    expect(second.stock_ml).toBe(25);
    expect(second.steep_started_at).toBeNull();
    expect((await state.service.listIngredients()).every((row) => row.stock_ml === 0)).toBe(true);
    expect((await state.service.listRecipes())[0]?.premix_stock_ml).toBe(0);
  });
  it("enforces automated stock, rolls back shortages, and still permits voluntary deductions without automation", async () => {
    const state = await harness(true);
    await state.service.saveCalculation(state.command());
    await expect(
      state.service.commitRecipeRemix({ ...(await state.remix()), fromStock: false })
    ).rejects.toThrow("MIX_STOCK_REQUIRED");
    await expect(state.service.commitRecipeRemix(await state.remix(1000))).rejects.toThrow();
    expect(await state.service.listLiquids()).toHaveLength(0);
    expect((await state.service.listIngredients()).find((row) => row.id === "flavor")?.stock_ml).toBe(20);
    const manual = await harness();
    await manual.service.saveCalculation(manual.command());
    await manual.service.commitRecipeRemix({
      ...(await manual.remix()),
      fromStock: true,
      startSteeping: false
    });
    expect((await manual.service.listIngredients()).find((row) => row.id === "flavor")?.stock_ml).toBe(10);
    expect((await manual.service.listLiquids())[0]?.steep_started_at).not.toBeNull();
  });
  it("replays a committed remix after reopening and rejects an altered request using the same UUID", async () => {
    const state = await harness(true);
    await state.service.saveCalculation(state.command());
    expect((await state.service.listRecipes())[0]!.production_batches).toBeUndefined();
    const command = await state.remix();
    const result = await state.service.commitRecipeRemix(command);
    const liquid = (await state.service.listLiquids())[0]!;
    expect(liquid.production_batches).toMatchObject([
      {
        code: expect.stringMatching(/^L-\d{6}-01$/),
        produced_ml: liquid.produced_ml,
        mixed_at: liquid.mixed_at
      }
    ]);
    await state.service.close();
    const reopened = state.reopen();
    await reopened.getStatus();
    expect(await reopened.commitRecipeRemix(command)).toEqual(result);
    expect(await reopened.listLiquids()).toEqual([liquid]);
    expect((await reopened.getLiquid({ id: liquid.id }))?.liquid.production_batches).toEqual(
      liquid.production_batches
    );
    expect((await reopened.listIngredients()).find((row) => row.id === "flavor")?.stock_ml).toBe(10);
    await expect(reopened.commitRecipeRemix({ ...command, amountMl: 50 })).rejects.toThrow();
  });
  it("rejects stale recipes and premix bypasses without altering previously produced liquid", async () => {
    const state = await harness();
    const saved = await state.service.saveCalculation(state.command());
    const stale = await state.remix();
    await state.service.commitRecipeRemix(stale);
    await state.service.renameRecipe({
      id: stale.recipeId,
      name: "Edited formula",
      expectedRevision: saved.detail.recipe.row_revision!
    });
    await expect(state.service.commitRecipeRemix({ ...stale, operationId: randomUUID() })).rejects.toThrow(
      "RECIPE_REMIX_CHANGED"
    );
    expect((await state.service.listLiquids())[0]?.name).toBe("Test recipe");
    const premix = await harness();
    premix.draft.input.isPreMix = true;
    await premix.service.saveCalculation(premix.command());
    await expect(premix.service.getRecipeRemixContext({ id: "recipe:test" })).rejects.toThrow(
      "RECIPE_REMIX_CHANGED"
    );
    await expect(premix.service.commitRecipeRemix(stale)).rejects.toThrow("RECIPE_REMIX_CHANGED");
  });
  it("keeps all bottles of a split liquid together and gives a new mix of the same name a fresh code", async () => {
    const state = await harness(false, true);
    await state.service.saveCalculation(state.command());
    await state.service.commitRecipeRemix(await state.remix());
    const first = (await state.service.listLiquids())[0]!;
    const owner = { group: "liquids", id: first.id };
    const bottle = (await state.service.getPackageContext(owner)).packages[0]!;
    const secondId = randomUUID();
    state.withDb((db) =>
      db.replaceLiquidPackages(first.id, first.row_revision, [
        { ...bottle, remaining_ml: 40 },
        { ...bottle, id: secondId, remaining_ml: 60 }
      ])
    );
    const code = first.production_batches![0]!.code;
    expect((await state.service.getPackageContext(owner)).batchCodes).toEqual({
      [bottle.id]: code,
      [secondId]: code
    });
    await state.service.commitRecipeRemix(await state.remix());
    const next = (await state.service.listLiquids()).find((row) => row.id !== first.id)!;
    expect(next.name).toEqual(first.name);
    expect(next.production_batches![0]!.code).not.toEqual(code);
  });
  it("creates located bottles and preserves empty bottles instead of reusing them", async () => {
    const state = await harness(false, true);
    await state.service.saveCalculation(state.command());
    state.withDb((db) => db.upsertStorageContainer({ id: "box", name: "Box", code: "BX", color: "#8899AA" }));
    const command = await state.remix();
    command.outputPackage = {
      ...command.outputPackage!,
      storage_container_id: "box",
      storage_position: "A2"
    };
    await state.service.commitRecipeRemix(command);
    const liquid = (await state.service.listLiquids())[0]!;
    const snapshot = (await state.service.getLiquid({ id: liquid.id }))!;
    expect(snapshot.packages[0]).toMatchObject({ storage_position: "A2", remaining_ml: 100 });
    expect((await state.service.getPackageContext({ group: "liquids", id: liquid.id })).batchCodes).toEqual({
      [snapshot.packages[0]!.id]: liquid.production_batches![0]!.code
    });
    state.withDb((db) =>
      db.replaceLiquidPackages(
        liquid.id,
        snapshot.liquid.row_revision,
        snapshot.packages.map((entry) => ({
          id: entry.id,
          label: entry.label,
          capacity_ml: entry.capacity_ml,
          remaining_ml: 0,

          storage_container_id: entry.storage_container_id,
          storage_position: entry.storage_position
        }))
      )
    );
    const next = await state.remix(50);
    await expect(
      state.service.commitRecipeRemix({
        ...next,
        outputPackage: {
          ...next.outputPackage!,
          mode: "existing",
          package_id: snapshot.packages[0]!.id,
          expected_remaining_ml: 0,
          capacity_ml: null
        }
      })
    ).rejects.toThrow();
    await expect(
      state.service.commitRecipeRemix({
        ...next,
        outputPackage: {
          ...next.outputPackage!,
          package_id: snapshot.packages[0]!.id
        }
      })
    ).rejects.toThrow();
    await state.service.commitRecipeRemix(next);
    await state.service.commitRecipeRemix(next);
    expect(await state.service.listLiquids()).toHaveLength(2);
    expect((await state.service.getLiquid({ id: liquid.id }))!.packages[0]).toMatchObject({
      id: snapshot.packages[0]!.id,
      remaining_ml: 0,
      storage_position: "A2"
    });
    const second = (await state.service.listLiquids()).find((row) => row.id !== liquid.id)!;
    expect((await state.service.getLiquid({ id: second.id }))!.packages[0]).toMatchObject({
      id: next.outputPackage!.package_id,
      remaining_ml: 50
    });
  });

  it("rejects missing, foreign, invalid and too small destinations atomically", async () => {
    const state = await harness(true, true);
    await state.service.saveCalculation(state.command());
    const command = await state.remix();
    for (const outputPackage of [
      null,
      { ...command.outputPackage!, inventory_kind: "primary" },
      { ...command.outputPackage!, capacity_ml: 10 },
      { ...command.outputPackage!, storage_container_id: "missing" },
      {
        ...command.outputPackage!,
        mode: "existing",
        capacity_ml: null,
        expected_remaining_ml: 0,
        package_id: "foreign"
      },
      { ...command.outputPackage!, is_open: 1 }
    ]) {
      await expect(state.service.commitRecipeRemix({ ...command, outputPackage })).rejects.toThrow();
    }
    expect(await state.service.listLiquids()).toHaveLength(0);
    expect((await state.service.listIngredients()).find((row) => row.id === "flavor")?.stock_ml).toBe(20);
  });
  it("calculator bottle amount is concentrate volume and receipts replay once", async () => {
    const state = await harness(true, true);
    state.draft.input.isPreMix = true;
    const context = await state.service.getOutputPackageContext({
      recipeId: "recipe:test",
      inventoryKind: "primary"
    });
    const output = outputTarget(newOutputDraft(10, randomUUID(), "Concentrate"), context, 10)!;
    const command = { ...state.command(), fromStock: true, outputPackage: output };
    await expect(
      state.service.saveCalculation({
        ...command,
        outputPackage: { ...output, amount_ml: 100, capacity_ml: 100 }
      })
    ).rejects.toThrow();
    expect(await state.service.listRecipes()).toHaveLength(0);
    const saved = await state.service.saveCalculation(command);
    expect(saved.producedMl).toBe(10);
    expect(await state.service.saveCalculation(command)).toEqual(saved);
    expect(state.withDb((db) => db.getRecipePackagesSnapshot("recipe:test"))!.packages[0]).toMatchObject({
      label: "Concentrate",
      remaining_ml: 10,
      capacity_ml: 10
    });
    expect(await state.service.listLiquids()).toHaveLength(0);
    const next = {
      ...command,
      operationId: randomUUID(),
      recipe: saved.detail.recipe,
      outputPackage: { ...output, package_id: randomUUID() }
    };
    await state.service.saveCalculation(next);
    const owner = { group: "premixes", id: "recipe:test" };
    const history = (await state.service.listRecipes())[0]!.production_batches!;
    expect(history).toMatchObject([
      { package_id: next.outputPackage.package_id, premix_percent: 10, produced_ml: 10 },
      {
        package_id: output.package_id,
        code: expect.stringMatching(/^P-\d{6}-01$/),
        premix_percent: 10,
        produced_ml: 10
      }
    ]);
    expect(history[0]?.code).not.toBe(history[1]?.code);
    expect(history[0]?.flavours).toBeUndefined();
    expect(
      (await state.service.getRecipe({ id: owner.id }))?.recipe.production_batches?.[0]?.flavours
    ).toEqual([{ name: "Almond", manufacturer: "CAP", percent: 10 }]);
    expect((await state.service.getPackageContext(owner)).batchCodes).toEqual({
      [next.outputPackage.package_id]: history[0]!.code,
      [output.package_id]: history[1]!.code
    });
    expect(
      state
        .withDb((db) => db.getRecipePackagesSnapshot("recipe:test"))!
        .packages.map((entry) => entry.remaining_ml)
    ).toEqual([10, 10]);
    expect((await state.service.listIngredients()).find((row) => row.id === "flavor")?.stock_ml).toBe(0);
  });
  it("calculator preserves an empty concentrate bottle and creates a separate new bottle", async () => {
    const state = await harness(true, true);
    state.draft.input.isPreMix = true;
    const context = await state.service.getOutputPackageContext({
      recipeId: "recipe:test",
      inventoryKind: "primary"
    });
    const output = outputTarget({ ...newOutputDraft(10, randomUUID(), "Refill") }, context, 10)!;
    await state.service.saveCalculation({ ...state.command(), fromStock: true, outputPackage: output });
    state.withDb((db) => {
      const snapshot = db.getRecipePackagesSnapshot("recipe:test")!;
      db.replaceRecipePackages(
        "recipe:test",
        snapshot.recipe.package_inventory_revision!,
        snapshot.packages.map((entry) => ({ ...entry, remaining_ml: 0 }))
      );
    });
    const refillContext = await state.service.getOutputPackageContext({
      recipeId: "recipe:test",
      inventoryKind: "primary"
    });
    const refill = outputTarget({ ...newOutputDraft(10, randomUUID(), "New bottle") }, refillContext, 10)!;
    expect(refill).toMatchObject({ expected_remaining_ml: null });
    const detail = (await state.service.getRecipe({ id: "recipe:test" }))!;
    await state.service.saveCalculation({
      ...state.command(),
      recipe: detail.recipe,
      fromStock: true,
      outputPackage: refill
    });
    const packages = state.withDb((db) => db.getRecipePackagesSnapshot("recipe:test"))!.packages;
    expect(packages).toHaveLength(2);
    expect(packages.find((entry) => entry.id === output.package_id)).toMatchObject({
      remaining_ml: 0,
      label: "Refill"
    });
    expect(packages.find((entry) => entry.id === refill.package_id)).toMatchObject({
      remaining_ml: 10,
      label: "New bottle"
    });
    expect((await state.service.listIngredients()).find((entry) => entry.id === "flavor")?.stock_ml).toBe(0);
  });
  it("calculator formula saves cannot create bottles and obsolete opening flags are rejected", async () => {
    const state = await harness(false, true);
    const output = outputTarget(
      newOutputDraft(100, randomUUID()),
      await state.service.getOutputPackageContext({ recipeId: "recipe:test", inventoryKind: "finished" }),
      100
    )!;
    await expect(
      state.service.saveCalculation({ ...state.command(), outputPackage: output })
    ).rejects.toThrow("OUTPUT_PACKAGE_CHANGED");
    await expect(
      state.service.saveCalculation({
        ...state.command(),
        startSteeping: true,
        outputPackage: { ...output, is_open: 1 }
      })
    ).rejects.toThrow();
    await expect(
      state.service.saveCalculation({ ...state.command(), startSteeping: true, outputPackage: null })
    ).rejects.toThrow("OUTPUT_PACKAGE_CHANGED");
    expect(await state.service.listRecipes()).toHaveLength(0);
  });
});

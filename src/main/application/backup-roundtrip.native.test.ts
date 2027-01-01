import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { calculationFromDraft } from "../../renderer/application/calculator/command";
import { newCalculatorDraft } from "../../renderer/application/calculator/model";
import { draftRecord } from "../../renderer/application/calculator/persistence";
import { newIngredient } from "../../renderer/application/ingredients/model";
import { newOutputDraft, outputTarget } from "../../renderer/application/production/output-model";
import { openSqliteDatabase } from "../sqlite-driver";
import { readBackupZip } from "./database-backup-zip.test-support";
import { prepareProfileLocation } from "./profile-location";
import { createProfileService, PROFILE_DATABASE_FILENAME, type ProfileService } from "./profile-service";

function snapshot(profileDirectory: string, password?: string) {
  const db = openSqliteDatabase(
    path.join(profileDirectory, PROFILE_DATABASE_FILENAME),
    {
      readonly: true,
      fileMustExist: true
    },
    password
  );
  try {
    return {
      recipes: db.prepare("SELECT * FROM recipes ORDER BY rowid").all(),
      lines: db.prepare("SELECT * FROM recipe_lines ORDER BY rowid").all(),
      ingredients: db.prepare("SELECT * FROM ingredients ORDER BY rowid").all(),
      bottles: db.prepare("SELECT * FROM ingredient_packages ORDER BY rowid").all(),
      liquids: db.prepare("SELECT * FROM liquids ORDER BY rowid").all(),
      packages: db.prepare("SELECT * FROM liquid_packages ORDER BY rowid").all(),
      batches: db.prepare("SELECT * FROM mix_batches ORDER BY rowid").all(),
      productionBatches: db.prepare("SELECT * FROM production_batches ORDER BY id").all(),
      productionCounters: db.prepare("SELECT * FROM production_counters ORDER BY prefix").all(),
      components: db.prepare("SELECT * FROM mix_batch_components ORDER BY rowid").all(),
      ledger: db.prepare("SELECT * FROM inventory_ledger ORDER BY rowid").all(),
      storage: db.prepare("SELECT * FROM storage_containers ORDER BY rowid").all(),
      events: db.prepare("SELECT * FROM stock_events ORDER BY rowid").all()
    };
  } finally {
    db.close();
  }
}

it.for([true, false])(
  "preserves costs, receipts, revisions and counters after enabling encryption (personal curves table: %s)",
  async (curves, { onTestFinished }) => {
    const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vc-backup-conversion-")));
    const profileDirectory = path.join(directory, "profile");
    const service = createProfileService({ profileDirectory });
    onTestFinished(async () => {
      await service.close();
      fs.rmSync(directory, { recursive: true, force: true });
    });
    const password = randomUUID();
    const mix = await prepareRecipe(service);
    const receipt = await service.commitRecipeRemix(mix);
    const inspect = (key?: string) => {
      const db = openSqliteDatabase(
        path.join(profileDirectory, PROFILE_DATABASE_FILENAME),
        { fileMustExist: true },
        key
      );
      try {
        if (!key) db.exec("UPDATE sqlite_sequence SET seq = seq + 100");
        return {
          schema: db.prepare("SELECT type, name, sql FROM sqlite_schema ORDER BY type, name").all(),
          counters: db.prepare("SELECT * FROM sqlite_sequence ORDER BY name").all(),
          revisions: db.prepare("SELECT * FROM entity_revision_counter").all()
        };
      } finally {
        db.close();
      }
    };
    const expected = inspect();
    const before = snapshot(profileDirectory);
    await service.createBackup({ operationId: randomUUID() });
    if (!curves) {
      const [plain] = (await service.getBackups()).entries;
      const db = openSqliteDatabase(path.join(profileDirectory, "backups", plain!.id), {
        fileMustExist: true
      });
      try {
        // Recreate the first published schema, before curves and printed identifiers.
        db.exec(`
          DROP TABLE ingredient_recipe_curves;
          DROP TABLE production_batches;
          DROP TABLE production_counters;
          DELETE FROM meta;
          INSERT INTO meta(version, min_writer_version) VALUES (37, 37);
        `);
        // On restore the original production date and volume must recreate
        // exactly the same liquid batch and counter, even from schema 37.
        expect(before.productionBatches).toHaveLength(1);
      } finally {
        db.close();
      }
    }
    await service.enableEncryption({ password });
    const [backup] = (await service.getBackups()).entries;
    const file = path.join(profileDirectory, "backups", backup!.id);
    const original = fs.readFileSync(file);
    expect(original.includes(Buffer.from("Grüner Apfel"))).toBe(false);
    const fruit = (await service.listIngredients()).find((row) => row.id === "fruit")!;
    await service.saveIngredients([{ ...fruit, cost_per_ml: 2 }]);
    const operationId = randomUUID();
    await service.restoreBackup(9, {
      operationId,
      backupId: backup!.id,
      expectedRevision: backup!.revision,
      confirmed: true
    });
    await service.completeBackupRestore(9, { operationId });
    await service.unlock({ password });
    expect(inspect(password)).toEqual(expected);
    expect(snapshot(profileDirectory, password)).toEqual(before);
    expect(await service.commitRecipeRemix(mix)).toEqual(receipt);
    expect(snapshot(profileDirectory, password)).toEqual(before);
    expect(fs.readFileSync(file).equals(original)).toBe(true);
  }
);

async function prepareRecipe(service: ProfileService) {
  await service.setup({
    language: "de",
    theme: "dark",
    protection: { mode: "plain" },
    networkEnabled: false,
    inventoryAutomationEnabled: true,
    packageManagementEnabled: true,
    recipePackageManagementEnabled: true,
    statisticsEnabled: true,
    totpSetupAfterSetup: false
  });
  await service.changeStorage({
    operationId: randomUUID(),
    revision: (await service.getStorageContext()).revision,
    change: { action: "save", container: { id: "box", name: "Box", code: "BX", color: "#123456" } }
  });
  const common = { ...newIngredient(), manufacturer: "Test", stock_ml: 200 };
  const ingredients = await service.saveIngredients([
    {
      ...common,
      id: "fruit",
      name: "Apple",
      cost_per_ml: 0.5,
      storage_container_id: "box",
      storage_position: "A1"
    },
    { ...common, id: "pg", name: "PG", kind: "PG", cost_per_ml: 0.1 },
    { ...common, id: "vg", name: "VG", kind: "VG", carrier: "VG", pg_pct: 0, vg_pct: 100, cost_per_ml: 0.2 }
  ]);
  const draft = newCalculatorDraft();
  draft.name = "Apple";
  draft.notes = "Grüner Apfel";
  draft.lines = [{ id: "line", aromaId: "fruit", kind: "Flavor", percent: 5 }];
  draft.input = {
    ...draft.input,
    totalMl: 100,
    targetPgPct: 50,
    targetVgPct: 50,
    targetNicMgPerMl: 0,
    selectedPgIngredientId: "pg",
    selectedVgIngredientId: "vg"
  };
  const saved = await service.saveCalculation({
    operationId: randomUUID(),
    ...calculationFromDraft(draft, ingredients, "recipe:test"),
    fromStock: false,
    startSteeping: false
  });
  const id = saved.detail.recipe.id;
  const context = await service.getRecipeRemixContext({ id });
  return {
    operationId: randomUUID(),
    recipeId: id,
    expectedRevision: context.detail.recipe.row_revision!,
    amountMl: 100,
    fromStock: true,
    startSteeping: true,
    outputPackage: outputTarget(
      { ...newOutputDraft(100, randomUUID(), "Bottle"), containerId: "box", position: "A2" },
      context.output,
      100
    )
  };
}

it("preserves a stocked batch and its receipt through restore, ZIP import and restart", async ({
  onTestFinished
}) => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "vc-backup-roundtrip-")));
  const services: ProfileService[] = [];
  onTestFinished(async () => {
    for (const service of services) await service.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const archive = path.join(root, "backup.zip");
  const original = path.join(root, "original");
  const source = createProfileService({ profileDirectory: original, pickBackupZip: async () => archive });
  services.push(source);
  const mix = await prepareRecipe(source);
  const before = snapshot(original);
  const db = openSqliteDatabase(path.join(original, PROFILE_DATABASE_FILENAME), { fileMustExist: true });
  try {
    db.exec(`CREATE TRIGGER fail_bottle AFTER INSERT ON liquid_packages
      BEGIN SELECT RAISE(ABORT, 'Test bottle failure'); END`);
    await expect(source.commitRecipeRemix(mix)).rejects.toThrow("Test bottle failure");
    db.exec("DROP TRIGGER fail_bottle");
  } finally {
    db.close();
  }
  expect(snapshot(original)).toEqual(before);
  const [receipt, retry] = await Promise.all([source.commitRecipeRemix(mix), source.commitRecipeRemix(mix)]);
  expect(retry).toEqual(receipt);
  const initial = snapshot(original);
  expect(initial.batches).toHaveLength(1);
  expect(initial.productionBatches).toMatchObject([{ code: expect.stringMatching(/^L-\d{6}-01$/) }]);
  expect(initial.productionCounters).toMatchObject([{ counter: 1 }]);
  expect(initial.components).toHaveLength(3);
  expect(initial.ledger.length).toBeGreaterThan(0);
  expect(initial.events.length).toBeGreaterThan(0);
  expect(initial.packages).toMatchObject([
    { storage_container_id: "box", storage_position: "A2", remaining_ml: 100 }
  ]);
  expect(initial.bottles).toContainEqual(
    expect.objectContaining({
      ingredient_id: "fruit",
      storage_container_id: "box",
      storage_position: "A1",
      remaining_ml: 195
    })
  );
  const checkRestored = async (service: ProfileService, folder: string) => {
    expect(snapshot(folder)).toEqual(initial);
    expect(await service.getCalculatorDraft()).toBeNull();
    expect((await service.getRecipe({ id: mix.recipeId }))?.recipe.notes).toBe("Grüner Apfel");
    expect(await service.listLiquids()).toMatchObject([{ production_cost: { totalMicros: 17_000_000 } }]);
    expect(await service.commitRecipeRemix(mix)).toEqual(receipt);
    expect(snapshot(folder)).toEqual(initial);
  };

  const unsaved = draftRecord({ ...newCalculatorDraft(), name: "Unfinished apple variation" }, true);
  await source.saveCalculatorDraft(unsaved);
  const [backup] = (await source.createBackup({ operationId: randomUUID() })).entries;
  expect(await source.exportDatabaseBackupZip()).toEqual({ saved: true });
  expect(await source.getCalculatorDraft()).toEqual(unsaved);
  const fruit = (await source.listIngredients()).find((row) => row.id === "fruit")!;
  await source.saveIngredients([{ ...fruit, cost_per_ml: 1 }]);
  const updated = await source.getRecipeRemixContext({ id: mix.recipeId });
  await source.commitRecipeRemix({
    ...mix,
    operationId: randomUUID(),
    expectedRevision: updated.detail.recipe.row_revision!,
    outputPackage: { ...mix.outputPackage!, package_id: randomUUID(), storage_position: "B1" }
  });
  expect(snapshot(original).batches).toHaveLength(2);
  expect((await source.listLiquids()).map((row) => row.production_cost?.totalMicros).sort()).toEqual([
    17_000_000, 19_500_000
  ]);
  const operationId = randomUUID();
  await source.restoreBackup(9, {
    operationId,
    backupId: backup!.id,
    expectedRevision: backup!.revision,
    confirmed: true
  });
  await source.completeBackupRestore(9, { operationId });
  await checkRestored(source, original);

  const entries = await readBackupZip(archive);
  expect(entries.has("README.txt")).toBe(true);
  const bytes = entries.get(PROFILE_DATABASE_FILENAME)!;
  expect(bytes.includes(Buffer.from(unsaved.draft.name))).toBe(false);
  const file = path.join(root, PROFILE_DATABASE_FILENAME);
  fs.writeFileSync(file, bytes, { flag: "wx" });
  const directory = path.join(root, "destination");
  fs.mkdirSync(directory);
  const profileDirectory = path.join(directory, "profile");
  const location = () =>
    prepareProfileLocation({ directory, profileDirectory, source: "argument", portable: false });
  const target = createProfileService({
    profileDirectory,
    location: location(),
    pickDatabaseFile: async () => file
  });
  services.push(target);
  const preview = await target.pickDatabaseImport(7, { language: "de" });
  await target.commitDatabaseImport(7, {
    token: preview!.token,
    operationId: randomUUID(),
    confirmed: true,
    language: "de",
    theme: "dark"
  });
  await target.close();
  const reopened = createProfileService({ profileDirectory, location: location() });
  services.push(reopened);
  expect((await reopened.getStatus()).phase).toBe("ready");
  await checkRestored(reopened, profileDirectory);
  expect(fs.readFileSync(file).equals(bytes)).toBe(true);
});

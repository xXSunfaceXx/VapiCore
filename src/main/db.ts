import { ingredientRecipeDistribution } from "./ingredient-recipe-curve";
import { ingredientCostPerMl as effectiveIngredientCostPerMl } from "../shared/domain/money/ingredient-cost";
import { currencyOrEuro } from "../shared/currency";
import { readAromaMap, buildAromaMap, buildAromaTable, readAromaMapChoices } from "./aroma-map";
import { scanShoppingMissingSource } from "./shopping-missing-scan";
import { nextPackagePosition, type PackageKind } from "./package-order";
import { StorageContainerRepository } from "./storage-container-repository";
import type { StorageEdit } from "../shared/application/storage-contract";
import { ratingsResetSnapshot, resetRatings } from "./ratings-reset";
import { pricesResetSnapshot, resetPrices } from "./price-reset";
import { readRecordedMutation, runRecordedMutation } from "./mutation-receipts";
import { STATISTICS_RESET_KEY, statisticsReset } from "./statistics-reset";
import { baseConsumptionLedger, readStatisticsAnalysis } from "./statistics-analysis";
import { planPackageConsumption, type ConsumablePackage } from "./package-consumption";
import { recipeImportCommandSchema, type RecipeImportCommand } from "../shared/contracts/recipe-import";
import { createRecipeImportContext, materializeRecipeImport, recipeFileSourceKeys } from "./recipe-import";
import { RECIPE_FOLDER_CHUNK_SIZE } from "../shared/application/recipe-folder-contract";
import { ingredientWriteRowSchema } from "../shared/contracts/database-records";
import { planIngredientImport } from "./ingredient-import-plan";
import { canonicalFlavorKey, type FlavorIdentity } from "../shared/flavor-identity";
import { decodePackageStorage } from "./package-storage-projection";
import type Database from "./sqlite-driver";
import {
  assertSqliteReadable,
  backupSqliteDatabase,
  configureSqlCipher,
  connectSqliteDatabase,
  copySqliteFileSnapshot
} from "./sqlite-driver";
import { LiquidInventoryStore, type LiquidProduction } from "./liquid-inventory-store";
import type { LiquidEdit, LiquidPackageInput } from "../shared/liquid-inventory";
import path from "path";
import { existsSync } from "node:fs";
import { createHash, randomUUID } from "crypto";
import { ingredientCompositionsMatch } from "../shared/ingredient-composition";
import type { CategoryCatalog, CategoryCommand } from "../shared/category-catalog";
import { ensurePrivateDirectorySync, hardenSqliteFilesSync } from "./private-files";
import { storedRecipeJsonSchema } from "../shared/contracts/stored-recipe-payload";
import type {
  AtfCatalogRow,
  CurrencyCode,
  InventoryLedgerRow,
  IngredientStockUpdate,
  IngredientKind,
  IngredientBulkUpdateCommand,
  IngredientPackageInput,
  BaseIngredientMixCommit,
  IngredientPackageRow,
  IngredientPackagesSnapshot,
  IngredientRow,
  MixBatchCommit,
  MixBatchComponentRow,
  MixBatchDetail,
  MixBatchRow,
  PremixStockMixCommit,
  PremixStockUnit,
  RecipeLineRow,
  RecipeRow,
  RecipeBulkUpdateCommand,
  ShoppingListRow,
  ShoppingPackageIntakeCommand,
  ShoppingPackageIntakeResult,
  ShoppingRestockCommand,
  ShoppingRestockResult,
  PackageManagementStatus,
  RecipePackageInput,
  RecipePackageManagementStatus,
  RecipePackageOutputTarget,
  RecipePackageRow,
  RecipePackagesSnapshot,
  RecordRecipeOutputCommand,
  RecordRecipeOutputResult,
  StorageContainerRow,
  StatisticsDataset,
  StatisticsQuery,
  StockEventRow
} from "../shared/types";
import { roundTo } from "../shared/utils/math";
import { parsePayloadRecipeLines } from "./recipe-payload-lines";
import { encodeUserError } from "../shared/user-error";
import { DB_VERSION, runDbMigrations } from "./db-migrations";
import { fromMoneyMicros, multiplyMoneyMicros, toMoneyMicros } from "../shared/domain/money/fixed-point";
import {
  inspectOpenVapiDatabase,
  VapiDatabaseCompatibilityError,
  VapiDatabaseMigrationRequiredError
} from "./db-profile";
import {
  combinePremixProfiles,
  createPremixInventoryProfile,
  premixProfileError,
  PremixInventoryStore,
  type PremixInventoryProfile
} from "./premix-inventory-profile";
import { normalizeStockMl, recordStockEvent, type StockLedgerContext } from "./stock-events";
import {
  normalizeStorageAssignment,
  normalizePackageInput,
  normalizeRecipePackageOutputTarget
} from "./package-input";
import { ingredientProjection, recipeProjection, buildUpsertSql } from "./inventory-sql";
import { AtfCatalogRepository } from "./atf-catalog-repository";
import { CategoryCatalogRepository } from "./category-catalog-repository";
import { PackageManagement } from "./package-management";
import { resolveShoppingIngredient } from "./shopping-ingredient";
import { ShoppingListRepository } from "./shopping-list-repository";
import { readStatisticsDataset } from "./statistics-dataset";

export type {
  AtfCatalogRow,
  Carrier,
  IngredientRow,
  RecipeLineRow,
  RecipeRow,
  StockEventRow
} from "../shared/types";

export type IngredientMergeLookupRow = {
  id: string;
  name: string;
  manufacturer: string;
  url: string | null;
};

type RecipeLineSnapshot = {
  ingredientId: string;
  name: string;
  manufacturer: string;
  percent: number;
};

export { ShoppingRestockConflictError, type ShoppingRestockConflictCode } from "./shopping-list-repository";

export { DB_VERSION };

const parseRecipeLineSnapshots = (payloadJson: string | null | undefined): RecipeLineSnapshot[] => {
  return parsePayloadRecipeLines(payloadJson)
    .filter((line) => line.ingredientId.length > 0)
    .map((line) => ({
      ingredientId: line.ingredientId,
      name: line.name,
      manufacturer: line.manufacturer,
      percent: line.percent
    }));
};

const buildRecipeLineSnapshotJson = (
  snapshots: RecipeLineSnapshot[],
  line: Pick<RecipeLineRow, "ingredient_id" | "percent">,
  index: number
) => {
  const indexed = snapshots[index];
  const matched =
    indexed && indexed.ingredientId === line.ingredient_id
      ? indexed
      : (snapshots.find((entry) => entry.ingredientId === line.ingredient_id) ?? null);
  if (!matched) return null;
  return JSON.stringify({
    ingredientId: matched.ingredientId,
    name: matched.name,
    manufacturer: matched.manufacturer,
    percent: matched.percent
  });
};

const INSERT_MIX_BATCH = `INSERT INTO mix_batches (
  id, recipe_id, recipe_name_snapshot, recipe_kind_snapshot,
  calculation_basis_ml, produced_ml, added_to_stock_ml,
  total_cost_micros, currency, cost_complete, legacy_data,
  mixed_at, recipe_snapshot_json
) VALUES (
  @id, @recipe_id, @recipe_name_snapshot, @recipe_kind_snapshot,
  @calculation_basis_ml, @produced_ml, @added_to_stock_ml,
  @total_cost_micros, @currency, @cost_complete, @legacy_data,
  @mixed_at, @recipe_snapshot_json
)`;

const INSERT_MIX_COMPONENT = `INSERT INTO mix_batch_components (
  batch_id, line_no, item_id, role, item_name_snapshot,
  manufacturer_snapshot, item_kind_snapshot, amount_ml,
  tracked_ml, untracked_ml, unit_cost_micros, total_cost_micros,
  currency, cost_status, component_snapshot_json
) VALUES (
  @batch_id, @line_no, @item_id, @role, @item_name_snapshot,
  @manufacturer_snapshot, @item_kind_snapshot, @amount_ml,
  @tracked_ml, @untracked_ml, @unit_cost_micros, @total_cost_micros,
  @currency, @cost_status, @component_snapshot_json
)`;

export class VapiDB {
  private db: Database.Database;
  private readonly packages: PackageManagement;
  private readonly atfCatalog: AtfCatalogRepository;
  private readonly shopping: ShoppingListRepository;
  private readonly categories: CategoryCatalogRepository;

  private get premixProfiles(): PremixInventoryStore {
    return new PremixInventoryStore(this.db);
  }

  private get liquidInventory(): LiquidInventoryStore {
    return new LiquidInventoryStore(this.db, () => this.packages.recipePackageManagementEnabled());
  }

  listLiquids() {
    return this.liquidInventory.list();
  }
  getLiquidSnapshot(id: string) {
    return this.liquidInventory.snapshot(id);
  }
  editLiquid(command: LiquidEdit) {
    return this.db
      .transaction(() => {
        const previous = this.liquidInventory.get(command.id);
        const saved = this.liquidInventory.edit(command);
        recordStockEvent(this.db, {
          itemType: "liquid",
          itemId: saved.id,
          source: "liquids:edit",
          beforeMl: previous?.stock_ml ?? 0,
          afterMl: saved.stock_ml,
          ledger: { eventType: "correction", itemNameSnapshot: saved.name, itemKindSnapshot: "liquid" }
        });
        return saved;
      })
      .immediate();
  }
  deleteLiquids(entries: { id: string; expectedRevision: number }[]) {
    return this.db
      .transaction(() => {
        for (const entry of entries) {
          const previous = this.liquidInventory.get(entry.id);
          this.liquidInventory.delete(entry.id, entry.expectedRevision);
          recordStockEvent(this.db, {
            itemType: "liquid",
            itemId: entry.id,
            source: "liquids:delete",
            beforeMl: previous?.stock_ml ?? 0,
            afterMl: 0,
            ledger: { eventType: "correction", itemNameSnapshot: previous?.name, itemKindSnapshot: "liquid" }
          });
        }
        return entries.length;
      })
      .immediate();
  }
  replaceLiquidPackages(id: string, revision: number, packages: LiquidPackageInput[]) {
    return this.db
      .transaction(() => {
        const previous = this.liquidInventory.get(id);
        const saved = this.liquidInventory.replacePackages(id, revision, packages);
        recordStockEvent(this.db, {
          itemType: "liquid",
          itemId: id,
          source: "liquids:packages",
          beforeMl: previous?.stock_ml ?? 0,
          afterMl: saved.liquid.stock_ml,
          ledger: { eventType: "correction", itemNameSnapshot: saved.liquid.name, itemKindSnapshot: "liquid" }
        });
        return saved;
      })
      .immediate();
  }

  private produceLiquid(
    recipe: RecipeRow,
    batch: MixBatchCommit["batch"],
    output?: RecipePackageOutputTarget | null
  ) {
    const snapshot = JSON.parse(batch.recipe_snapshot_json) as {
      actual?: { nicMgMl: number; pgPct: number; vgPct: number };
      startSteeping?: boolean;
      profile?: PremixInventoryProfile;
    };
    const components = this.db
      .prepare(
        "SELECT item_name_snapshot AS name, manufacturer_snapshot AS manufacturer, amount_ml AS amountMl, item_kind_snapshot AS kind FROM mix_batch_components WHERE batch_id = ? ORDER BY line_no"
      )
      .all(batch.id);
    const formula = snapshot.profile
      ? snapshot.profile.components.map((component) => ({
          name: component.name || component.ingredientId,
          manufacturer: component.manufacturer,
          percent: roundTo((component.share * snapshot.profile!.percent) / 100, 6)
        }))
      : parseRecipeLineSnapshots(recipe.payload_json).map((line) => ({
          name: line.name,
          manufacturer: line.manufacturer,
          percent: line.percent
        }));
    const production: LiquidProduction = {
      id: `liquid:${batch.id}`,
      source_recipe_id: recipe.id,
      source_kind: Number(recipe.is_premix) === 1 ? "premix" : "recipe",
      name: batch.recipe_name_snapshot,
      produced_ml: batch.produced_ml,
      mixed_at: batch.mixed_at,
      steep_started_at: snapshot.startSteeping ? batch.mixed_at : null,
      steep_days: Math.max(0, recipe.steep_days ?? 0),
      nic_mg_ml: snapshot.actual?.nicMgMl ?? null,
      pg_pct: snapshot.actual ? roundTo(Math.min(100, Math.max(0, snapshot.actual.pgPct)), 4) : null,
      vg_pct: snapshot.actual ? roundTo(Math.min(100, Math.max(0, snapshot.actual.vgPct)), 4) : null,
      snapshot_json: JSON.stringify({ ...snapshot, components, formula })
    };
    return this.liquidInventory.produce(production, output);
  }

  private currentPremixProfile(recipeId: string): PremixInventoryProfile | null {
    const detail = this.getRecipeWithLines(recipeId);
    return detail ? createPremixInventoryProfile(detail, this.listIngredients()) : null;
  }

  getPremixInventoryProfile(recipeId: string, amountMl?: number): PremixInventoryProfile | null {
    if (!this.packages.recipePackageManagementEnabled()) return this.premixProfiles.read(recipeId);
    const rows = this.consumptionPackages("recipe_packages", "recipe_id", recipeId).filter(
      (row) => row.remaining_ml > 0
    );
    if (!rows.length) return null;
    if (amountMl === undefined) return this.premixProfiles.read(recipeId, rows[0]!.id);
    let remaining = Math.max(0, amountMl);
    let profile: PremixInventoryProfile | null = null;
    let consumed = 0;
    for (const row of rows) {
      const amount = Math.min(remaining, row.remaining_ml);
      if (amount <= 0) break;
      const next = this.premixProfiles.read(recipeId, row.id);
      if (!next) throw premixProfileError();
      profile = combinePremixProfiles(profile, consumed, next, amount);
      consumed = roundTo(consumed + amount, 6);
      remaining = roundTo(remaining - amount, 6);
    }
    return profile;
  }

  private queryInChunks<TRow>(
    items: readonly string[],
    sql: (placeholders: string) => string,
    chunkSize = 500
  ): TRow[] {
    const rows: TRow[] = [];
    for (let index = 0; index < items.length; index += chunkSize) {
      const chunk = items.slice(index, index + chunkSize);
      const placeholders = chunk.map(() => "?").join(", ");
      rows.push(...(this.db.prepare(sql(placeholders)).all(...chunk) as TRow[]));
    }
    return rows;
  }

  private consumptionPackages(
    table: "ingredient_packages" | "recipe_packages",
    ownerColumn: "ingredient_id" | "recipe_id",
    owner: string
  ): ConsumablePackage[] {
    return this.db
      .prepare(
        `SELECT id, remaining_ml FROM ${table}
         WHERE ${ownerColumn} = ? ${table === "recipe_packages" ? "AND inventory_kind = 'primary'" : ""}
         ORDER BY sort_order, julianday(created_at), id`
      )
      .all(owner) as ConsumablePackage[];
  }

  private consumePackages(
    table: "ingredient_packages" | "recipe_packages",
    ownerColumn: "ingredient_id" | "recipe_id",
    owner: string,
    amount: number
  ): boolean {
    const rows = this.consumptionPackages(table, ownerColumn, owner);
    const plan = planPackageConsumption(rows, amount);
    if (!plan) return false;
    const update = this.db.prepare(
      `UPDATE ${table} SET remaining_ml = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND ${ownerColumn} = ?`
    );
    const previous = new Map(rows.map((row) => [row.id, row]));
    for (const row of plan) {
      const before = previous.get(row.id)!;
      if (row.consumed_ml > 0) {
        if (update.run(row.remaining_ml, row.id, owner).changes !== 1)
          throw new Error("Package changed during consumption.");
        if (table === "recipe_packages" && row.remaining_ml === 0 && row.consumed_ml > 0)
          this.premixProfiles.changeQuantity(owner, row.id, before.remaining_ml, 0, null);
      }
    }
    return true;
  }

  private applyIngredientConsumption(
    ingredientId: string,
    expectedStockMl: number,
    stockMl: number
  ): boolean {
    if (!this.packages.packageManagementEnabled()) {
      const info = this.db
        .prepare(
          `UPDATE ingredients
           SET stock_ml = ?
           WHERE id = ?
             AND stock_ml IS NOT NULL
             AND ROUND(stock_ml, 6) = ?`
        )
        .run(stockMl, ingredientId, expectedStockMl);
      return info.changes === 1;
    }

    const ingredient = this.db
      .prepare("SELECT stock_ml, package_inventory_revision FROM ingredients WHERE id = ?")
      .get(ingredientId) as { stock_ml: number | null; package_inventory_revision: number } | undefined;
    const currentStockMl = normalizeStockMl(ingredient?.stock_ml);
    const consumptionMl = roundTo(expectedStockMl - stockMl, 6);
    if (
      !ingredient ||
      currentStockMl === null ||
      roundTo(currentStockMl, 6) !== expectedStockMl ||
      consumptionMl <= 0
    ) {
      return false;
    }
    if (!this.consumePackages("ingredient_packages", "ingredient_id", ingredientId, consumptionMl))
      return false;
    const ingredientUpdate = this.db
      .prepare(
        `UPDATE ingredients
         SET stock_ml = ?, package_inventory_revision = package_inventory_revision + 1
         WHERE id = ?
           AND package_inventory_revision = ?
           AND stock_ml IS NOT NULL
           AND ROUND(stock_ml, 6) = ?`
      )
      .run(stockMl, ingredientId, ingredient.package_inventory_revision, expectedStockMl);
    return ingredientUpdate.changes === 1;
  }

  constructor(
    dbPath: string,
    encryptionPassword?: string | null,
    options: { fileMustExist?: boolean; requireCurrentSchema?: boolean } = {}
  ) {
    const create = !options.fileMustExist && !existsSync(dbPath);
    if (create) ensurePrivateDirectorySync(path.dirname(dbPath));
    this.db = connectSqliteDatabase(dbPath, { fileMustExist: !create });
    try {
      configureSqlCipher(this.db);
      if (encryptionPassword) {
        try {
          this.db.key(Buffer.from(encryptionPassword, "utf8"));
          assertSqliteReadable(this.db);
        } catch {
          throw new VapiDatabaseCompatibilityError(
            "invalid-password-or-corrupt",
            "The password is incorrect or the encrypted database is damaged."
          );
        }
      }
      const inspection = inspectOpenVapiDatabase(this.db, DB_VERSION, {
        allowEmpty: create,
        access: "write"
      });
      if (options.requireCurrentSchema && inspection.schemaVersion !== DB_VERSION)
        throw new VapiDatabaseMigrationRequiredError();
      this.db.pragma("foreign_keys = ON");
      this.db.pragma("journal_mode = WAL");
      hardenSqliteFilesSync(dbPath);
      this.db.pragma("busy_timeout = 5000");
      runDbMigrations(this.db, inspection);
      this.packages = new PackageManagement(this.db, this, this.liquidInventory, this.premixProfiles, (id) =>
        this.currentPremixProfile(id)
      );
      this.atfCatalog = new AtfCatalogRepository(this.db);
      this.shopping = new ShoppingListRepository(
        this.db,
        this,
        () => this.packages.packageManagementEnabled(),
        (row, preservePrice) => resolveShoppingIngredient(this, row, preservePrice)
      );
      this.categories = new CategoryCatalogRepository(this.db, this);
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  enableAtRestEncryption(password: string) {
    this.db.pragma("wal_checkpoint(TRUNCATE)");
    this.db.pragma("journal_mode = DELETE");
    configureSqlCipher(this.db);
    this.db.rekey(Buffer.from(password, "utf8"));
    assertSqliteReadable(this.db);
    this.db.pragma("journal_mode = WAL");
  }

  changeAtRestEncryptionPassword(password: string) {
    this.enableAtRestEncryption(password);
  }

  disableAtRestEncryption() {
    this.db.pragma("wal_checkpoint(TRUNCATE)");
    this.db.pragma("journal_mode = DELETE");
    configureSqlCipher(this.db);
    this.db.rekey(Buffer.alloc(0));
    assertSqliteReadable(this.db);
    this.db.pragma("journal_mode = WAL");
  }

  copyFileSnapshot(targetPath: string) {
    copySqliteFileSnapshot(this.db, targetPath);
  }

  listRecipeMixSources() {
    return this.db
      .prepare(
        "SELECT id, name, manufacturer, kind, stock_ml, nic_strength_mg_ml, pg_pct, vg_pct FROM ingredients WHERE kind IN ('PG','VG','Other','Nicotine') ORDER BY id"
      )
      .all() as import("./premix-stock-mix-service").MixSourceRow[];
  }

  listIngredients(): IngredientRow[] {
    return this.db
      .prepare(`SELECT ${ingredientProjection()} FROM ingredients ORDER BY name COLLATE NOCASE`)
      .all()
      .map((row) => decodePackageStorage(row as IngredientRow));
  }

  getPackageManagementStatus(): PackageManagementStatus {
    return this.packages.getPackageManagementStatus();
  }

  setPackageManagementEnabled(enabledRaw: boolean): PackageManagementStatus {
    return this.packages.setPackageManagementEnabled(enabledRaw);
  }

  listIngredientPackages(ingredientIdRaw: string): IngredientPackageRow[] {
    return this.packages.listIngredientPackages(ingredientIdRaw);
  }

  getIngredientPackagesSnapshot(ingredientIdRaw: string): IngredientPackagesSnapshot | null {
    return this.packages.getIngredientPackagesSnapshot(ingredientIdRaw);
  }

  reorderPackages(kind: PackageKind, owner: string, expectedRevision: number, ids: readonly string[]) {
    return this.packages.reorderPackages(kind, owner, expectedRevision, ids);
  }

  replaceIngredientPackages(
    ingredientIdRaw: string,
    expectedRevisionRaw: number,
    inputs: IngredientPackageInput[]
  ): IngredientPackagesSnapshot {
    return this.packages.replaceIngredientPackages(ingredientIdRaw, expectedRevisionRaw, inputs);
  }

  commitBaseIngredientMix(commit: BaseIngredientMixCommit): IngredientPackagesSnapshot {
    const packageMode = commit.packageManagementEnabled;
    const outputIngredientId = String(commit?.outputIngredient?.id ?? "").trim();
    const expectedOutputRevision = Math.max(0, Math.trunc(Number(commit?.expectedOutputRevision) || 0));
    const outputPackage = normalizePackageInput(commit?.outputPackage);
    const currency: CurrencyCode = currencyOrEuro(commit?.currency);
    const stockUpdates = Array.isArray(commit?.ingredientStockUpdates) ? commit.ingredientStockUpdates : [];
    const sourceIds = new Set<string>();
    for (const update of stockUpdates) {
      const ingredientId = String(update?.ingredientId ?? "").trim();
      const expectedStockMl = roundTo(Number(update?.expectedStockMl), 6);
      const stockMl = roundTo(Number(update?.stockMl), 6);
      if (
        !ingredientId ||
        ingredientId === outputIngredientId ||
        sourceIds.has(ingredientId) ||
        !Number.isFinite(expectedStockMl) ||
        !Number.isFinite(stockMl) ||
        expectedStockMl < 0 ||
        stockMl < 0 ||
        stockMl > expectedStockMl
      ) {
        throw new Error("Ingredient package mix contains an invalid stock update.");
      }
      sourceIds.add(ingredientId);
    }
    if (!outputIngredientId || outputPackage.remaining_ml <= 0) {
      throw new Error("Ingredient package mix output is invalid.");
    }

    const operationId = `base-mix:${commit.operationId}`;
    const receiptKey = `mix-receipt:${operationId}`;
    const fingerprint = createHash("sha256").update(JSON.stringify(commit)).digest("hex");
    const tx = this.db.transaction(() => {
      const existingReceipt = this.getAppState(receiptKey);
      if (existingReceipt) {
        const receipt = JSON.parse(existingReceipt) as {
          fingerprint: string;
          result: IngredientPackagesSnapshot;
        };
        if (receipt.fingerprint !== fingerprint)
          throw new Error("This mix operation was already committed with different inputs.");
        return receipt.result;
      }
      if (this.packages.packageManagementEnabled() !== packageMode) {
        throw new Error("Package management changed. Please refresh and retry.");
      }
      const outputBefore = this.getIngredient(outputIngredientId);
      if (outputBefore && !ingredientCompositionsMatch(outputBefore, commit.outputIngredient)) {
        throw new Error(
          "Existing output ingredient has a different composition. Choose a different ingredient name."
        );
      }

      if (
        Boolean(outputBefore) !== Boolean(commit.expectedOutput) ||
        (outputBefore &&
          commit.expectedOutput &&
          (commit.expectedOutput.id !== outputIngredientId ||
            outputBefore.stock_ml !== commit.expectedOutput.stock_ml ||
            !ingredientCompositionsMatch(outputBefore, commit.expectedOutput)))
      ) {
        throw new Error("Output ingredient changed. Please refresh and retry.");
      }
      const expectedById = new Map(commit.expectedSources.map((source) => [source.id, source]));
      if (expectedById.size !== sourceIds.size || commit.expectedSources.length !== sourceIds.size) {
        throw new Error("Base mix source expectations are incomplete.");
      }
      for (const id of sourceIds) {
        const expected = expectedById.get(id);
        const current = this.getIngredient(id);
        if (
          !expected ||
          !current ||
          roundTo(current.stock_ml ?? 0, 6) !== roundTo(expected.stock_ml ?? 0, 6) ||
          !ingredientCompositionsMatch(current, expected) ||
          (current.package_inventory_revision ?? 0) !== (expected.package_inventory_revision ?? 0)
        ) {
          throw new Error("Source ingredient changed. Please refresh and retry.");
        }
      }

      const currentOutputRevision = Math.max(
        0,
        Math.trunc(Number(outputBefore?.package_inventory_revision) || 0)
      );
      if (
        (outputBefore && currentOutputRevision !== expectedOutputRevision) ||
        (!outputBefore && expectedOutputRevision !== 0)
      ) {
        throw new Error("Ingredient packages changed. Please refresh and retry.");
      }

      this.upsertIngredients(
        [{ ...commit.outputIngredient, ...outputBefore, stock_ml: outputBefore ? outputBefore.stock_ml : 0 }],
        "base-calculator:metadata",
        currency
      );

      let totalCostMicros = 0;
      let costComplete = stockUpdates.length > 0;
      for (const update of stockUpdates) {
        const ingredientId = String(update.ingredientId).trim();
        const expectedStockMl = roundTo(Number(update.expectedStockMl), 6);
        const stockMl = roundTo(Number(update.stockMl), 6);
        const consumedMl = roundTo(expectedStockMl - stockMl, 6);
        const unitCostMicros = toMoneyMicros(effectiveIngredientCostPerMl(this.getIngredient(ingredientId)));
        const sourceCostMicros =
          unitCostMicros === null ? null : multiplyMoneyMicros(unitCostMicros, consumedMl);
        if (unitCostMicros === null || sourceCostMicros === null) costComplete = false;
        else totalCostMicros += sourceCostMicros;
        if (!this.applyIngredientConsumption(ingredientId, expectedStockMl, stockMl)) {
          throw new Error("Ingredient package mix stock changed. Please refresh and retry.");
        }
        recordStockEvent(this.db, {
          itemType: "ingredient",
          itemId: ingredientId,
          source: "base-calculator:mix",
          beforeMl: expectedStockMl,
          afterMl: stockMl,
          ledger: {
            eventType: "mix-consumption",
            operationId,
            currency,
            unitCostMicros,
            totalCostMicros: sourceCostMicros,
            costStatus: sourceCostMicros === null ? "unknown" : "known"
          }
        });
      }

      if (packageMode)
        this.db
          .prepare(
            `INSERT INTO ingredient_packages (
             id, ingredient_id, label, capacity_ml, remaining_ml,
             storage_container_id, storage_position, sort_order
           ) VALUES (@id, @ingredient_id, @label, @capacity_ml, @remaining_ml,
                     @storage_container_id, @storage_position, @sort_order)`
          )
          .run({
            ...outputPackage,
            ingredient_id: outputIngredientId,
            sort_order: nextPackagePosition(this.db, "ingredient", outputIngredientId)
          });
      const outputStockBeforeMl = normalizeStockMl(outputBefore?.stock_ml) ?? 0;
      const outputStockAfterMl = roundTo(outputStockBeforeMl + outputPackage.remaining_ml, 6);
      const outputUpdate = this.db
        .prepare(
          `UPDATE ingredients
           SET stock_ml = ?, package_inventory_revision = package_inventory_revision + 1
           WHERE id = ? AND package_inventory_revision = ?`
        )
        .run(outputStockAfterMl, outputIngredientId, expectedOutputRevision);
      if (outputUpdate.changes !== 1) {
        throw new Error("Ingredient packages changed. Please refresh and retry.");
      }
      const outputUnitCostMicros =
        costComplete && outputPackage.remaining_ml > 0
          ? Math.round(totalCostMicros / outputPackage.remaining_ml)
          : null;
      recordStockEvent(this.db, {
        itemType: "ingredient",
        itemId: outputIngredientId,
        source: "base-calculator:mix",
        beforeMl: outputStockBeforeMl,
        afterMl: outputStockAfterMl,
        ledger: {
          eventType: "production",
          operationId,
          currency,
          unitCostMicros: outputUnitCostMicros,
          totalCostMicros: costComplete ? totalCostMicros : null,
          costStatus: costComplete ? "known" : "unknown"
        }
      });
      if (costComplete) {
        this.db
          .prepare(
            "UPDATE ingredients SET cost_per_ml = ?, purchase_cost = ?, purchase_volume_ml = ? WHERE id = ?"
          )
          .run(
            fromMoneyMicros(outputUnitCostMicros),
            fromMoneyMicros(totalCostMicros),
            outputPackage.remaining_ml,
            outputIngredientId
          );
      }
      const result = this.getIngredientPackagesSnapshot(outputIngredientId);
      if (!result) throw new Error("Base mix output could not be loaded.");
      this.setAppState(receiptKey, JSON.stringify({ fingerprint, result }));
      return result;
    });
    return tx.immediate();
  }

  getRecipePackageManagementStatus(): RecipePackageManagementStatus {
    return this.packages.getRecipePackageManagementStatus();
  }

  setRecipePackageManagementEnabled(enabledRaw: boolean): RecipePackageManagementStatus {
    return this.packages.setRecipePackageManagementEnabled(enabledRaw);
  }

  listRecipePackages(recipeIdRaw: string): RecipePackageRow[] {
    return this.packages.listRecipePackages(recipeIdRaw);
  }

  getRecipePackagesSnapshot(recipeIdRaw: string): RecipePackagesSnapshot | null {
    return this.packages.getRecipePackagesSnapshot(recipeIdRaw);
  }

  replaceRecipePackages(
    recipeIdRaw: string,
    expectedRevisionRaw: number,
    inputs: RecipePackageInput[]
  ): RecipePackagesSnapshot {
    return this.packages.replaceRecipePackages(recipeIdRaw, expectedRevisionRaw, inputs);
  }

  private createAutomaticRecipePackageOutput(
    inventoryKind: "primary" | "finished",
    amountMl: number
  ): RecipePackageOutputTarget {
    return {
      mode: "new",
      inventory_kind: inventoryKind,
      package_id: `recipe-pkg:${randomUUID()}`,
      amount_ml: roundTo(amountMl, 6),
      expected_remaining_ml: null,
      label: "",
      capacity_ml: roundTo(amountMl, 6),
      storage_container_id: null,
      storage_position: null
    };
  }

  private applyRecipePrimaryConsumption(
    recipeId: string,
    expectedUpdatedAt: string,
    expectedStockMl: number,
    stockMl: number
  ): boolean {
    if (!this.packages.recipePackageManagementEnabled()) {
      const update = this.db
        .prepare(
          `UPDATE recipes
           SET premix_stock_ml = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?
             AND is_premix = 1
             AND premix_track_inventory = 1
             AND premix_stock_unit = 'physical-ml'
             AND ((? = '' AND (updated_at IS NULL OR updated_at = '')) OR updated_at = ?)
             AND ROUND(premix_stock_ml, 6) = ?`
        )
        .run(stockMl, recipeId, expectedUpdatedAt, expectedUpdatedAt, expectedStockMl);
      return update.changes === 1;
    }

    const consumptionMl = roundTo(expectedStockMl - stockMl, 6);
    if (consumptionMl <= 0) return false;
    const current = this.db
      .prepare(
        `SELECT updated_at, premix_stock_ml, package_inventory_revision
         FROM recipes
         WHERE id = ? AND is_premix = 1 AND premix_track_inventory = 1
           AND premix_stock_unit = 'physical-ml'`
      )
      .get(recipeId) as
      | { updated_at: string | null; premix_stock_ml: number | null; package_inventory_revision: number }
      | undefined;
    const currentUpdatedAt = String(current?.updated_at ?? "").trim();
    const currentStockMl = roundTo(Number(current?.premix_stock_ml), 6);
    if (
      !current ||
      currentUpdatedAt !== expectedUpdatedAt ||
      !Number.isFinite(currentStockMl) ||
      currentStockMl !== expectedStockMl
    ) {
      return false;
    }
    if (!this.consumePackages("recipe_packages", "recipe_id", recipeId, consumptionMl)) return false;
    const recipeUpdate = this.db
      .prepare(
        `UPDATE recipes
         SET premix_stock_ml = ?,
             package_inventory_revision = package_inventory_revision + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND package_inventory_revision = ?`
      )
      .run(stockMl, recipeId, current.package_inventory_revision);
    return recipeUpdate.changes === 1;
  }

  private applyRecipePackageOutput(
    recipeIdRaw: string,
    outputRaw: RecipePackageOutputTarget | null | undefined,
    inventoryKind: "primary" | "finished",
    expectedAmountMlRaw: number,
    productionProfile?: PremixInventoryProfile | null
  ): string | null {
    if (!this.packages.recipePackageManagementEnabled()) {
      if (outputRaw) throw new Error("Recipe package management is disabled.");
      return null;
    }
    const recipeId = String(recipeIdRaw ?? "").trim();
    const expectedAmountMl = roundTo(Number(expectedAmountMlRaw), 6);
    const output = normalizeRecipePackageOutputTarget(
      outputRaw ?? this.createAutomaticRecipePackageOutput(inventoryKind, expectedAmountMl)
    );
    if (
      !recipeId ||
      output.inventory_kind !== inventoryKind ||
      Math.abs(output.amount_ml - expectedAmountMl) > 0.0005
    ) {
      throw new Error("Recipe package output does not match the produced amount.");
    }
    const recipe = this.db.prepare("SELECT is_premix FROM recipes WHERE id = ?").get(recipeId) as
      | { is_premix: number }
      | undefined;
    if (!recipe || (inventoryKind === "finished" && Number(recipe.is_premix) !== 1)) {
      throw new Error("Recipe package output is not valid for this recipe.");
    }
    if (inventoryKind === "primary" && Number(recipe.is_premix) === 1) {
      this.premixProfiles.changeQuantity(
        recipeId,
        output.package_id,
        0,
        expectedAmountMl,
        productionProfile ?? this.currentPremixProfile(recipeId)
      );
    }
    this.db
      .prepare(
        `INSERT INTO recipe_packages (
           id, recipe_id, inventory_kind, label, capacity_ml, remaining_ml,
           storage_container_id, storage_position, sort_order
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        output.package_id,
        recipeId,
        inventoryKind,
        output.label,
        output.capacity_ml,
        output.amount_ml,
        output.storage_container_id,
        output.storage_position,
        nextPackagePosition(this.db, "premix", recipeId)
      );
    const totalRow = this.db
      .prepare(
        `SELECT ROUND(COALESCE(SUM(remaining_ml), 0), 6) AS total_ml
         FROM recipe_packages WHERE recipe_id = ? AND inventory_kind = ?`
      )
      .get(recipeId, inventoryKind) as { total_ml: number };
    const totalMl = Math.max(0, roundTo(Number(totalRow.total_ml) || 0, 6));
    const updateSql =
      inventoryKind === "primary"
        ? `UPDATE recipes
           SET premix_stock_ml = ?, premix_track_inventory = 1,
               premix_stock_unit = 'physical-ml',
               package_inventory_revision = package_inventory_revision + 1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        : `UPDATE recipes
           SET finished_stock_ml = ?, package_inventory_revision = package_inventory_revision + 1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`;
    if (this.db.prepare(updateSql).run(totalMl, recipeId).changes !== 1) {
      throw new Error("Recipe package output could not be synchronized.");
    }
    return output.package_id;
  }

  recordRecipeOutput(command: RecordRecipeOutputCommand): RecordRecipeOutputResult {
    return this.runIdempotentMutation("recipe-output", command.operationId, command, () => {
      const detail = this.getRecipeWithLines(command.recipeId);
      if (
        !detail ||
        detail.recipe.updated_at !== command.expectedUpdatedAt ||
        detail.recipe.row_revision !== command.expectedRevision
      ) {
        throw new Error("Recipe output changed. Please refresh and retry.");
      }
      if (!Number.isFinite(command.amountMl) || command.amountMl <= 0)
        throw new Error("Recipe output is invalid.");
      if (Number(detail.recipe.is_premix) === 1) {
        throw new Error(encodeUserError({ code: "MIX_PREMIX_CALCULATOR_REQUIRED" }));
      }
      const mixedAt = new Date().toISOString();
      const batchId = "output:" + command.operationId;
      const snapshot = JSON.stringify({
        recipe: detail.recipe,
        lines: detail.lines,
        startSteeping: command.startSteeping
      });
      const batch: MixBatchCommit["batch"] = {
        id: batchId,
        recipe_id: detail.recipe.id,
        recipe_name_snapshot: detail.recipe.name,
        recipe_kind_snapshot: "recipe",
        calculation_basis_ml: command.amountMl,
        produced_ml: command.amountMl,
        added_to_stock_ml: command.amountMl,
        total_cost_micros: 0,
        currency: "EUR",
        cost_complete: 0,
        legacy_data: 0,
        mixed_at: mixedAt,
        recipe_snapshot_json: snapshot
      };
      this.db
        .prepare(
          `INSERT INTO mix_batches (id, recipe_id, recipe_name_snapshot, recipe_kind_snapshot, calculation_basis_ml,
        produced_ml, added_to_stock_ml, total_cost_micros, currency, cost_complete, legacy_data, mixed_at, recipe_snapshot_json)
        VALUES (@id, @recipe_id, @recipe_name_snapshot, @recipe_kind_snapshot, @calculation_basis_ml, @produced_ml,
        @added_to_stock_ml, @total_cost_micros, @currency, @cost_complete, @legacy_data, @mixed_at, @recipe_snapshot_json)`
        )
        .run(batch);
      const liquid = this.produceLiquid(detail.recipe, batch, command.outputPackage);
      recordStockEvent(this.db, {
        itemType: "liquid",
        itemId: liquid.id,
        source: "recipe:output",
        beforeMl: 0,
        afterMl: liquid.stock_ml,
        ledger: {
          eventType: "production",
          operationId: batchId,
          batchId,
          currency: "EUR",
          costStatus: "unknown",
          itemNameSnapshot: liquid.name,
          itemKindSnapshot: batch.recipe_kind_snapshot,
          createdAt: mixedAt
        }
      });
      return {
        recipeId: detail.recipe.id,
        stockMl: liquid.stock_ml,
        mixedAt: liquid.steep_started_at,
        packageId: this.liquidInventory.packages(liquid.id)[0]?.id ?? null
      };
    });
  }

  getCategoryCatalog(): CategoryCatalog {
    return this.categories.getCategoryCatalog();
  }

  changeCategoryCatalog(input: CategoryCommand): CategoryCatalog {
    return this.categories.changeCategoryCatalog(input);
  }

  private get storageContainers() {
    return new StorageContainerRepository(this.db);
  }

  listStorageContainers(order: "code" | "insertion" = "code"): StorageContainerRow[] {
    return this.storageContainers.listStorageContainers(order);
  }

  upsertStorageContainer(input: StorageEdit): StorageContainerRow {
    return this.storageContainers.upsertStorageContainer(input);
  }

  deleteStorageContainer(id: string): number {
    return this.storageContainers.deleteStorageContainer(id);
  }

  listIngredientMergeLookupRows(): (IngredientMergeLookupRow &
    Pick<IngredientRow, "is_stashed" | "row_revision" | "kind">)[] {
    return this.db
      .prepare(
        "SELECT id, name, manufacturer, url, is_stashed, row_revision, kind FROM ingredients ORDER BY name COLLATE NOCASE, id"
      )
      .all() as (IngredientMergeLookupRow & Pick<IngredientRow, "is_stashed" | "row_revision" | "kind">)[];
  }

  listIngredientsByIds(idsRaw: string[]): IngredientRow[] {
    const ids = Array.from(
      new Set(idsRaw.map((id) => String(id ?? "").trim()).filter((id) => id.length > 0))
    );
    if (ids.length === 0) return [];
    const rowsById = new Map<string, IngredientRow>();
    const rows = this.queryInChunks<IngredientRow>(ids, (placeholders) => {
      return `SELECT ${ingredientProjection()} FROM ingredients WHERE id IN (${placeholders})`;
    });
    for (const row of rows) {
      const rowId = String(row.id ?? "").trim();
      if (!rowId) continue;
      rowsById.set(rowId, decodePackageStorage(row));
    }
    const orderedRows: IngredientRow[] = [];
    for (const id of ids) {
      const row = rowsById.get(id);
      if (row) orderedRows.push(row);
    }
    return orderedRows;
  }

  getIngredient(id: string): IngredientRow | null {
    const row = this.db.prepare(`SELECT ${ingredientProjection()} FROM ingredients WHERE id = ?`).get(id) as
      | IngredientRow
      | undefined;
    return row ? decodePackageStorage(row) : null;
  }

  ingredientRecipeCurveEnabled(id: string) {
    return Boolean(this.db.prepare("SELECT 1 FROM ingredient_recipe_curves WHERE ingredient_id=?").get(id));
  }

  setIngredientRecipeCurve(id: string, enabled: boolean) {
    if (enabled)
      this.db.prepare("INSERT OR IGNORE INTO ingredient_recipe_curves(ingredient_id) VALUES (?)").run(id);
    else this.db.prepare("DELETE FROM ingredient_recipe_curves WHERE ingredient_id=?").run(id);
  }

  ingredientRecipeDistribution(ingredient: IngredientRow) {
    return ingredientRecipeDistribution(this.db, ingredient);
  }

  updateIngredientAtfStats(id: string, atfStatsJson: string | null, updatedAtIso: string | null): number {
    const info = this.db
      .prepare("UPDATE ingredients SET atf_stats_json = ?, atf_stats_updated_at = ? WHERE id = ?")
      .run(atfStatsJson, updatedAtIso, id);
    return info.changes;
  }

  saveAtfStatistics(
    catalog: AtfCatalogRow[],
    ingredients: Array<{ id: string; json: string; updatedAt: string }>
  ) {
    this.db.transaction(() => {
      this.upsertAtfCatalog(catalog);
      for (const row of ingredients) {
        if (this.updateIngredientAtfStats(row.id, row.json, row.updatedAt) !== 1)
          throw new Error("ATF statistics target changed.");
      }
    })();
  }

  runIdempotentMutation<Result>(
    kind: string,
    operationId: string | undefined,
    command: unknown,
    perform: () => Result
  ): Result {
    return runRecordedMutation(
      this.db,
      {
        get: (key) => this.getAppState(key),
        set: (key, value) => this.setAppState(key, value)
      },
      kind,
      operationId,
      command,
      perform
    );
  }

  readIdempotentMutation<Result>(kind: string, operationId: string, command: unknown) {
    return readRecordedMutation<Result>((key) => this.getAppState(key), kind, operationId, command);
  }

  saveIngredientEdits(items: IngredientRow[]): IngredientRow[] {
    items = ingredientWriteRowSchema.array().parse(items);
    return this.db
      .transaction(() => {
        const seen = new Set<string>();
        for (const item of items) {
          if (seen.has(item.id)) throw new Error("Ingredient edit contains duplicate identities.");
          seen.add(item.id);
          const current = this.getIngredient(item.id);
          if (current ? current.row_revision !== item.row_revision : item.row_revision !== undefined) {
            throw new Error("Ingredient changed. Please refresh and retry.");
          }
        }
        this.upsertIngredients(items);
        if (this.packages.packageManagementEnabled()) {
          for (const item of items) {
            if (item.row_revision === undefined) this.initializeIngredientPackages(item);
          }
        }
        return items.map((item) => this.getIngredient(item.id)!);
      })
      .immediate();
  }

  private initializeIngredientPackages(row: IngredientRow) {
    const stock = row.stock_ml ?? 0;
    if (stock > 0) {
      this.replaceIngredientPackages(row.id, 0, [
        {
          id: `pkg:${randomUUID()}`,
          label: "1",
          capacity_ml: stock,
          remaining_ml: stock,
          storage_container_id: row.storage_container_id ?? null,
          storage_position: row.storage_position ?? null
        }
      ]);
    } else if (row.storage_container_id) {
      this.bulkUpdateIngredients({
        ids: [row.id],
        patch: {
          storageAssignments: [
            {
              id: row.id,
              storageContainerId: row.storage_container_id,
              storagePosition: row.storage_position ?? null
            }
          ],
          keepPackagePositions: true
        }
      });
    }
  }

  previewIngredientImport(items: IngredientRow[], excludeStock = false, fillMissingTemplateFields = false) {
    const rows = items.map((item, index) => {
      const parsed = ingredientWriteRowSchema.safeParse(item);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new Error(
          `Ingredient import record ${index + 1}, ${issue?.path.join(".")}: ${issue?.message} ${encodeUserError({ code: "IMPORT_FIELD_INVALID", params: { row: index + 1, field: issue?.path.join(".") ?? "record" } })}`
        );
      }
      return parsed.data;
    });
    const ids = new Set(rows.map((row) => row.id));
    const identities = new Set(
      rows.map((row) => canonicalFlavorKey(row.manufacturer, row.name)).filter(Boolean)
    );
    const existingIds = this.listIngredientMergeLookupRows()
      .filter((row) => ids.has(row.id) || identities.has(canonicalFlavorKey(row.manufacturer, row.name)))
      .map((row) => row.id);
    return planIngredientImport(
      this.listIngredientsByIds(existingIds),
      rows,
      excludeStock,
      fillMissingTemplateFields
    );
  }

  importIngredientRows(items: IngredientRow[], excludeStock = false, fillMissingTemplateFields = false) {
    return this.db
      .transaction(() => {
        const filtered = this.previewIngredientImport(items, excludeStock, fillMissingTemplateFields);
        if (this.packages.packageManagementEnabled() && filtered.stockCount > 0 && !excludeStock) {
          throw new Error(
            "Confirm importing without stock before retrying. " +
              encodeUserError({ code: "IMPORT_PACKAGE_STOCK_CONFIRMATION" })
          );
        }
        this.upsertIngredients(filtered.rows, "ingredients:import");
        return {
          imported: filtered.rows.length,
          skippedExisting: filtered.skippedExisting,
          skippedDuplicateInBatch: filtered.skippedDuplicateInBatch,
          excludedStockCount: excludeStock ? filtered.stockCount : 0,
          excludedStockMl: excludeStock ? filtered.stockMl : 0
        };
      })
      .immediate();
  }

  upsertIngredients(
    items: IngredientRow[],
    stockEventSource = "ingredients:upsert",
    stockEventCurrency: CurrencyCode = "EUR"
  ) {
    if (!Array.isArray(items) || items.length === 0) return;
    const columns = [
      "id",
      "name",
      "manufacturer",
      "kind",
      "carrier",
      "pg_pct",
      "vg_pct",
      "nic_strength_mg_ml",
      "density_g_ml",
      "user_single_pct",
      "user_recommended_pct",
      "user_max_pct",
      "steep_days",
      "steep_days_max",
      "vendor",
      "purchase_date",
      "purchase_cost",
      "purchase_volume_ml",
      "cost_per_ml",
      "stock_ml",
      "low_stock_threshold_ml",
      "storage_container_id",
      "storage_position",
      "url",
      "shop_url",
      "notes",
      "rating",
      "is_active",
      "is_stashed",
      "category",
      "categories_csv",
      "tags_csv",
      "atf_stats_json",
      "atf_stats_updated_at"
    ] as const;
    const stmt = this.db.prepare(
      buildUpsertSql({
        table: "ingredients",
        columns,
        conflictKey: "id"
      })
    );
    const syncShoppingMetadata = this.db.prepare(`
      UPDATE shopping_list
      SET shop_url = @shop_url,
          storage_container_id = @storage_container_id,
          storage_position = @storage_position,
          updated_at = CURRENT_TIMESTAMP
      WHERE linked_ingredient_id = @id
        AND (
          shop_url IS NOT @shop_url
          OR storage_container_id IS NOT @storage_container_id
          OR storage_position IS NOT @storage_position
        )
    `);
    const ingredientBeforeLookup = new Map<
      string,
      {
        stockMl: number | null;
        storageContainerId: string | null;
        storagePosition: string | null;
        tagsCsv: string | null;
      }
    >();
    const packageModeEnabled = this.packages.packageManagementEnabled();
    const uniqueIds = Array.from(
      new Set(items.map((row) => String(row?.id ?? "").trim()).filter((id) => id.length > 0))
    );
    if (uniqueIds.length > 0) {
      const ingredientRows = this.queryInChunks<{
        id: string;
        stock_ml: number | null;
        storage_container_id: string | null;
        storage_position: string | null;
        tags_csv: string | null;
      }>(
        uniqueIds,
        (placeholders) =>
          `SELECT id, stock_ml, storage_container_id, storage_position, tags_csv FROM ingredients WHERE id IN (${placeholders})`
      );
      for (const row of ingredientRows) {
        const id = String(row.id ?? "").trim();
        if (!id) continue;
        ingredientBeforeLookup.set(id, {
          stockMl: normalizeStockMl(row.stock_ml),
          storageContainerId: row.storage_container_id ?? null,
          storagePosition: row.storage_position ?? null,
          tagsCsv: row.tags_csv
        });
      }
    }
    const tx = this.db.transaction((rows: IngredientRow[]) => {
      for (const row of rows) {
        const id = String(row?.id ?? "").trim();
        const before = ingredientBeforeLookup.get(id);
        const beforeMl = before?.stockMl ?? null;
        const requestedStorageAssignment = normalizeStorageAssignment(
          row.storage_container_id,
          row.storage_position
        );
        const storageAssignment = packageModeEnabled
          ? normalizeStorageAssignment(before?.storageContainerId ?? null, before?.storagePosition ?? null)
          : requestedStorageAssignment;
        const packageManagedStockMl = before ? (before.stockMl ?? 0) : 0;
        const normalizedRow = {
          ...row,
          tags_csv: row.tags_csv === undefined ? (before?.tagsCsv ?? null) : row.tags_csv,
          stock_ml: packageModeEnabled ? packageManagedStockMl : (normalizeStockMl(row.stock_ml) ?? 0),
          ...storageAssignment
        };
        stmt.run(normalizedRow);
        if (id) {
          syncShoppingMetadata.run(normalizedRow);
        }
        const afterMl = normalizeStockMl(normalizedRow.stock_ml);
        if (id) {
          recordStockEvent(this.db, {
            itemType: "ingredient",
            itemId: id,
            source: stockEventSource,
            beforeMl,
            afterMl,
            ledger: { currency: stockEventCurrency }
          });
          ingredientBeforeLookup.set(id, {
            stockMl: afterMl,
            storageContainerId: normalizedRow.storage_container_id ?? null,
            storagePosition: normalizedRow.storage_position ?? null,
            tagsCsv: normalizedRow.tags_csv
          });
        }
      }
    });
    tx(items);
  }

  bulkUpdateIngredients(command: IngredientBulkUpdateCommand): number {
    const ids = Array.from(
      new Set(command.ids.map((id) => String(id ?? "").trim()).filter((id) => id.length > 0))
    );
    if (ids.length === 0) return 0;
    const patch = command.patch ?? {};
    const hasStockDelta = patch.stockDeltaMl !== undefined;
    const hasPrice =
      patch.purchaseCost !== undefined ||
      patch.purchaseVolumeMl !== undefined ||
      patch.costPerMl !== undefined;
    const hasStorage = patch.storageAssignments !== undefined;
    const hasRating = patch.rating !== undefined;
    const hasCategories = patch.categoriesCsv !== undefined;
    const hasTags = patch.tagsCsv !== undefined;
    if (!hasStockDelta && !hasPrice && !hasStorage && !hasRating && !hasCategories && !hasTags) return 0;
    const packageMode = this.packages.packageManagementEnabled();
    if (
      (packageMode && hasStockDelta) ||
      (hasStorage && packageMode !== Boolean(patch.keepPackagePositions))
    ) {
      throw new Error("Stock and storage are managed by ingredient packages.");
    }

    const storageAssignments = new Map<string, ReturnType<typeof normalizeStorageAssignment>>();
    if (hasStorage) {
      const assignments = patch.storageAssignments ?? [];
      for (const assignment of assignments) {
        const id = String(assignment.id ?? "").trim();
        if (!id || storageAssignments.has(id)) {
          throw new Error("Every selected ingredient requires exactly one storage assignment.");
        }
        storageAssignments.set(
          id,
          normalizeStorageAssignment(assignment.storageContainerId, assignment.storagePosition)
        );
      }
      if (storageAssignments.size !== ids.length || ids.some((id) => !storageAssignments.has(id))) {
        throw new Error("Every selected ingredient requires exactly one storage assignment.");
      }
    }

    const rows = this.queryInChunks<{ id: string; stock_ml: number | null }>(
      ids,
      (placeholders) => `SELECT id, stock_ml FROM ingredients WHERE id IN (${placeholders})`
    );
    if (rows.length === 0) return 0;

    const setClauses: string[] = [];
    if (hasStockDelta) setClauses.push("stock_ml = @stock_ml");
    if (hasPrice) {
      setClauses.push(
        "purchase_cost = @purchase_cost",
        "purchase_volume_ml = @purchase_volume_ml",
        "cost_per_ml = @cost_per_ml"
      );
    }
    if (hasStorage) {
      setClauses.push("storage_container_id = @storage_container_id", "storage_position = @storage_position");
    }
    if (hasRating) setClauses.push("rating = @rating");
    if (hasCategories) setClauses.push("category = @category", "categories_csv = @categories_csv");
    if (hasTags) setClauses.push("tags_csv = @tags_csv");

    const categoriesCsv = hasCategories ? String(patch.categoriesCsv ?? "").trim() || null : null;
    const firstCategory = categoriesCsv
      ? (categoriesCsv
          .split(",")
          .map((value) => value.trim())
          .find(Boolean) ?? null)
      : null;
    const stockDeltaMl = hasStockDelta ? roundTo(Number(patch.stockDeltaMl), 6) : 0;
    const relocatePackages =
      hasStorage && packageMode
        ? this.db.prepare(`UPDATE ingredient_packages
          SET storage_container_id = @container, storage_position = CASE WHEN @container IS NULL THEN NULL ELSE storage_position END,
              updated_at = CURRENT_TIMESTAMP
          WHERE ingredient_id = @id AND storage_container_id IS NOT @container`)
        : null;
    if (relocatePackages) setClauses.push("package_inventory_revision = package_inventory_revision + 1");
    const update = this.db.prepare(`UPDATE ingredients SET ${setClauses.join(", ")} WHERE id = @id`);
    const syncShoppingStorage = hasStorage
      ? this.db.prepare(
          `UPDATE shopping_list
           SET storage_container_id = @storage_container_id,
               storage_position = @storage_position,
               ingredient_snapshot_json = CASE WHEN json_valid(ingredient_snapshot_json)
                 THEN json_set(ingredient_snapshot_json, '$.storage_container_id', @storage_container_id,
                   '$.storage_position', @storage_position)
                 ELSE ingredient_snapshot_json END,
               updated_at = CURRENT_TIMESTAMP
           WHERE linked_ingredient_id = @id`
        )
      : null;
    const tx = this.db.transaction(() => {
      if (hasCategories) this.categories.validateBulkCategories(categoriesCsv);
      let changed = 0;
      for (const row of rows) {
        const storage = hasStorage ? storageAssignments.get(row.id) : null;
        const beforeMl = normalizeStockMl(row.stock_ml);
        const afterMl = hasStockDelta ? roundTo(Math.max(0, (beforeMl ?? 0) + stockDeltaMl), 6) : beforeMl;
        const info = update.run({
          id: row.id,
          stock_ml: afterMl,
          purchase_cost: hasPrice ? roundTo(Number(patch.purchaseCost), 2) : null,
          purchase_volume_ml: hasPrice ? roundTo(Number(patch.purchaseVolumeMl), 3) : null,
          cost_per_ml: hasPrice ? roundTo(Number(patch.costPerMl), 6) : null,
          storage_container_id: storage?.storage_container_id ?? null,
          storage_position: storage?.storage_position ?? null,
          rating: hasRating ? roundTo(Number(patch.rating), 1) : null,
          category: firstCategory,
          categories_csv: categoriesCsv,
          tags_csv: hasTags ? String(patch.tagsCsv ?? "").trim() || null : null
        });
        changed += info.changes;
        if (relocatePackages)
          relocatePackages.run({ id: row.id, container: storage?.storage_container_id ?? null });
        if (hasStorage && syncShoppingStorage) {
          syncShoppingStorage.run({
            id: row.id,
            storage_container_id: storage?.storage_container_id ?? null,
            storage_position: storage?.storage_position ?? null
          });
        }
        if (hasStockDelta) {
          recordStockEvent(this.db, {
            itemType: "ingredient",
            itemId: row.id,
            source: "ingredients:bulk-stock",
            beforeMl,
            afterMl
          });
        }
      }
      return changed;
    });
    return tx.immediate();
  }

  deleteIngredients(idsRaw: string[]): number {
    const ids = Array.from(
      new Set(idsRaw.map((id) => String(id ?? "").trim()).filter((id) => id.length > 0))
    );
    if (ids.length === 0) return 0;
    const remove = this.db.prepare("DELETE FROM ingredients WHERE id = ?");
    const tx = this.db.transaction(() => {
      let changed = 0;
      for (const id of ids) changed += remove.run(id).changes;
      return changed;
    });
    return tx.immediate();
  }

  deleteIngredient(id: string): number {
    const info = this.db.prepare("DELETE FROM ingredients WHERE id = ?").run(id);
    return info.changes;
  }

  deleteIngredientsByKinds(kinds: IngredientKind[]): number {
    const uniqueKinds = Array.from(new Set(kinds));
    if (uniqueKinds.length === 0) return 0;
    const placeholders = uniqueKinds.map(() => "?").join(", ");
    const info = this.db
      .prepare(`DELETE FROM ingredients WHERE kind IN (${placeholders})`)
      .run(...uniqueKinds);
    return info.changes;
  }

  ratingsResetSnapshot() {
    return ratingsResetSnapshot(this.db);
  }

  pricesResetSnapshot() {
    return pricesResetSnapshot(this.db);
  }

  resetPrices(): number {
    return resetPrices(this.db);
  }

  resetRatings(): number {
    return resetRatings(this.db);
  }

  resolveAtfCatalogIdentities(identities: readonly FlavorIdentity[]): Array<AtfCatalogRow | null> {
    return this.createAtfCatalogResolver()(identities);
  }

  createAtfCatalogResolver() {
    return this.atfCatalog.createAtfCatalogResolver();
  }

  getAtfCatalogReference(
    ingredient: { id: string; url?: string | null },
    includeUsage = true
  ): AtfCatalogRow | null {
    return this.atfCatalog.getAtfCatalogReference(ingredient, includeUsage);
  }

  searchAtfCatalog(query: string, limit = 20, offset = 0, includeUsage = true): AtfCatalogRow[] {
    return this.atfCatalog.searchAtfCatalog(query, limit, offset, includeUsage);
  }

  listPopularAtfCatalog(limit = 20, includeUsage = true): AtfCatalogRow[] {
    return this.atfCatalog.listPopularAtfCatalog(limit, includeUsage);
  }

  upsertAtfCatalog(
    rows: AtfCatalogRow[],
    options: { preserveStatistics?: boolean; preserveStatisticsFor?: ReadonlySet<number> } = {}
  ) {
    return this.atfCatalog.upsertAtfCatalog(rows, options);
  }

  setAtfCatalogCheckpoint(checkpoint: { finishedAt: string; maxFlavorId: number; totalCount: number }) {
    this.db.transaction(() => {
      this.setAtfSyncMeta("completed_max_id", String(checkpoint.maxFlavorId));
      this.setAtfSyncMeta("completed_count", String(checkpoint.totalCount));
      this.setAtfSyncMeta("online_completed_at", checkpoint.finishedAt);
    })();
  }

  setAtfSyncMeta(key: string, value: string) {
    return this.atfCatalog.setAtfSyncMeta(key, value);
  }

  getAtfSyncMeta(key: string): string | null {
    return this.atfCatalog.getAtfSyncMeta(key);
  }

  getAtfCatalogCount(): number {
    return this.atfCatalog.getAtfCatalogCount();
  }

  listAtfCatalogVendors(): Array<{ vendor_name: string | null; vendor_abbr: string | null }> {
    return this.atfCatalog.listAtfCatalogVendors();
  }

  getOverviewStats(): {
    ingredientsCount: number;
    recipesCount: number;
    premixesCount: number;
    atfCatalogCount: number;
    atfCatalogUpdatedAt: string | null;
  } {
    const countsRow = this.db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM ingredients) AS ingredients_count,
           (SELECT COUNT(*) FROM recipes WHERE is_premix = 0) AS recipes_count,
           (SELECT COUNT(*) FROM recipes WHERE is_premix = 1) AS premixes_count`
      )
      .get() as
      | {
          ingredients_count: number | null;
          recipes_count: number | null;
          premixes_count: number | null;
        }
      | undefined;
    const ingredientsCount = Math.max(0, Math.trunc(Number(countsRow?.ingredients_count ?? 0) || 0));
    const recipesCount = Math.max(0, Math.trunc(Number(countsRow?.recipes_count ?? 0) || 0));
    const premixesCount = Math.max(0, Math.trunc(Number(countsRow?.premixes_count ?? 0) || 0));
    const atfCatalogCount = this.getAtfCatalogCount();
    const atfCatalogUpdatedAt = this.getAtfSyncMeta("online_completed_at");
    return {
      ingredientsCount,
      recipesCount,
      premixesCount,
      atfCatalogCount,
      atfCatalogUpdatedAt
    };
  }

  getAppState(key: string): string | null {
    const row = this.db.prepare("SELECT value_json FROM app_state WHERE key = ?").get(key) as
      | { value_json: string }
      | undefined;
    return row?.value_json ?? null;
  }

  setAppState(key: string, valueJson: string) {
    this.db
      .prepare(
        `INSERT INTO app_state(key, value_json, updated_at)
         VALUES(?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = CURRENT_TIMESTAMP`
      )
      .run(key, valueJson);
  }

  updatePrivateAppState<Result>(
    key: string,
    update: (current: string | null) => { value: string | null; result: Result }
  ): Result {
    return this.db
      .transaction(() => {
        const before = this.getAppState(key);
        const next = update(before);
        if (next.value !== before) {
          if (next.value === null) this.db.prepare("DELETE FROM app_state WHERE key = ?").run(key);
          else this.setAppState(key, next.value);
        }
        return next.result;
      })
      .immediate();
  }

  listStockEvents(limitRaw = 50000): StockEventRow[] {
    const limit = Math.max(1, Math.min(50000, Math.trunc(Number(limitRaw) || 5000)));
    return this.db
      .prepare(
        `SELECT *
         FROM stock_events
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(limit) as StockEventRow[];
  }

  listInventoryLedger(limitRaw = 50000): InventoryLedgerRow[] {
    const limit = Math.max(1, Math.min(50000, Math.trunc(Number(limitRaw) || 5000)));
    return this.db
      .prepare("SELECT * FROM inventory_ledger ORDER BY id DESC LIMIT ?")
      .all(limit) as InventoryLedgerRow[];
  }

  listMixBatches(limitRaw = 5000): MixBatchDetail[] {
    const limit = Math.max(1, Math.min(5000, Math.trunc(Number(limitRaw) || 1000)));
    const batches = this.db
      .prepare("SELECT * FROM mix_batches ORDER BY datetime(mixed_at) DESC, id DESC LIMIT ?")
      .all(limit) as MixBatchRow[];
    if (batches.length === 0) return [];
    const batchIds = batches.map((batch) => batch.id);
    const components = this.queryInChunks<MixBatchComponentRow>(
      batchIds,
      (placeholders) =>
        `SELECT * FROM mix_batch_components WHERE batch_id IN (${placeholders}) ORDER BY batch_id, line_no`,
      400
    );
    const componentsByBatch = new Map<string, MixBatchComponentRow[]>();
    for (const component of components) {
      const rows = componentsByBatch.get(component.batch_id) ?? [];
      rows.push(component);
      componentsByBatch.set(component.batch_id, rows);
    }
    return batches.map((batch) => ({
      batch,
      components: componentsByBatch.get(batch.id) ?? []
    }));
  }

  statisticsResetSnapshot() {
    const excluded = statisticsReset(this.getAppState(STATISTICS_RESET_KEY));
    const batches = new Set(excluded.batches);
    const ledger = new Set(excluded.ledger);
    return {
      batches: (this.db.prepare("SELECT id FROM mix_batches ORDER BY id").all() as { id: string }[])
        .map((row) => row.id)
        .filter((id) => !batches.has(id)),
      ledger: (
        this.db
          .prepare(
            `SELECT id FROM inventory_ledger
        WHERE (source = 'premix:mix' AND event_type = 'consumption'
          AND batch_id IS NULL AND delta_ml < 0)
          OR (${baseConsumptionLedger}) OR (event_type = 'purchase' AND delta_ml > 0) ORDER BY id`
          )
          .all() as { id: number }[]
      )
        .map((row) => row.id)
        .filter((id) => !ledger.has(id))
    };
  }

  resetStatistics() {
    const current = statisticsReset(this.getAppState(STATISTICS_RESET_KEY));
    const rows = this.statisticsResetSnapshot();
    this.setAppState(
      STATISTICS_RESET_KEY,
      JSON.stringify({
        batches: [...current.batches, ...rows.batches],
        ledger: [...current.ledger, ...rows.ledger]
      })
    );
    return rows.batches.length + rows.ledger.length;
  }

  queryAromaMap(selection: Parameters<typeof readAromaMap>[1]) {
    return readAromaMap(this.db, selection);
  }

  buildAromaMap(selection: Parameters<typeof buildAromaMap>[1], ready: Parameters<typeof buildAromaMap>[2]) {
    return buildAromaMap(this.db, selection, ready);
  }

  buildAromaTable(
    selection: Parameters<typeof buildAromaTable>[1],
    ready: Parameters<typeof buildAromaTable>[2]
  ) {
    return buildAromaTable(this.db, selection, ready);
  }

  aromaMapChoices() {
    return readAromaMapChoices(this.db);
  }

  readRevision() {
    const current = this.db
      .prepare("SELECT total_changes() AS changes, data_version FROM pragma_data_version")
      .get() as { changes: number; data_version: number };
    return `${current.changes}:${current.data_version}`;
  }

  scanShoppingMissingSource() {
    return scanShoppingMissingSource(this.db);
  }

  featureRevisions(): Record<string, Array<[string, ...number[]]>> {
    const rows = (table: "ingredients" | "recipes" | "liquids", packages: boolean, where = "") =>
      (
        this.db
          .prepare(
            `SELECT id, row_revision${packages ? ", package_inventory_revision" : ""} FROM ${table} ${where}`
          )
          .all() as Array<{ id: string; row_revision: number; package_inventory_revision?: number }>
      ).map((row): [string, ...number[]] => [
        row.id,
        row.row_revision ?? 0,
        ...(packages ? [row.package_inventory_revision ?? 0] : [])
      ]);
    return {
      ingredients: rows("ingredients", true),
      premixes: rows("recipes", true, "WHERE is_premix = 1"),
      liquids: rows("liquids", false)
    };
  }

  queryStatisticsAnalysis(query: StatisticsQuery, options: Parameters<typeof readStatisticsAnalysis>[3]) {
    return readStatisticsAnalysis(
      this.db,
      query,
      JSON.stringify(statisticsReset(this.getAppState(STATISTICS_RESET_KEY))),
      options
    );
  }

  queryStatistics(query: StatisticsQuery): StatisticsDataset {
    return readStatisticsDataset(this.db, this, query);
  }

  listShoppingList(): ShoppingListRow[] {
    return this.shopping.listShoppingList();
  }

  getShoppingListItem(id: string): ShoppingListRow | null {
    return this.shopping.getShoppingListItem(id);
  }

  getLinkedShoppingLocation(ingredient: Pick<IngredientRow, "id" | "name" | "manufacturer">) {
    return this.shopping.getLinkedShoppingLocation(ingredient);
  }

  findShoppingListItem(identity: Pick<ShoppingListRow, "name" | "manufacturer">): ShoppingListRow | null {
    return this.shopping.findShoppingListItem(identity);
  }

  findShoppingIngredient(identity: Pick<ShoppingListRow, "name" | "manufacturer">): IngredientRow | null {
    return this.shopping.findShoppingIngredient(identity);
  }

  requireShoppingRevision(id: string, expectedRevision: number): ShoppingListRow {
    return this.shopping.requireShoppingRevision(id, expectedRevision);
  }

  upsertShoppingListItems(rows: ShoppingListRow[], syncLinkedIngredientShopUrl = false) {
    return this.shopping.upsertShoppingListItems(rows, syncLinkedIngredientShopUrl);
  }

  deleteShoppingListItem(id: string): number {
    return this.shopping.deleteShoppingListItem(id);
  }

  restockShoppingListItem(command: ShoppingRestockCommand): ShoppingRestockResult {
    return this.shopping.restockShoppingListItem(command);
  }

  completeShoppingPackageIntake(command: ShoppingPackageIntakeCommand): ShoppingPackageIntakeResult {
    return this.shopping.completeShoppingPackageIntake(command);
  }

  clearShoppingList(): number {
    return this.shopping.clearShoppingList();
  }

  listRecipes(): RecipeRow[] {
    return this.db
      .prepare(
        `SELECT ${recipeProjection()}
         FROM recipes
         ORDER BY datetime(COALESCE(updated_at, '1970-01-01T00:00:00Z')) DESC, name COLLATE NOCASE`
      )
      .all()
      .map((row) => decodePackageStorage(row as RecipeRow));
  }

  listRecipeImportHeaders() {
    return this.db.prepare("SELECT id, name, is_premix, row_revision FROM recipes ORDER BY id").all() as Pick<
      RecipeRow,
      "id" | "name" | "is_premix" | "row_revision"
    >[];
  }

  listRecipeImportSourceIds(keys: readonly string[]) {
    const rows = this.queryInChunks<{ key: string; value_json: string }>(
      keys,
      (places) => `SELECT key, value_json FROM app_state WHERE key IN (${places})`
    );
    const sources = new Map<string, string>();
    for (const row of rows) {
      const id: unknown = JSON.parse(row.value_json);
      if (typeof id === "string") sources.set(row.key, id);
    }
    return sources;
  }

  listRecipeImportCandidates(ids: readonly string[]) {
    const recipes = this.queryInChunks<Pick<RecipeRow, "id" | "payload_json">>(
      ids,
      (places) => `SELECT id, payload_json FROM recipes WHERE is_premix = 0 AND id IN (${places})`
    );
    const lines = this.queryInChunks<RecipeLineRow>(
      ids,
      (places) => `SELECT * FROM recipe_lines WHERE recipe_id IN (${places}) ORDER BY recipe_id, line_no`
    );
    const byRecipe = new Map<string, RecipeLineRow[]>();
    for (const line of lines) {
      const group = byRecipe.get(line.recipe_id);
      if (group) group.push(line);
      else byRecipe.set(line.recipe_id, [line]);
    }
    return recipes.map((recipe) => ({
      recipe,
      lines: byRecipe.get(recipe.id) ?? this.payloadRecipeLines(recipe)
    }));
  }

  getRecipeWithLines(id: string): { recipe: RecipeRow; lines: RecipeLineRow[] } | null {
    const rawRecipe = this.db.prepare(`SELECT ${recipeProjection()} FROM recipes WHERE id = ?`).get(id) as
      | RecipeRow
      | undefined;
    if (!rawRecipe) return null;
    const recipe = decodePackageStorage(rawRecipe);
    const lines = this.db
      .prepare("SELECT * FROM recipe_lines WHERE recipe_id = ? ORDER BY line_no ASC")
      .all(id) as RecipeLineRow[];
    return { recipe, lines: lines.length ? lines : this.payloadRecipeLines(recipe) };
  }

  private payloadRecipeLines(recipe: Pick<RecipeRow, "id" | "payload_json">) {
    return parsePayloadRecipeLines(recipe.payload_json).map<RecipeLineRow>((line, index) => ({
      recipe_id: recipe.id,
      line_no: index + 1,
      ingredient_id: line.ingredientId,
      percent: line.percent,
      ingredient_snapshot_json: JSON.stringify({
        ingredientId: line.ingredientId,
        name: line.name,
        manufacturer: line.manufacturer,
        percent: line.percent
      })
    }));
  }

  saveRecipeEdit(recipe: RecipeRow, lines: RecipeLineRow[]): RecipeRow {
    return this.db
      .transaction(() => {
        const current = this.getRecipeWithLines(recipe.id)?.recipe;
        if (current ? current.row_revision !== recipe.row_revision : recipe.row_revision !== undefined) {
          throw new Error("Recipe changed. Please refresh and retry.");
        }
        this.saveRecipe(recipe, lines);
        return this.getRecipeWithLines(recipe.id)!.recipe;
      })
      .immediate();
  }

  private recipeImportNameExists(recipe: RecipeRow): boolean {
    const nameKey = recipe.name.trim().normalize("NFC").toLocaleLowerCase("en-US");
    const existing = this.db
      .prepare("SELECT name FROM recipes WHERE is_premix = ?")
      .all(Number(recipe.is_premix) === 1 ? 1 : 0) as { name: string }[];
    return existing.some(
      (entry) => entry.name.trim().normalize("NFC").toLocaleLowerCase("en-US") === nameKey
    );
  }

  importRecipeWithIngredients(command: RecipeImportCommand): RecipeRow | null {
    const parsed = recipeImportCommandSchema.parse(command);
    return this.db
      .transaction(() => {
        if (this.recipeImportNameExists({ ...parsed.recipe, is_premix: 0 })) return null;
        const prepared = materializeRecipeImport(this, parsed);
        return this.importRecipe(prepared.recipe, prepared.lines);
      })
      .immediate();
  }

  importRecipe(recipe: RecipeRow, lines: RecipeLineRow[]): RecipeRow | null {
    return this.db
      .transaction(() => {
        if (this.recipeImportNameExists(recipe)) return null;
        return this.insertImportedRecipe(recipe, lines);
      })
      .immediate();
  }

  importRecipeFolderChunk(entries: Array<{ fingerprint: string; command: RecipeImportCommand }>) {
    if (entries.length > RECIPE_FOLDER_CHUNK_SIZE) throw new Error("INVALID_INPUT");
    const parsed = entries.map((entry) => {
      if (!/^[a-f0-9]{64}$/.test(entry.fingerprint)) throw new Error("INVALID_INPUT");
      return { fingerprint: entry.fingerprint, command: recipeImportCommandSchema.parse(entry.command) };
    });
    return this.db
      .transaction(() => {
        const context = createRecipeImportContext(this);
        const key = (name: string) => name.trim().normalize("NFC").toLocaleLowerCase("en-US");
        const names = new Set(
          (this.db.prepare("SELECT name FROM recipes WHERE is_premix = 0").all() as { name: string }[]).map(
            (row) => key(row.name)
          )
        );
        const exists = this.db.prepare("SELECT 1 FROM recipes WHERE id = ? AND is_premix = 0");
        const result = { imported: 0, skipped: 0, renamed: 0 };
        for (const { fingerprint, command } of parsed) {
          const { folderKey, legacyFolderKey } = recipeFileSourceKeys(fingerprint);
          const alreadyImported = (key: string) => {
            const stored = this.getAppState(key);
            return stored !== null && exists.get(JSON.parse(stored));
          };
          if (alreadyImported(folderKey) || alreadyImported(legacyFolderKey)) {
            result.skipped++;
            continue;
          }
          const originalName = command.recipe.name.trim();
          let name = originalName;
          if (names.has(key(name))) {
            let suffix = 2;
            do {
              const tail = ` (${suffix++})`;
              name = originalName.slice(0, 512 - tail.length) + tail;
            } while (names.has(key(name)));
            result.renamed++;
          }
          const prepared = materializeRecipeImport(
            this,
            { ...command, recipe: { ...command.recipe, name } },
            context
          );
          const savedId = this.insertImportedRecipeId(prepared.recipe, prepared.lines);
          this.setAppState(folderKey, JSON.stringify(savedId));
          names.add(key(name));
          result.imported++;
        }
        return result;
      })
      .immediate();
  }

  private insertImportedRecipe(recipe: RecipeRow, lines: RecipeLineRow[]): RecipeRow {
    return this.getRecipeWithLines(this.insertImportedRecipeId(recipe, lines))!.recipe;
  }

  private insertImportedRecipeId(recipe: RecipeRow, lines: RecipeLineRow[]): string {
    const id = `recipe:${randomUUID()}`;
    let payloadJson = recipe.payload_json;
    if (payloadJson !== null) {
      const payload = JSON.parse(storedRecipeJsonSchema.parse(payloadJson)) as {
        recipe?: Record<string, unknown>;
      };
      payloadJson = JSON.stringify({
        ...payload,
        recipe: { ...payload.recipe, id, name: recipe.name, steeping: undefined }
      });
    }
    this.saveRecipe(
      {
        ...recipe,
        id,
        payload_json: payloadJson,
        row_revision: undefined,
        premix_stock_ml: 0,
        premix_track_inventory: 0,
        finished_stock_ml: null,
        storage_container_id: null,
        storage_position: null,
        steep_alarm_enabled: 0,
        steep_mixed_at: null
      },
      lines.map((line) => ({ ...line, recipe_id: id }))
    );
    return id;
  }

  private recipeWriter:
    | {
        insertRecipe: Database.Statement;
        delLines: Database.Statement;
        insertLine: Database.Statement;
        existing: Database.Statement;
      }
    | undefined;

  private prepareRecipeWriter() {
    if (this.recipeWriter) return this.recipeWriter;
    const columns = [
      "id",
      "name",
      "target_ml",
      "target_nic_mg_ml",
      "target_pg_pct",
      "target_vg_pct",
      "nic_base_strength",
      "nic_pg_pct",
      "nic_vg_pct",
      "nic_base_carrier",
      "nic_base_density",
      "precedence",
      "is_premix",
      "allow_nic_premix",
      "rating",
      "steep_days",
      "steep_alarm_enabled",
      "steep_mixed_at",
      "tags_csv",
      "categories_csv",
      "notes",
      "premix_stock_ml",
      "premix_track_inventory",
      "premix_stock_unit",
      "finished_stock_ml",
      "storage_container_id",
      "storage_position",
      "payload_json",
      "updated_at"
    ] as const;
    const insertRecipe = this.db.prepare(
      buildUpsertSql({
        table: "recipes",
        columns,
        conflictKey: "id",
        insertValueByColumn: {
          updated_at: "CURRENT_TIMESTAMP"
        },
        updateValueByColumn: {
          updated_at: "CURRENT_TIMESTAMP"
        }
      })
    );
    const delLines = this.db.prepare("DELETE FROM recipe_lines WHERE recipe_id = ?");
    const insertLine = this.db.prepare(
      `INSERT INTO recipe_lines (recipe_id, line_no, ingredient_id, percent, ingredient_snapshot_json)
       VALUES (@recipe_id, @line_no, @ingredient_id, @percent, @ingredient_snapshot_json)`
    );
    const existing = this.db
      .prepare(`SELECT is_premix, premix_stock_ml, premix_track_inventory, premix_stock_unit,
      finished_stock_ml, storage_container_id, storage_position FROM recipes WHERE id = ?`);
    return (this.recipeWriter = { insertRecipe, delLines, insertLine, existing });
  }

  saveRecipe(
    recipe: RecipeRow,
    lines: RecipeLineRow[],
    stockLedger?: StockLedgerContext,
    productionProfile?: PremixInventoryProfile | null
  ) {
    if (recipe.payload_json !== null) storedRecipeJsonSchema.parse(recipe.payload_json);
    const { insertRecipe, delLines, insertLine, existing: readExisting } = this.prepareRecipeWriter();
    const tx = this.db.transaction((r: RecipeRow, l: RecipeLineRow[]) => {
      const storage = normalizeStorageAssignment(r.storage_container_id, r.storage_position);
      let recipeToSave: RecipeRow = {
        ...r,
        finished_stock_ml: null,
        storage_container_id: storage.storage_container_id,
        storage_position: storage.storage_position
      };
      if (Number(recipeToSave.is_premix) === 1) {
        const payload = recipeToSave.payload_json ? JSON.parse(recipeToSave.payload_json) : null;
        if (payload?.recipe) delete payload.recipe.steeping;
        recipeToSave = {
          ...recipeToSave,
          steep_alarm_enabled: 0,
          steep_mixed_at: null,
          payload_json: payload ? JSON.stringify(payload) : null
        };
      }
      const snapshots = parseRecipeLineSnapshots(recipeToSave.payload_json);
      const existing = readExisting.get(r.id) as
        | {
            is_premix: number;
            premix_stock_ml: number | null;
            premix_track_inventory: number | null;
            premix_stock_unit: PremixStockUnit;
            finished_stock_ml: number | null;
            storage_container_id: string | null;
            storage_position: string | null;
          }
        | undefined;
      if (existing && Number(existing.is_premix) !== Number(r.is_premix)) {
        throw new Error(
          "Recipe type changes require a separate recipe. Existing stock and packages must keep their identity."
        );
      }
      if (
        (existing && existing.premix_stock_unit !== r.premix_stock_unit) ||
        (!existing && r.premix_stock_unit !== "physical-ml")
      ) {
        throw new Error(encodeUserError({ code: "MIX_LEGACY_STOCK_REVIEW" }));
      }
      if (this.packages.recipePackageManagementEnabled()) {
        recipeToSave = {
          ...recipeToSave,
          premix_stock_ml: existing?.premix_stock_ml ?? 0,
          premix_track_inventory: existing?.premix_track_inventory ?? 0,
          premix_stock_unit: existing?.premix_stock_unit ?? "physical-ml",
          finished_stock_ml: existing?.finished_stock_ml ?? null,
          storage_container_id: existing?.storage_container_id ?? null,
          storage_position: existing?.storage_position ?? null
        };
      }
      const beforeMl =
        existing && Number(existing.premix_track_inventory ?? 0) === 1
          ? normalizeStockMl(existing.premix_stock_ml)
          : null;
      if (Number(recipeToSave.is_premix) !== 1) {
        recipeToSave = {
          ...recipeToSave,
          premix_stock_ml: 0,
          premix_track_inventory: 0,
          finished_stock_ml: null,
          storage_container_id: null,
          storage_position: null,
          steep_mixed_at: null,
          steep_alarm_enabled: 0
        };
      }
      insertRecipe.run(recipeToSave);
      delLines.run(recipeToSave.id);
      l.forEach((line, idx) =>
        insertLine.run({
          recipe_id: recipeToSave.id,
          line_no:
            typeof line.line_no === "number" && Number.isFinite(line.line_no)
              ? Math.max(1, Math.trunc(line.line_no))
              : idx + 1,
          ingredient_id: line.ingredient_id,
          percent: line.percent,
          ingredient_snapshot_json:
            line.ingredient_snapshot_json ?? buildRecipeLineSnapshotJson(snapshots, line, idx)
        })
      );
      const afterMl =
        Number(recipeToSave.premix_track_inventory ?? 0) === 1
          ? normalizeStockMl(recipeToSave.premix_stock_ml)
          : null;
      if (Number(recipeToSave.is_premix) === 1 && !this.packages.recipePackageManagementEnabled()) {
        this.premixProfiles.changeQuantity(
          recipeToSave.id,
          "",
          beforeMl ?? 0,
          afterMl ?? 0,
          productionProfile ??
            (Number(afterMl) > Number(beforeMl) ? this.currentPremixProfile(recipeToSave.id) : null)
        );
      }
      recordStockEvent(this.db, {
        itemType: "recipe",
        itemId: recipeToSave.id,
        source: stockLedger?.eventType === "production" ? "recipes:mix" : "recipes:save",
        beforeMl,
        afterMl,
        ledger: stockLedger
      });
    });
    tx(recipe, lines);
  }

  commitRecipeMix(
    recipe: RecipeRow,
    lines: RecipeLineRow[],
    ingredientStockUpdates: IngredientStockUpdate[],
    mixBatch: MixBatchCommit,
    outputPackage?: RecipePackageOutputTarget | null,
    preserveFormula = false
  ) {
    const tx = this.db.transaction(
      (
        recipeRow: RecipeRow,
        recipeLines: RecipeLineRow[],
        stockUpdates: IngredientStockUpdate[],
        batchCommit: MixBatchCommit,
        packageOutput?: RecipePackageOutputTarget | null
      ) => {
        const recipeId = String(recipeRow?.id ?? "").trim();
        const expectedRecipeUpdatedAt = String(recipeRow?.updated_at ?? "").trim();
        const currentRecipe = this.db
          .prepare("SELECT updated_at, row_revision FROM recipes WHERE id = ?")
          .get(recipeId) as { updated_at: string | null; row_revision: number } | undefined;
        const currentRecipeUpdatedAt = String(currentRecipe?.updated_at ?? "").trim();
        const createsNewRecipe = !currentRecipe && !expectedRecipeUpdatedAt;
        if (
          !recipeId ||
          (!createsNewRecipe &&
            (!currentRecipe ||
              currentRecipeUpdatedAt !== expectedRecipeUpdatedAt ||
              currentRecipe.row_revision !== recipeRow.row_revision))
        ) {
          throw new Error("Recipe mix: recipe changed. Please refresh and retry.");
        }
        const batch = batchCommit?.batch;
        const batchId = String(batch?.id ?? "").trim();
        if (!batchId || String(batch?.recipe_id ?? "").trim() !== recipeId) {
          throw new Error("Recipe mix: invalid batch snapshot.");
        }
        this.db.prepare(INSERT_MIX_BATCH).run(batch);
        const insertComponent = this.db.prepare(INSERT_MIX_COMPONENT);
        for (const component of batchCommit.components) insertComponent.run(component);
        const consumptionByIngredient = new Map<
          string,
          { trackedMl: number; totalCostMicros: number; unitCostMicros: number | null; costComplete: boolean }
        >();
        for (const component of batchCommit.components) {
          if (component.tracked_ml === 0) continue;
          const ingredientId = String(component.item_id ?? "").trim();
          if (!ingredientId || !Number.isFinite(component.tracked_ml) || component.tracked_ml < 0) {
            throw new Error("Recipe mix: invalid tracked ingredient.");
          }
          const current = consumptionByIngredient.get(ingredientId) ?? {
            trackedMl: 0,
            totalCostMicros: 0,
            unitCostMicros: component.unit_cost_micros,
            costComplete: true
          };
          current.trackedMl = roundTo(current.trackedMl + component.tracked_ml, 6);
          const componentKnown =
            component.cost_status === "known" &&
            component.unit_cost_micros !== null &&
            Number.isFinite(component.unit_cost_micros);
          current.costComplete = current.costComplete && componentKnown;
          if (componentKnown) {
            current.totalCostMicros +=
              multiplyMoneyMicros(component.unit_cost_micros, component.tracked_ml) ?? 0;
            current.unitCostMicros = Number(component.unit_cost_micros);
          } else {
            current.unitCostMicros = null;
          }
          consumptionByIngredient.set(ingredientId, current);
        }
        for (const update of stockUpdates) {
          const ingredientId = String(update?.ingredientId ?? "").trim();
          const expectedStockMl = roundTo(Number(update?.expectedStockMl), 6);
          const stockMl = roundTo(Number(update?.stockMl), 6);
          if (!ingredientId || !Number.isFinite(expectedStockMl) || !Number.isFinite(stockMl)) {
            throw new Error("Recipe mix: invalid ingredient stock update.");
          }
          const usage = consumptionByIngredient.get(ingredientId);
          if (!usage || stockMl < 0 || roundTo(expectedStockMl - stockMl, 6) !== usage.trackedMl) {
            throw new Error("Recipe mix: ingredient consumption snapshot does not match stock update.");
          }
          consumptionByIngredient.delete(ingredientId);
          if (!this.applyIngredientConsumption(ingredientId, expectedStockMl, stockMl)) {
            throw new Error("Recipe mix: ingredient stock changed. Please refresh and retry.");
          }
          recordStockEvent(this.db, {
            itemType: "ingredient",
            itemId: ingredientId,
            source: "recipes:mix",
            beforeMl: expectedStockMl,
            afterMl: stockMl,
            ledger: {
              eventType: "mix-consumption",
              operationId: batchId,
              batchId,
              currency: batch.currency,
              unitCostMicros: usage.unitCostMicros,
              totalCostMicros: usage.costComplete ? usage.totalCostMicros : null,
              costStatus: usage.costComplete ? "known" : "unknown",
              createdAt: batch.mixed_at
            }
          });
        }
        if (consumptionByIngredient.size > 0) {
          throw new Error("Recipe mix: ingredient stock update is incomplete.");
        }
        const productionUnitCostMicros =
          batch.cost_complete === 1 && batch.produced_ml > 0
            ? Math.round(batch.total_cost_micros / batch.produced_ml)
            : null;
        const productionLedger: StockLedgerContext = {
          eventType: "production",
          operationId: batchId,
          batchId,
          currency: batch.currency,
          unitCostMicros: productionUnitCostMicros,
          totalCostMicros: batch.cost_complete === 1 ? batch.total_cost_micros : null,
          costStatus: batch.cost_complete === 1 ? "known" : "unknown",
          itemNameSnapshot: batch.recipe_name_snapshot,
          itemKindSnapshot: batch.recipe_kind_snapshot,
          createdAt: batch.mixed_at
        };
        const stockBeforeProduction = this.getRecipeWithLines(recipeId)?.recipe.premix_stock_ml ?? 0;
        const productionProfile =
          Number(recipeRow.is_premix) === 1
            ? createPremixInventoryProfile(
                { recipe: recipeRow, lines: recipeLines },
                this.listIngredients(),
                {
                  unitCostMicros: productionUnitCostMicros,
                  currency: batch.currency
                }
              )
            : null;
        if (Number(recipeRow.is_premix) === 1 && !productionProfile) throw premixProfileError();
        if (Number(recipeRow.is_premix) !== 1) {
          if (!preserveFormula)
            this.saveRecipe(
              {
                ...recipeRow,
                premix_stock_ml: 0,
                premix_track_inventory: 0,
                steep_mixed_at: null,
                steep_alarm_enabled: 0
              },
              recipeLines
            );
          const liquid = this.produceLiquid(recipeRow, batch, packageOutput);
          recordStockEvent(this.db, {
            itemType: "liquid",
            itemId: liquid.id,
            source: "recipes:mix",
            beforeMl: 0,
            afterMl: liquid.stock_ml,
            ledger: productionLedger
          });
          return;
        }
        this.saveRecipe(recipeRow, recipeLines, productionLedger, productionProfile);
        this.applyRecipePackageOutput(
          recipeId,
          packageOutput,
          "primary",
          batch.produced_ml,
          productionProfile
        );
        if (this.packages.recipePackageManagementEnabled()) {
          recordStockEvent(this.db, {
            itemType: "recipe",
            itemId: recipeId,
            source: "recipes:mix",
            beforeMl: stockBeforeProduction,
            afterMl: this.getRecipeWithLines(recipeId)!.recipe.premix_stock_ml,
            ledger: productionLedger
          });
        }
      }
    );
    tx.immediate(recipe, lines, ingredientStockUpdates, mixBatch, outputPackage);
  }

  commitPremixStockMix(commit: PremixStockMixCommit) {
    const insertBatch = this.db.prepare(INSERT_MIX_BATCH);
    const insertComponent = this.db.prepare(INSERT_MIX_COMPONENT);
    const tx = this.db.transaction((payload: PremixStockMixCommit) => {
      const recipeId = String(payload.recipeId ?? "").trim();
      const expectedUpdatedAt = String(payload.expectedRecipeUpdatedAt ?? "").trim();
      const expectedPremixStockMl = roundTo(Number(payload.expectedPremixStockMl), 6);
      const premixStockMl = roundTo(Number(payload.premixStockMl), 6);
      const deductIngredientStock = payload.deductIngredientStock !== false;
      const batch = payload.mixBatch?.batch;
      const batchId = String(batch?.id ?? "").trim();
      if (
        !recipeId ||
        !batchId ||
        String(batch?.recipe_id ?? "").trim() !== recipeId ||
        batch.recipe_kind_snapshot !== "premix" ||
        batch.added_to_stock_ml !== 0 ||
        !Number.isFinite(expectedPremixStockMl) ||
        !Number.isFinite(premixStockMl) ||
        expectedPremixStockMl < 0 ||
        premixStockMl < 0 ||
        premixStockMl >= expectedPremixStockMl
      ) {
        throw new Error("Premix mix: invalid commit snapshot.");
      }
      const premixComponent = payload.mixBatch.components.find(
        (component) =>
          component.role === "premix-stock" &&
          String(component.item_id ?? "").trim() === recipeId &&
          component.batch_id === batchId
      );
      const premixConsumedMl = roundTo(expectedPremixStockMl - premixStockMl, 6);
      const inventoryProfile = this.getPremixInventoryProfile(recipeId, premixConsumedMl);
      if (!inventoryProfile || JSON.stringify(inventoryProfile) !== payload.expectedInventoryProfile) {
        throw new Error("Premix mix: stock changed. Please refresh and retry.");
      }
      const premixUnitCostMicros =
        inventoryProfile.currency === batch.currency ? inventoryProfile.unitCostMicros : null;
      const premixCostMicros = multiplyMoneyMicros(premixUnitCostMicros, premixConsumedMl);
      if (
        !premixComponent ||
        roundTo(premixComponent.tracked_ml, 6) !== premixConsumedMl ||
        roundTo(premixComponent.amount_ml, 6) !== premixConsumedMl ||
        Number(premixComponent.untracked_ml) !== 0 ||
        premixComponent.unit_cost_micros !== premixUnitCostMicros ||
        premixComponent.total_cost_micros !== premixCostMicros ||
        premixComponent.cost_status !== (premixCostMicros === null ? "unknown" : "known") ||
        premixConsumedMl <= 0
      ) {
        throw new Error("Premix mix: invalid premix consumption snapshot.");
      }
      const externalComponents = payload.mixBatch.components.filter(
        (component) => component.role !== "premix-stock"
      );
      const externalIngredients = new Map(
        this.listIngredientsByIds(externalComponents.map((component) => String(component.item_id ?? ""))).map(
          (ingredient) => [ingredient.id, ingredient]
        )
      );
      const externalIngredientKinds: Partial<Record<MixBatchComponentRow["role"], IngredientRow["kind"]>> = {
        "nicotine-base": "Nicotine",
        "vpg-base": "Other",
        "pg-base": "PG",
        "vg-base": "VG"
      };
      for (const component of externalComponents) {
        const ingredient = component.item_id ? externalIngredients.get(component.item_id) : null;
        const expectedKind = externalIngredientKinds[component.role];
        const unitCostMicros = toMoneyMicros(effectiveIngredientCostPerMl(ingredient));
        const totalCostMicros = multiplyMoneyMicros(unitCostMicros, component.amount_ml);
        if (
          !expectedKind ||
          (component.item_id && (!ingredient || ingredient.kind !== expectedKind)) ||
          component.unit_cost_micros !== unitCostMicros ||
          component.total_cost_micros !== totalCostMicros ||
          component.cost_status !== (totalCostMicros === null ? "unknown" : "known")
        ) {
          throw new Error("Premix mix: invalid ingredient cost snapshot.");
        }
      }
      const totalComponentMl = payload.mixBatch.components.reduce(
        (total, component) => total + Number(component.amount_ml),
        0
      );
      const externalCostComplete = externalComponents.every(
        (component) =>
          component.cost_status === "known" &&
          component.unit_cost_micros !== null &&
          component.total_cost_micros !== null
      );
      const externalCostMicros = externalComponents.reduce(
        (total, component) => total + Number(component.total_cost_micros ?? 0),
        0
      );
      if (
        payload.mixBatch.components.some(
          (component) =>
            component.currency !== batch.currency ||
            !Number.isFinite(Number(component.amount_ml)) ||
            !Number.isFinite(Number(component.tracked_ml)) ||
            !Number.isFinite(Number(component.untracked_ml)) ||
            Number(component.amount_ml) <= 0 ||
            Number(component.tracked_ml) < 0 ||
            Number(component.untracked_ml) < 0 ||
            roundTo(component.amount_ml, 6) !== roundTo(component.tracked_ml + component.untracked_ml, 6) ||
            (deductIngredientStock || component.role === "premix-stock"
              ? Number(component.untracked_ml) !== 0
              : Number(component.tracked_ml) !== 0)
        ) ||
        Math.abs(totalComponentMl - Number(batch.produced_ml)) > 0.0005 ||
        Number(batch.total_cost_micros) !== externalCostMicros + (premixCostMicros ?? 0) ||
        Number(batch.cost_complete) !== (externalCostComplete && premixCostMicros !== null ? 1 : 0)
      ) {
        throw new Error("Premix mix: invalid batch component snapshot.");
      }
      const currentRecipe = this.db
        .prepare(
          `SELECT name, updated_at, row_revision, premix_stock_ml, premix_track_inventory, premix_stock_unit, is_premix
           FROM recipes
           WHERE id = ?`
        )
        .get(recipeId) as
        | {
            name: string;
            updated_at: string | null;
            row_revision: number;
            premix_stock_ml: number | null;
            premix_track_inventory: number;
            premix_stock_unit: string | null;
            is_premix: number;
          }
        | undefined;
      const currentUpdatedAt = String(currentRecipe?.updated_at ?? "").trim();
      const currentPremixStockMl = roundTo(Number(currentRecipe?.premix_stock_ml), 6);
      if (
        !currentRecipe ||
        Number(currentRecipe.is_premix) !== 1 ||
        Number(currentRecipe.premix_track_inventory) !== 1 ||
        currentRecipe.premix_stock_unit !== "physical-ml" ||
        currentRecipe.row_revision !== payload.expectedRecipeRevision ||
        currentUpdatedAt !== expectedUpdatedAt ||
        !Number.isFinite(currentPremixStockMl) ||
        currentPremixStockMl !== expectedPremixStockMl
      ) {
        throw new Error("Premix mix: recipe changed. Please refresh and retry.");
      }
      for (const component of payload.mixBatch.components) {
        if (component.batch_id !== batchId) {
          throw new Error("Premix mix: component belongs to another batch.");
        }
      }
      insertBatch.run(batch);
      for (const component of payload.mixBatch.components) insertComponent.run(component);

      const componentsByIngredient = new Map<string, MixBatchComponentRow[]>();
      for (const component of payload.mixBatch.components) {
        if (component.role === "premix-stock" || component.tracked_ml === 0) continue;
        const ingredientId = String(component.item_id ?? "").trim();
        if (!ingredientId) {
          throw new Error("Premix mix: external component has no ingredient.");
        }
        const current = componentsByIngredient.get(ingredientId) ?? [];
        current.push(component);
        componentsByIngredient.set(ingredientId, current);
      }
      const seenIngredientIds = new Set<string>();
      for (const update of payload.ingredientStockUpdates) {
        const ingredientId = String(update.ingredientId ?? "").trim();
        const expectedStockMl = roundTo(Number(update.expectedStockMl), 6);
        const stockMl = roundTo(Number(update.stockMl), 6);
        if (
          !ingredientId ||
          !Number.isFinite(expectedStockMl) ||
          !Number.isFinite(stockMl) ||
          expectedStockMl < 0 ||
          stockMl < 0 ||
          stockMl >= expectedStockMl ||
          seenIngredientIds.has(ingredientId)
        ) {
          throw new Error("Premix mix: invalid ingredient stock update.");
        }
        seenIngredientIds.add(ingredientId);
        const components = componentsByIngredient.get(ingredientId) ?? [];
        const trackedMl = components.reduce((total, component) => total + Number(component.tracked_ml), 0);
        if (trackedMl <= 0 || roundTo(expectedStockMl - stockMl, 6) !== roundTo(trackedMl, 6)) {
          throw new Error("Premix mix: ingredient consumption snapshot does not match stock update.");
        }
        if (!this.applyIngredientConsumption(ingredientId, expectedStockMl, stockMl)) {
          throw new Error("Premix mix: ingredient stock changed. Please refresh and retry.");
        }
        const costsKnown = components.every(
          (component) =>
            component.cost_status === "known" &&
            component.unit_cost_micros !== null &&
            component.total_cost_micros !== null
        );
        const totalCostMicros = costsKnown
          ? components.reduce((total, component) => total + Number(component.total_cost_micros ?? 0), 0)
          : null;
        const unitCostMicros =
          costsKnown && trackedMl > 0 ? Math.round(Number(totalCostMicros ?? 0) / trackedMl) : null;
        recordStockEvent(this.db, {
          itemType: "ingredient",
          itemId: ingredientId,
          source: "premix:stock-mix",
          beforeMl: expectedStockMl,
          afterMl: stockMl,
          ledger: {
            eventType: "mix-consumption",
            operationId: batchId,
            batchId,
            currency: batch.currency,
            unitCostMicros,
            totalCostMicros,
            costStatus: costsKnown ? "known" : "unknown",
            createdAt: batch.mixed_at
          }
        });
      }
      if (
        seenIngredientIds.size !== componentsByIngredient.size ||
        Array.from(componentsByIngredient.keys()).some((ingredientId) => !seenIngredientIds.has(ingredientId))
      ) {
        throw new Error("Premix mix: ingredient stock update is incomplete.");
      }
      if (
        !this.applyRecipePrimaryConsumption(recipeId, expectedUpdatedAt, expectedPremixStockMl, premixStockMl)
      ) {
        throw new Error("Premix mix: recipe changed. Please refresh and retry.");
      }
      recordStockEvent(this.db, {
        itemType: "recipe",
        itemId: recipeId,
        source: "premix:stock-mix",
        beforeMl: expectedPremixStockMl,
        afterMl: premixStockMl,
        ledger: {
          eventType: "mix-consumption",
          operationId: batchId,
          batchId,
          currency: batch.currency,
          unitCostMicros: premixUnitCostMicros,
          totalCostMicros: premixCostMicros,
          costStatus: premixCostMicros === null ? "unknown" : "known",
          itemNameSnapshot: batch.recipe_name_snapshot,
          itemKindSnapshot: "premix",
          createdAt: batch.mixed_at,
          excludeCost: premixCostMicros === null
        }
      });
      const liquid = this.produceLiquid(
        this.getRecipeWithLines(recipeId)!.recipe,
        batch,
        payload.outputPackage
      );
      {
        recordStockEvent(this.db, {
          itemType: "liquid",
          itemId: liquid.id,
          source: "premix:stock-mix",
          beforeMl: 0,
          afterMl: liquid.stock_ml,
          ledger: {
            eventType: "production",
            operationId: batchId,
            batchId,
            currency: batch.currency,
            unitCostMicros:
              batch.cost_complete === 1 ? Math.round(batch.total_cost_micros / batch.produced_ml) : null,
            totalCostMicros: batch.cost_complete === 1 ? batch.total_cost_micros : null,
            costStatus: batch.cost_complete === 1 ? "known" : "unknown",
            excludeCost: batch.cost_complete !== 1,
            itemNameSnapshot: batch.recipe_name_snapshot,
            itemKindSnapshot: "recipe",
            createdAt: batch.mixed_at
          }
        });
      }
    });
    tx.immediate(commit);
  }

  deleteRecipe(id: string): number {
    const info = this.db.prepare("DELETE FROM recipes WHERE id = ?").run(id);
    return info.changes;
  }

  bulkUpdateRecipes(command: RecipeBulkUpdateCommand): number {
    const ids = Array.from(
      new Set(command.ids.map((id) => String(id ?? "").trim()).filter((id) => id.length > 0))
    );
    if (ids.length === 0) return 0;
    const patch = command.patch ?? {};
    const hasStockDelta = patch.stockDeltaMl !== undefined;
    const hasStorage = patch.storageAssignments !== undefined;
    const hasRating = patch.rating !== undefined;
    const hasCategories = patch.categoriesCsv !== undefined;
    if (!hasStockDelta && !hasStorage && !hasRating && !hasCategories) return 0;
    if (this.packages.recipePackageManagementEnabled() && (hasStockDelta || hasStorage)) {
      throw new Error("Stock and storage are managed by recipe packages.");
    }

    const storageAssignments = new Map<string, ReturnType<typeof normalizeStorageAssignment>>();
    if (hasStorage) {
      for (const assignment of patch.storageAssignments ?? []) {
        const id = String(assignment.id ?? "").trim();
        if (!id || storageAssignments.has(id)) {
          throw new Error("Every selected recipe requires exactly one storage assignment.");
        }
        storageAssignments.set(
          id,
          normalizeStorageAssignment(assignment.storageContainerId, assignment.storagePosition)
        );
      }
      if (storageAssignments.size !== ids.length || ids.some((id) => !storageAssignments.has(id))) {
        throw new Error("Every selected recipe requires exactly one storage assignment.");
      }
    }

    const rows = this.queryInChunks<{
      id: string;
      is_premix: number;
      premix_stock_unit: PremixStockUnit;
      premix_stock_ml: number | null;
    }>(
      ids,
      (placeholders) =>
        `SELECT id, is_premix, premix_stock_unit, premix_stock_ml FROM recipes WHERE id IN (${placeholders})`
    );
    if (rows.length === 0) return 0;
    if ((hasStockDelta || hasStorage) && rows.some((row) => Number(row.is_premix) !== 1)) {
      throw new Error("Finished stock and storage are managed on the Liquids page.");
    }

    const setClauses = ["updated_at = CURRENT_TIMESTAMP"];
    if (hasStockDelta) {
      setClauses.push(
        "premix_stock_ml = @premix_stock_ml",
        "premix_track_inventory = 1",
        "premix_stock_unit = 'physical-ml'"
      );
    }
    if (hasStorage) {
      setClauses.push("storage_container_id = @storage_container_id", "storage_position = @storage_position");
    }
    if (hasRating) setClauses.push("rating = @rating");
    if (hasCategories) setClauses.push("categories_csv = @categories_csv");
    const categoriesCsv = hasCategories ? String(patch.categoriesCsv ?? "").trim() || null : null;
    const stockDeltaMl = hasStockDelta ? roundTo(Number(patch.stockDeltaMl), 6) : 0;
    const update = this.db.prepare(`UPDATE recipes SET ${setClauses.join(", ")} WHERE id = @id`);
    const tx = this.db.transaction(() => {
      if (hasCategories) this.categories.validateBulkCategories(categoriesCsv);
      let changed = 0;
      for (const row of rows) {
        if (hasStockDelta && row.premix_stock_unit !== "physical-ml") {
          throw new Error(encodeUserError({ code: "MIX_LEGACY_STOCK_REVIEW" }));
        }
        const storage = hasStorage ? storageAssignments.get(row.id) : null;
        const beforeMl = normalizeStockMl(row.premix_stock_ml);
        const afterMl = hasStockDelta ? roundTo(Math.max(0, (beforeMl ?? 0) + stockDeltaMl), 6) : beforeMl;
        const info = update.run({
          id: row.id,
          premix_stock_ml: afterMl,
          storage_container_id: storage?.storage_container_id ?? null,
          storage_position: storage?.storage_position ?? null,
          rating: hasRating ? roundTo(Number(patch.rating), 1) : null,
          categories_csv: categoriesCsv
        });
        changed += info.changes;
        if (hasStockDelta) {
          const detail = this.getRecipeWithLines(row.id);
          if (Number(detail?.recipe.is_premix) === 1) {
            this.premixProfiles.changeQuantity(
              row.id,
              "",
              beforeMl ?? 0,
              afterMl ?? 0,
              Number(afterMl) > Number(beforeMl) ? this.currentPremixProfile(row.id) : null
            );
          }
          recordStockEvent(this.db, {
            itemType: "recipe",
            itemId: row.id,
            source: "recipes:bulk-stock",
            beforeMl,
            afterMl
          });
        }
      }
      return changed;
    });
    return tx.immediate();
  }

  deleteRecipes(idsRaw: string[]): number {
    const ids = Array.from(
      new Set(idsRaw.map((id) => String(id ?? "").trim()).filter((id) => id.length > 0))
    );
    if (ids.length === 0) return 0;
    const remove = this.db.prepare("DELETE FROM recipes WHERE id = ?");
    const tx = this.db.transaction(() => {
      let changed = 0;
      for (const id of ids) changed += remove.run(id).changes;
      return changed;
    });
    return tx.immediate();
  }

  close() {
    if (this.db.open) {
      this.db.close();
    }
  }

  async backup(targetPath: string) {
    return await backupSqliteDatabase(this.db, targetPath);
  }
}

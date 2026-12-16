import { ingredientRecipeDistribution } from "./ingredient-recipe-curve";
import { ingredientCostPerMl as effectiveIngredientCostPerMl } from "../shared/domain/money/ingredient-cost";
import { currencyOrEuro } from "../shared/currency";
import { readAromaMap, buildAromaMap, buildAromaTable, readAromaMapChoices } from "./aroma-map";
import { scanShoppingMissingSource } from "./shopping-missing-scan";
import {
  packageTables,
  nextPackagePosition,
  replacementPackagePositions,
  writePackageOrder,
  type PackageKind
} from "./package-order";
import { StorageContainerRepository } from "./storage-container-repository";
import type { StorageEdit } from "../shared/application/storage-contract";
import { ratingsResetSnapshot, resetRatings } from "./ratings-reset";
import { pricesResetSnapshot, resetPrices } from "./price-reset";
import { readRecordedMutation, runRecordedMutation } from "./mutation-receipts";
import { STATISTICS_RESET_KEY, statisticsReset } from "./statistics-reset";
import { baseConsumptionLedger, readStatisticsAnalysis } from "./statistics-analysis";
import {
  isStatisticsDate,
  statisticsDayBoundary,
  statisticsLocalDate
} from "../shared/statistics-date-range";
import { planPackageConsumption, type ConsumablePackage } from "./package-consumption";
import { recipeImportCommandSchema, type RecipeImportCommand } from "../shared/contracts/recipe-import";
import { createRecipeImportContext, materializeRecipeImport, recipeFileSourceKeys } from "./recipe-import";
import { RECIPE_FOLDER_CHUNK_SIZE } from "../shared/application/recipe-folder-contract";
import { ingredientWriteRowSchema } from "../shared/contracts/database-records";
import { planIngredientImport } from "./ingredient-import-plan";
import { canonicalFlavorKey, type FlavorIdentity } from "../shared/flavor-identity";
import { atfFlavorSlugFromUrl, parseAtfIngredientId, resolveAtfCatalogMatch } from "../shared/atf-identity";
import { decodePackageStorage, packageStorageProjection } from "./package-storage-projection";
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
import {
  CATEGORY_CATALOG_STATE_KEY,
  applyCategoryCommand,
  categoryCatalogSchema,
  categoryCommandSchema,
  categoryRecordSchema,
  defaultCategoryRecords,
  withCurrentDefaultCategoryIcons,
  type CategoryCatalog,
  type CategoryCommand
} from "../shared/category-catalog";
import { ensurePrivateDirectorySync, hardenSqliteFilesSync } from "./private-files";
import { storedRecipeJsonSchema } from "../shared/contracts/stored-recipe-payload";
import type {
  AtfCatalogRow,
  CurrencyCode,
  InventoryLedgerCostStatus,
  InventoryLedgerEventType,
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
  StatisticsBucket,
  StatisticsDataset,
  StatisticsQuery,
  StockEventRow
} from "../shared/types";
import { roundTo } from "../shared/utils/math";
import { resolveShoppingIngredient, shoppingIdentityMatches } from "./shopping-ingredient";
import { normalizeTextWords } from "../shared/utils/text-normalize";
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

type StockLedgerContext = {
  eventType?: InventoryLedgerEventType;
  operationId?: string;
  batchId?: string | null;
  currency?: CurrencyCode;
  unitCostMicros?: number | null;
  totalCostMicros?: number | null;
  costStatus?: InventoryLedgerCostStatus;
  itemNameSnapshot?: string;
  itemKindSnapshot?: string;
  createdAt?: string | null;
  excludeCost?: boolean;
};

export type ShoppingRestockConflictCode = "shopping-entry-not-found" | "shopping-entry-stale";

export class ShoppingRestockConflictError extends Error {
  constructor(
    readonly code: ShoppingRestockConflictCode,
    message: string
  ) {
    super(message);
    this.name = "ShoppingRestockConflictError";
  }
}

export { DB_VERSION };

const normalizeAtfSearchKey = (valueRaw: string | null | undefined) =>
  normalizeTextWords(String(valueRaw ?? ""));

const normalizeStorageAssignment = (
  containerIdRaw: string | null | undefined,
  positionRaw: string | null | undefined
) => {
  const containerId = String(containerIdRaw ?? "").trim() || null;
  const position = containerId
    ? String(positionRaw ?? "")
        .trim()
        .toUpperCase() || null
    : null;
  if (containerId && containerId.length > 128) throw new Error("Storage container id is invalid.");
  if (position && (position.length > 6 || !/^[\p{L}\p{N}-]+$/u.test(position))) {
    throw new Error("Storage position is invalid.");
  }
  return { storage_container_id: containerId, storage_position: position };
};

const normalizePackageInput = (input: IngredientPackageInput): IngredientPackageInput => {
  const id = String(input?.id ?? "").trim();
  const label = String(input?.label ?? "")
    .trim()
    .replace(/\s+/g, " ");
  const capacityMl = roundTo(Number(input?.capacity_ml), 6);
  const remainingMl = roundTo(Number(input?.remaining_ml), 6);
  const storage = normalizeStorageAssignment(input?.storage_container_id, input?.storage_position);
  if (
    !id ||
    id.length > 128 ||
    label.length > 24 ||
    !Number.isFinite(capacityMl) ||
    capacityMl <= 0 ||
    capacityMl > 1_000_000 ||
    !Number.isFinite(remainingMl) ||
    remainingMl < 0 ||
    remainingMl > capacityMl
  ) {
    throw new Error("Ingredient package is invalid.");
  }
  return {
    id,
    label,
    capacity_ml: capacityMl,
    remaining_ml: remainingMl,
    storage_container_id: storage.storage_container_id,
    storage_position: storage.storage_position
  };
};

const normalizeRecipePackageInput = (input: RecipePackageInput): RecipePackageInput => {
  const normalized = normalizePackageInput(input);
  const inventoryKind = input?.inventory_kind === "finished" ? "finished" : "primary";
  return {
    ...normalized,
    inventory_kind: inventoryKind
  };
};

const normalizeRecipePackageOutputTarget = (input: RecipePackageOutputTarget): RecipePackageOutputTarget => {
  if (input?.mode !== "new") throw new Error("New recipe package output required.");
  const mode = "new";
  const inventoryKind = input?.inventory_kind === "finished" ? "finished" : "primary";
  const packageId = String(input?.package_id ?? "").trim();
  const amountMl = roundTo(Number(input?.amount_ml), 6);
  const expectedRemainingMl =
    input?.expected_remaining_ml === null || input?.expected_remaining_ml === undefined
      ? null
      : roundTo(Number(input.expected_remaining_ml), 6);
  const capacityMl =
    input?.capacity_ml === null || input?.capacity_ml === undefined
      ? null
      : roundTo(Number(input.capacity_ml), 6);
  const label = String(input?.label ?? "")
    .trim()
    .replace(/\s+/g, " ");
  const storage = normalizeStorageAssignment(input?.storage_container_id, input?.storage_position);
  if (
    !packageId ||
    packageId.length > 128 ||
    label.length > 24 ||
    !Number.isFinite(amountMl) ||
    amountMl <= 0 ||
    amountMl > 1_000_000
  ) {
    throw new Error("Recipe package output is invalid.");
  }
  if (expectedRemainingMl !== null || !Number.isFinite(capacityMl) || Number(capacityMl) < amountMl) {
    throw new Error("New recipe package output is invalid.");
  }
  return {
    mode,
    inventory_kind: inventoryKind,
    package_id: packageId,
    amount_ml: amountMl,
    expected_remaining_ml: null,
    label,
    capacity_ml: Number(capacityMl),
    storage_container_id: storage.storage_container_id,
    storage_position: storage.storage_position
  };
};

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

  private get premixProfiles(): PremixInventoryStore {
    return new PremixInventoryStore(this.db);
  }

  private get liquidInventory(): LiquidInventoryStore {
    return new LiquidInventoryStore(this.db, () => this.recipePackageManagementEnabled());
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
        this.recordStockEvent({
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
          this.recordStockEvent({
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
        this.recordStockEvent({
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
    if (!this.recipePackageManagementEnabled()) return this.premixProfiles.read(recipeId);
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

  private ingredientProjection(alias = "ingredients") {
    return `${alias}.*,
      ${packageStorageProjection("ingredient_packages", "ingredient_id", `${alias}.id`)},
      COALESCE((SELECT package_management_enabled FROM inventory_config WHERE id = 1), 0)
        AS package_management_enabled,
      (SELECT COUNT(*) FROM ingredient_packages WHERE ingredient_id = ${alias}.id) AS package_count,
      CASE
        WHEN COALESCE((SELECT package_management_enabled FROM inventory_config WHERE id = 1), 0) = 1
        THEN (SELECT storage_container_id FROM ingredient_packages
              WHERE ingredient_id = ${alias}.id AND remaining_ml > 0 ORDER BY sort_order, julianday(created_at), id LIMIT 1)
        ELSE ${alias}.storage_container_id
      END AS effective_storage_container_id,
      CASE
        WHEN COALESCE((SELECT package_management_enabled FROM inventory_config WHERE id = 1), 0) = 1
        THEN (SELECT storage_position FROM ingredient_packages
              WHERE ingredient_id = ${alias}.id AND remaining_ml > 0 ORDER BY sort_order, julianday(created_at), id LIMIT 1)
        ELSE ${alias}.storage_position
      END AS effective_storage_position`;
  }

  private recipeProjection(alias = "recipes") {
    return `${alias}.*,
      ${packageStorageProjection("recipe_packages", "recipe_id", `${alias}.id`, "AND inventory_kind = 'primary'")},
      COALESCE((SELECT recipe_package_management_enabled FROM inventory_config WHERE id = 1), 0)
        AS recipe_package_management_enabled,
      (SELECT COUNT(*) FROM recipe_packages
       WHERE recipe_id = ${alias}.id AND inventory_kind = 'primary') AS primary_package_count,
      (SELECT COUNT(*) FROM recipe_packages
       WHERE recipe_id = ${alias}.id AND inventory_kind = 'finished') AS finished_package_count,
      CASE
        WHEN COALESCE((SELECT recipe_package_management_enabled FROM inventory_config WHERE id = 1), 0) = 1
        THEN (SELECT storage_container_id FROM recipe_packages
              WHERE recipe_id = ${alias}.id AND inventory_kind = 'primary' AND remaining_ml > 0 ORDER BY sort_order, julianday(created_at), id LIMIT 1)
        ELSE ${alias}.storage_container_id
      END AS effective_storage_container_id,
      CASE
        WHEN COALESCE((SELECT recipe_package_management_enabled FROM inventory_config WHERE id = 1), 0) = 1
        THEN (SELECT storage_position FROM recipe_packages
              WHERE recipe_id = ${alias}.id AND inventory_kind = 'primary' AND remaining_ml > 0 ORDER BY sort_order, julianday(created_at), id LIMIT 1)
        ELSE ${alias}.storage_position
      END AS effective_storage_position,
      CASE
        WHEN COALESCE((SELECT recipe_package_management_enabled FROM inventory_config WHERE id = 1), 0) = 1
        THEN (SELECT storage_container_id FROM recipe_packages
              WHERE recipe_id = ${alias}.id AND inventory_kind = 'finished' AND remaining_ml > 0 ORDER BY sort_order, julianday(created_at), id LIMIT 1)
        ELSE NULL
      END AS effective_finished_storage_container_id,
      CASE
        WHEN COALESCE((SELECT recipe_package_management_enabled FROM inventory_config WHERE id = 1), 0) = 1
        THEN (SELECT storage_position FROM recipe_packages
              WHERE recipe_id = ${alias}.id AND inventory_kind = 'finished' AND remaining_ml > 0 ORDER BY sort_order, julianday(created_at), id LIMIT 1)
        ELSE NULL
      END AS effective_finished_storage_position`;
  }

  private packageManagementEnabled(): boolean {
    const row = this.db
      .prepare("SELECT package_management_enabled FROM inventory_config WHERE id = 1")
      .get() as { package_management_enabled: number } | undefined;
    return Number(row?.package_management_enabled ?? 0) === 1;
  }

  private recipePackageManagementEnabled(): boolean {
    const row = this.db
      .prepare("SELECT recipe_package_management_enabled FROM inventory_config WHERE id = 1")
      .get() as { recipe_package_management_enabled: number } | undefined;
    return Number(row?.recipe_package_management_enabled ?? 0) === 1;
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

  private countRows(sql: string, ...params: unknown[]): number {
    const row = this.db.prepare(sql).get(...params) as { count: number } | undefined;
    return Math.max(0, Math.trunc(Number(row?.count ?? 0)));
  }

  private normalizeStockMl(valueRaw: number | null | undefined): number | null {
    if (valueRaw === null || valueRaw === undefined) return null;
    const value = Number(valueRaw);
    if (!Number.isFinite(value) || value < 0) return null;
    return value;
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
    if (!this.packageManagementEnabled()) {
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
    const currentStockMl = this.normalizeStockMl(ingredient?.stock_ml);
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

  private inferStockEventType(deltaMlRaw: number): StockEventRow["event_type"] {
    const deltaMl = Number(deltaMlRaw);
    if (deltaMl > 0) return "refill";
    if (deltaMl < 0) return "consume";
    return "adjust";
  }

  private recordStockEvent(payload: {
    itemType: StockEventRow["item_type"];
    itemId: string;
    source: string;
    beforeMl: number | null;
    afterMl: number | null;
    ledger?: StockLedgerContext;
  }) {
    const itemId = String(payload.itemId ?? "").trim();
    if (!itemId) return;
    const beforeMl = this.normalizeStockMl(payload.beforeMl);
    const afterMl = this.normalizeStockMl(payload.afterMl);
    if (beforeMl === null && afterMl === null) return;
    const beforeSafe = beforeMl ?? 0;
    const afterSafe = afterMl ?? 0;
    const deltaMl = roundTo(afterSafe - beforeSafe, 6);
    if (deltaMl === 0) return;
    const stockEventInfo = this.db
      .prepare(
        `INSERT INTO stock_events (
           item_type,
           item_id,
           event_type,
           source,
           before_ml,
           delta_ml,
           after_ml,
           created_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))`
      )
      .run(
        payload.itemType,
        itemId,
        this.inferStockEventType(deltaMl),
        String(payload.source ?? "unknown").trim() || "unknown",
        beforeMl,
        deltaMl,
        afterMl,
        payload.ledger?.createdAt ?? null
      );
    const source = String(payload.source ?? "unknown").trim() || "unknown";
    const snapshot =
      payload.itemType === "ingredient"
        ? (this.db
            .prepare(
              "SELECT name, kind, cost_per_ml, purchase_cost, purchase_volume_ml FROM ingredients WHERE id = ?"
            )
            .get(itemId) as
            | Pick<IngredientRow, "name" | "kind" | "cost_per_ml" | "purchase_cost" | "purchase_volume_ml">
            | undefined)
        : (this.db.prepare("SELECT name, is_premix FROM recipes WHERE id = ?").get(itemId) as
            | { name: string; is_premix: number }
            | undefined);
    const inferredEventType: InventoryLedgerEventType =
      payload.ledger?.eventType ??
      (source.includes("waste") && deltaMl < 0
        ? "waste"
        : source === "shopping:restock" && deltaMl > 0
          ? "purchase"
          : source === "recipes:mix" && payload.itemType === "ingredient"
            ? "mix-consumption"
            : source === "recipes:mix" && payload.itemType === "recipe"
              ? "production"
              : source === "premix:mix" && payload.itemType === "recipe" && deltaMl < 0
                ? "consumption"
                : "correction");
    const previousProductionCost =
      payload.itemType === "recipe" && (inferredEventType === "consumption" || inferredEventType === "waste")
        ? (this.db
            .prepare(
              `SELECT unit_cost_micros, currency
           FROM inventory_ledger
           WHERE item_type = 'recipe'
             AND item_id = ?
             AND event_type = 'production'
             AND cost_status = 'known'
             AND unit_cost_micros IS NOT NULL
           ORDER BY id DESC
           LIMIT 1`
            )
            .get(itemId) as { unit_cost_micros: number; currency: CurrencyCode } | undefined)
        : undefined;
    const ingredientCostPerMl =
      payload.itemType === "ingredient" &&
      inferredEventType !== "correction" &&
      snapshot &&
      "cost_per_ml" in snapshot
        ? effectiveIngredientCostPerMl(snapshot)
        : null;
    const inferredUnitCostMicros =
      ingredientCostPerMl !== null && ingredientCostPerMl !== undefined
        ? toMoneyMicros(ingredientCostPerMl)
        : Number.isFinite(Number(previousProductionCost?.unit_cost_micros))
          ? Number(previousProductionCost?.unit_cost_micros)
          : null;
    const excludeCost = payload.ledger?.excludeCost === true;
    const unitCostMicros = excludeCost ? null : (payload.ledger?.unitCostMicros ?? inferredUnitCostMicros);
    const totalCostMicros = excludeCost
      ? null
      : (payload.ledger?.totalCostMicros ?? multiplyMoneyMicros(unitCostMicros, Math.abs(deltaMl)));
    const costStatus: InventoryLedgerCostStatus = excludeCost
      ? "unknown"
      : (payload.ledger?.costStatus ??
        (unitCostMicros !== null && totalCostMicros !== null ? "known" : "unknown"));
    const itemNameSnapshot =
      (payload.ledger?.itemNameSnapshot ?? String(snapshot?.name ?? itemId).trim()) || itemId;
    const itemKindSnapshot =
      payload.ledger?.itemKindSnapshot ??
      (payload.itemType === "ingredient" && snapshot && "kind" in snapshot
        ? String(snapshot.kind ?? "unknown")
        : snapshot && "is_premix" in snapshot && Number(snapshot.is_premix) === 1
          ? "premix"
          : "recipe");
    this.db
      .prepare(
        `INSERT INTO inventory_ledger (
         operation_id, item_type, item_id, event_type, source,
         before_ml, delta_ml, after_ml, item_name_snapshot, item_kind_snapshot,
         unit_cost_micros, total_cost_micros, currency, cost_status, batch_id, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))`
      )
      .run(
        payload.ledger?.operationId ?? `stock:${String(stockEventInfo.lastInsertRowid)}`,
        payload.itemType,
        itemId,
        inferredEventType,
        source,
        beforeMl,
        deltaMl,
        afterMl,
        itemNameSnapshot,
        itemKindSnapshot,
        unitCostMicros,
        totalCostMicros,
        payload.ledger?.currency ?? previousProductionCost?.currency ?? "EUR",
        costStatus,
        payload.ledger?.batchId ?? null,
        payload.ledger?.createdAt ?? null
      );
  }

  private buildUpsertSql(config: {
    table: string;
    columns: readonly string[];
    conflictKey: string;
    insertValueByColumn?: Readonly<Record<string, string>>;
    updateValueByColumn?: Readonly<Record<string, string>>;
    skipUpdateColumns?: readonly string[];
  }): string {
    const insertValueByColumn = config.insertValueByColumn ?? {};
    const updateValueByColumn = config.updateValueByColumn ?? {};
    const skipUpdateColumns = new Set(config.skipUpdateColumns ?? []);
    const columns = config.columns.join(",");
    const values = config.columns.map((column) => insertValueByColumn[column] ?? `@${column}`).join(",");
    const updates = config.columns
      .filter((column) => column !== config.conflictKey && !skipUpdateColumns.has(column))
      .map((column) => `${column}=${updateValueByColumn[column] ?? `excluded.${column}`}`)
      .join(",\n         ");
    return `INSERT INTO ${config.table} (${columns})
       VALUES (${values})
       ON CONFLICT(${config.conflictKey}) DO UPDATE SET
         ${updates}`;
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
      .prepare(`SELECT ${this.ingredientProjection()} FROM ingredients ORDER BY name COLLATE NOCASE`)
      .all()
      .map((row) => decodePackageStorage(row as IngredientRow));
  }

  getPackageManagementStatus(): PackageManagementStatus {
    const counts = this.db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM ingredients) AS ingredient_count,
           (SELECT COUNT(*) FROM ingredient_packages) AS package_count`
      )
      .get() as { ingredient_count: number; package_count: number };
    return {
      enabled: this.packageManagementEnabled(),
      ingredientCount: Math.max(0, Math.trunc(Number(counts.ingredient_count) || 0)),
      packageCount: Math.max(0, Math.trunc(Number(counts.package_count) || 0))
    };
  }

  setPackageManagementEnabled(enabledRaw: boolean): PackageManagementStatus {
    const enabled = enabledRaw === true;
    const tx = this.db.transaction(() => {
      const currentlyEnabled = this.packageManagementEnabled();
      if (currentlyEnabled === enabled) return;
      if (enabled) {
        const ingredients = this.db
          .prepare(
            `SELECT id, stock_ml, storage_container_id, storage_position
             FROM ingredients
             WHERE ROUND(COALESCE(stock_ml, 0), 6) > 0`
          )
          .all() as Array<{
          id: string;
          stock_ml: number;
          storage_container_id: string | null;
          storage_position: string | null;
        }>;
        const insertPackage = this.db.prepare(
          `INSERT INTO ingredient_packages (
             id, ingredient_id, capacity_ml, remaining_ml,
             storage_container_id, storage_position
           ) VALUES (?, ?, ?, ?, ?, ?)`
        );
        const incrementRevision = this.db.prepare(
          "UPDATE ingredients SET package_inventory_revision = package_inventory_revision + 1 WHERE id = ?"
        );
        for (const ingredient of ingredients) {
          const stockMl = roundTo(Number(ingredient.stock_ml), 6);
          if (stockMl > 1_000_000) throw new Error(encodeUserError({ code: "PACKAGE_STOCK_TOO_LARGE" }));
          if (!Number.isFinite(stockMl) || stockMl <= 0) continue;
          insertPackage.run(
            `pkg:${randomUUID()}`,
            ingredient.id,
            stockMl,
            stockMl,
            ingredient.storage_container_id,
            ingredient.storage_position
          );
          incrementRevision.run(ingredient.id);
        }
        this.db.prepare("UPDATE ingredients SET stock_ml = 0 WHERE stock_ml IS NULL").run();
        this.db
          .prepare(
            `UPDATE inventory_config
             SET package_management_enabled = 1, updated_at = CURRENT_TIMESTAMP
             WHERE id = 1`
          )
          .run();
        return;
      }

      const packageTotals = this.db
        .prepare(
          `SELECT ingredient_id,
                  ROUND(SUM(remaining_ml), 6) AS total_ml
           FROM ingredient_packages
           GROUP BY ingredient_id`
        )
        .all() as Array<{
        ingredient_id: string;
        total_ml: number;
      }>;
      const collapsePackages = this.db.prepare(
        `UPDATE ingredients
         SET stock_ml = ?,
             storage_container_id = COALESCE(?, storage_container_id),
             storage_position = CASE WHEN ? IS NOT NULL THEN ? ELSE storage_position END,
             package_inventory_revision = package_inventory_revision + 1
         WHERE id = ?`
      );
      for (const total of packageTotals) {
        const entries = this.listIngredientPackages(total.ingredient_id);
        const first = entries.find((entry) => entry.remaining_ml > 0) ?? entries[0];
        collapsePackages.run(
          Math.max(0, roundTo(Number(total.total_ml) || 0, 6)),
          first?.storage_container_id ?? null,
          first?.storage_container_id ?? null,
          first?.storage_position ?? null,
          total.ingredient_id
        );
      }
      this.db.prepare("DELETE FROM ingredient_packages").run();
      this.db
        .prepare(
          `UPDATE inventory_config
           SET package_management_enabled = 0, updated_at = CURRENT_TIMESTAMP
           WHERE id = 1`
        )
        .run();
    });
    tx.immediate();
    return this.getPackageManagementStatus();
  }

  listIngredientPackages(ingredientIdRaw: string): IngredientPackageRow[] {
    const ingredientId = String(ingredientIdRaw ?? "").trim();
    if (!ingredientId) return [];
    return this.db
      .prepare(
        `SELECT id, ingredient_id, label, capacity_ml, remaining_ml, storage_container_id, storage_position, created_at, updated_at FROM ingredient_packages
         WHERE ingredient_id = ?
         ORDER BY sort_order, julianday(created_at), id`
      )
      .all(ingredientId) as IngredientPackageRow[];
  }

  getIngredientPackagesSnapshot(ingredientIdRaw: string): IngredientPackagesSnapshot | null {
    const ingredient = this.getIngredient(ingredientIdRaw);
    if (!ingredient) return null;
    return {
      ingredient,
      packages: this.listIngredientPackages(ingredient.id)
    };
  }

  reorderPackages(kind: PackageKind, owner: string, expectedRevision: number, ids: readonly string[]) {
    this.db
      .transaction(() => {
        if (
          !(kind === "ingredient" ? this.packageManagementEnabled() : this.recipePackageManagementEnabled())
        )
          throw new Error("Package management is disabled.");
        const { ownerTable, revision } = packageTables[kind];
        const current = this.db
          .prepare(
            `SELECT ${revision} AS revision FROM ${ownerTable} WHERE id = ? ${kind === "premix" ? "AND is_premix = 1" : ""}`
          )
          .get(owner) as { revision: number } | undefined;
        if (!current || current.revision !== expectedRevision)
          throw new Error("Packages changed. Please refresh and retry.");
        writePackageOrder(this.db, kind, owner, ids);
        const changed = this.db
          .prepare(`UPDATE ${ownerTable} SET ${revision} = ${revision} + 1 WHERE id = ? AND ${revision} = ?`)
          .run(owner, expectedRevision);
        if (changed.changes !== 1) throw new Error("Packages changed during reordering.");
      })
      .immediate();
  }

  replaceIngredientPackages(
    ingredientIdRaw: string,
    expectedRevisionRaw: number,
    inputs: IngredientPackageInput[]
  ): IngredientPackagesSnapshot {
    const ingredientId = String(ingredientIdRaw ?? "").trim();
    const expectedRevision = Math.max(0, Math.trunc(Number(expectedRevisionRaw) || 0));
    if (!ingredientId || !Array.isArray(inputs) || inputs.length > 10_000) {
      throw new Error("Ingredient package update is invalid.");
    }
    const packages = inputs.map(normalizePackageInput);
    const ids = new Set(packages.map((entry) => entry.id));
    if (ids.size !== packages.length) {
      throw new Error("Ingredient package update contains duplicate or conflicting entries.");
    }
    const tx = this.db.transaction(() => {
      if (!this.packageManagementEnabled()) {
        throw new Error("Package management is disabled.");
      }
      const current = this.db
        .prepare("SELECT stock_ml, package_inventory_revision FROM ingredients WHERE id = ?")
        .get(ingredientId) as { stock_ml: number | null; package_inventory_revision: number } | undefined;
      if (!current) throw new Error("Ingredient not found.");
      if (Math.trunc(Number(current.package_inventory_revision) || 0) !== expectedRevision) {
        throw new Error("Ingredient packages changed. Please refresh and retry.");
      }
      const previous = new Map(this.listIngredientPackages(ingredientId).map((entry) => [entry.id, entry]));
      const positions = replacementPackagePositions(
        this.db,
        "ingredient",
        ingredientId,
        packages.map((entry) => entry.id)
      );
      this.db.prepare("DELETE FROM ingredient_packages WHERE ingredient_id = ?").run(ingredientId);
      const insert = this.db.prepare(
        `INSERT INTO ingredient_packages (
           id, ingredient_id, label, capacity_ml, remaining_ml,
           storage_container_id, storage_position, created_at, sort_order
         ) VALUES (@id, @ingredient_id, @label, @capacity_ml, @remaining_ml,
                   @storage_container_id, @storage_position, @created_at, @sort_order)`
      );
      for (const entry of packages)
        insert.run({
          ...entry,
          ingredient_id: ingredientId,
          created_at: previous.get(entry.id)?.created_at ?? new Date().toISOString(),
          sort_order: positions.get(entry.id)!
        });
      const totalMl = roundTo(
        packages.reduce((total, entry) => total + entry.remaining_ml, 0),
        6
      );
      const update = this.db
        .prepare(
          `UPDATE ingredients
           SET stock_ml = ?, package_inventory_revision = package_inventory_revision + 1
           WHERE id = ? AND package_inventory_revision = ?`
        )
        .run(totalMl, ingredientId, expectedRevision);
      if (update.changes !== 1) {
        throw new Error("Ingredient packages changed. Please refresh and retry.");
      }
      this.recordStockEvent({
        itemType: "ingredient",
        itemId: ingredientId,
        source: "packages:manage",
        beforeMl: this.normalizeStockMl(current.stock_ml),
        afterMl: totalMl
      });
    });
    tx.immediate();
    const snapshot = this.getIngredientPackagesSnapshot(ingredientId);
    if (!snapshot) throw new Error("Ingredient package update could not be loaded.");
    return snapshot;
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
      if (this.packageManagementEnabled() !== packageMode) {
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
        this.recordStockEvent({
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
      const outputStockBeforeMl = this.normalizeStockMl(outputBefore?.stock_ml) ?? 0;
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
      this.recordStockEvent({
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
    const counts = this.db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM recipes WHERE is_premix = 1) + (SELECT COUNT(*) FROM liquids) AS recipe_count,
           (SELECT COUNT(*) FROM recipe_packages) + (SELECT COUNT(*) FROM liquid_packages) AS package_count`
      )
      .get() as { recipe_count: number; package_count: number };
    return {
      enabled: this.recipePackageManagementEnabled(),
      recipeCount: Math.max(0, Math.trunc(Number(counts.recipe_count) || 0)),
      packageCount: Math.max(0, Math.trunc(Number(counts.package_count) || 0))
    };
  }

  setRecipePackageManagementEnabled(enabledRaw: boolean): RecipePackageManagementStatus {
    const enabled = enabledRaw === true;
    const transaction = this.db.transaction(() => {
      if (this.recipePackageManagementEnabled() === enabled) return;
      this.liquidInventory.changePackageMode(enabled);
      if (enabled) {
        const recipes = this.db
          .prepare(
            `SELECT id, is_premix, premix_stock_unit, premix_stock_ml, finished_stock_ml,
                    storage_container_id, storage_position
             FROM recipes WHERE is_premix = 1`
          )
          .all() as Array<{
          id: string;
          is_premix: number;
          premix_stock_unit: PremixStockUnit;
          premix_stock_ml: number | null;
          finished_stock_ml: number | null;
          storage_container_id: string | null;
          storage_position: string | null;
        }>;
        const insert = this.db.prepare(
          `INSERT INTO recipe_packages (
             id, recipe_id, inventory_kind, label, capacity_ml, remaining_ml,
             storage_container_id, storage_position
           ) VALUES (?, ?, ?, '', ?, ?, ?, ?)`
        );
        const incrementRevision = this.db.prepare(
          "UPDATE recipes SET package_inventory_revision = package_inventory_revision + 1 WHERE id = ?"
        );
        for (const recipe of recipes) {
          if (recipe.premix_stock_unit !== "physical-ml") {
            throw new Error(encodeUserError({ code: "MIX_LEGACY_STOCK_REVIEW" }));
          }
          let inserted = false;
          const primaryMl = this.normalizeStockMl(recipe.premix_stock_ml) ?? 0;
          if (
            primaryMl > 1_000_000 ||
            (Number(recipe.is_premix) === 1 && Number(recipe.finished_stock_ml) > 1_000_000)
          ) {
            throw new Error(encodeUserError({ code: "PACKAGE_STOCK_TOO_LARGE" }));
          }
          if (primaryMl > 0.0005) {
            const packageId = `recipe-pkg:${randomUUID()}`;
            insert.run(
              packageId,
              recipe.id,
              "primary",
              primaryMl,
              primaryMl,
              recipe.storage_container_id,
              recipe.storage_position
            );
            this.premixProfiles.write(recipe.id, packageId, this.premixProfiles.read(recipe.id));
            this.premixProfiles.write(recipe.id, "", null);
            inserted = true;
          }
          const finishedMl =
            Number(recipe.is_premix) === 1 ? (this.normalizeStockMl(recipe.finished_stock_ml) ?? 0) : 0;
          if (finishedMl > 0.0005) {
            insert.run(
              `recipe-pkg:${randomUUID()}`,
              recipe.id,
              "finished",
              finishedMl,
              finishedMl,
              null,
              null
            );
            inserted = true;
          }
          if (inserted) incrementRevision.run(recipe.id);
        }
        this.db
          .prepare(
            `UPDATE inventory_config
             SET recipe_package_management_enabled = 1, updated_at = CURRENT_TIMESTAMP
             WHERE id = 1`
          )
          .run();
        return;
      }

      const recipes = this.db
        .prepare("SELECT id, is_premix, premix_track_inventory FROM recipes WHERE is_premix = 1")
        .all() as Array<{
        id: string;
        is_premix: number;
        premix_track_inventory: number;
      }>;
      const totals = this.db.prepare(
        `SELECT inventory_kind,
                ROUND(SUM(remaining_ml), 6) AS total_ml,
                COUNT(*) AS package_count
         FROM recipe_packages
         WHERE recipe_id = ?
         GROUP BY inventory_kind`
      );
      const update = this.db.prepare(
        `UPDATE recipes
         SET premix_stock_ml = ?,
             premix_track_inventory = ?,
             finished_stock_ml = ?,
             storage_container_id = COALESCE(?, storage_container_id),
             storage_position = CASE WHEN ? IS NOT NULL THEN ? ELSE storage_position END,
             package_inventory_revision = package_inventory_revision + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      );
      for (const recipe of recipes) {
        if (Number(recipe.is_premix) === 1) {
          let profile: PremixInventoryProfile | null = null;
          let profileVolume = 0;
          for (const entry of this.listRecipePackages(recipe.id)) {
            if (entry.inventory_kind !== "primary" || entry.remaining_ml <= 0) continue;
            profile = combinePremixProfiles(
              profile,
              profileVolume,
              this.premixProfiles.read(recipe.id, entry.id),
              entry.remaining_ml
            );
            profileVolume += entry.remaining_ml;
          }
          this.db.prepare("DELETE FROM premix_inventory_profiles WHERE recipe_id = ?").run(recipe.id);
          this.premixProfiles.write(recipe.id, "", profile);
        }
        const packageTotals = totals.all(recipe.id) as Array<{
          inventory_kind: "primary" | "finished";
          total_ml: number;
          package_count: number;
        }>;
        const entries = this.listRecipePackages(recipe.id).filter(
          (entry) => entry.inventory_kind === "primary"
        );
        const first = entries.find((entry) => entry.remaining_ml > 0) ?? entries[0];
        const primary = packageTotals.find((entry) => entry.inventory_kind === "primary");
        const finished = packageTotals.find((entry) => entry.inventory_kind === "finished");
        const primaryMl = primary ? Math.max(0, roundTo(Number(primary.total_ml) || 0, 6)) : 0;
        const finishedMl = finished ? Math.max(0, roundTo(Number(finished.total_ml) || 0, 6)) : null;
        const tracksPrimary = Boolean(primary?.package_count) || Number(recipe.premix_track_inventory) === 1;
        update.run(
          tracksPrimary ? primaryMl : null,
          tracksPrimary ? 1 : 0,
          Number(recipe.is_premix) === 1 ? finishedMl : null,
          first?.storage_container_id ?? null,
          first?.storage_container_id ?? null,
          first?.storage_position ?? null,
          recipe.id
        );
      }
      this.db.prepare("DELETE FROM recipe_packages").run();
      this.db
        .prepare(
          `UPDATE inventory_config
           SET recipe_package_management_enabled = 0, updated_at = CURRENT_TIMESTAMP
           WHERE id = 1`
        )
        .run();
    });
    transaction.immediate();
    return this.getRecipePackageManagementStatus();
  }

  listRecipePackages(recipeIdRaw: string): RecipePackageRow[] {
    const recipeId = String(recipeIdRaw ?? "").trim();
    if (!recipeId) return [];
    return this.db
      .prepare(
        `SELECT id, recipe_id, inventory_kind, label, capacity_ml, remaining_ml, storage_container_id, storage_position, created_at, updated_at FROM recipe_packages
         WHERE recipe_id = ?
         ORDER BY inventory_kind, sort_order, julianday(created_at), id`
      )
      .all(recipeId) as RecipePackageRow[];
  }

  getRecipePackagesSnapshot(recipeIdRaw: string): RecipePackagesSnapshot | null {
    const detail = this.getRecipeWithLines(String(recipeIdRaw ?? "").trim());
    if (!detail?.recipe) return null;
    return {
      recipe: detail.recipe,
      packages: this.listRecipePackages(detail.recipe.id)
    };
  }

  replaceRecipePackages(
    recipeIdRaw: string,
    expectedRevisionRaw: number,
    inputs: RecipePackageInput[]
  ): RecipePackagesSnapshot {
    const recipeId = String(recipeIdRaw ?? "").trim();
    const expectedRevision = Math.max(0, Math.trunc(Number(expectedRevisionRaw) || 0));
    if (!recipeId || !Array.isArray(inputs) || inputs.length > 10_000) {
      throw new Error("Recipe package update is invalid.");
    }
    const packages = inputs.map(normalizeRecipePackageInput);
    const ids = new Set(packages.map((entry) => entry.id));
    if (ids.size !== packages.length) {
      throw new Error("Recipe package update contains duplicate or conflicting entries.");
    }
    const transaction = this.db.transaction(() => {
      if (!this.recipePackageManagementEnabled()) throw new Error("Recipe package management is disabled.");
      const current = this.db
        .prepare(
          `SELECT is_premix, premix_stock_unit, premix_stock_ml, finished_stock_ml, package_inventory_revision
           FROM recipes WHERE id = ?`
        )
        .get(recipeId) as
        | {
            is_premix: number;
            premix_stock_unit: PremixStockUnit;
            premix_stock_ml: number | null;
            finished_stock_ml: number | null;
            package_inventory_revision: number;
          }
        | undefined;
      if (!current) throw new Error("Recipe not found.");
      if (current.premix_stock_unit !== "physical-ml") {
        throw new Error(encodeUserError({ code: "MIX_LEGACY_STOCK_REVIEW" }));
      }
      if (Math.trunc(Number(current.package_inventory_revision) || 0) !== expectedRevision) {
        throw new Error("Recipe packages changed. Please refresh and retry.");
      }
      if (Number(current.is_premix) !== 1 || packages.some((entry) => entry.inventory_kind !== "primary")) {
        throw new Error("Finished mixtures are managed as liquids, not as recipe packages.");
      }
      const previousPackages = this.listRecipePackages(recipeId);
      const previousById = new Map(previousPackages.map((entry) => [entry.id, entry]));
      if (Number(current.is_premix) === 1) {
        const incomingProfile = this.currentPremixProfile(recipeId);
        for (const entry of packages) {
          const previous = previousById.get(entry.id);
          if (entry.inventory_kind === "primary") {
            this.premixProfiles.changeQuantity(
              recipeId,
              entry.id,
              previous?.inventory_kind === "primary" ? previous.remaining_ml : 0,
              entry.remaining_ml,
              incomingProfile
            );
          } else this.premixProfiles.write(recipeId, entry.id, null);
        }
        for (const previous of previousPackages) {
          if (!ids.has(previous.id)) this.premixProfiles.write(recipeId, previous.id, null);
        }
      }
      const positions = replacementPackagePositions(
        this.db,
        "premix",
        recipeId,
        packages.map((entry) => entry.id)
      );
      this.db.prepare("DELETE FROM recipe_packages WHERE recipe_id = ?").run(recipeId);
      const insert = this.db.prepare(
        `INSERT INTO recipe_packages (
           id, recipe_id, inventory_kind, label, capacity_ml, remaining_ml,
           storage_container_id, storage_position, created_at, sort_order
         ) VALUES (@id, @recipe_id, @inventory_kind, @label, @capacity_ml, @remaining_ml,
                   @storage_container_id, @storage_position, @created_at, @sort_order)`
      );
      for (const entry of packages)
        insert.run({
          ...entry,
          recipe_id: recipeId,
          created_at: previousById.get(entry.id)?.created_at ?? new Date().toISOString(),
          sort_order: positions.get(entry.id)!
        });
      const primaryMl = roundTo(
        packages
          .filter((entry) => entry.inventory_kind === "primary")
          .reduce((total, entry) => total + entry.remaining_ml, 0),
        6
      );
      const finishedMl = roundTo(
        packages
          .filter((entry) => entry.inventory_kind === "finished")
          .reduce((total, entry) => total + entry.remaining_ml, 0),
        6
      );
      const update = this.db
        .prepare(
          `UPDATE recipes
           SET premix_stock_ml = ?,
               premix_track_inventory = 1,
               premix_stock_unit = 'physical-ml',
               finished_stock_ml = CASE WHEN is_premix = 1 THEN ? ELSE NULL END,
               package_inventory_revision = package_inventory_revision + 1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND package_inventory_revision = ?`
        )
        .run(primaryMl, finishedMl, recipeId, expectedRevision);
      if (update.changes !== 1) throw new Error("Recipe packages changed. Please refresh and retry.");
      this.recordStockEvent({
        itemType: "recipe",
        itemId: recipeId,
        source: "recipe-packages:manage",
        beforeMl: this.normalizeStockMl(current.premix_stock_ml),
        afterMl: primaryMl
      });
      if (Number(current.is_premix) === 1) {
        this.recordStockEvent({
          itemType: "recipe-finished",
          itemId: recipeId,
          source: "recipe-packages:manage",
          beforeMl: current.finished_stock_ml,
          afterMl: finishedMl,
          ledger: { itemKindSnapshot: "recipe" }
        });
      }
    });
    transaction.immediate();
    const snapshot = this.getRecipePackagesSnapshot(recipeId);
    if (!snapshot) throw new Error("Recipe package update could not be loaded.");
    return snapshot;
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
    if (!this.recipePackageManagementEnabled()) {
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
    if (!this.recipePackageManagementEnabled()) {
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
      this.recordStockEvent({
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
    const stored = this.getAppState(CATEGORY_CATALOG_STATE_KEY);
    if (stored !== null)
      return withCurrentDefaultCategoryIcons(categoryCatalogSchema.parse(JSON.parse(stored)));
    const preferences = JSON.parse(this.getAppState("app_preferences_v1") ?? "{}") as Record<string, unknown>;
    const legacyRaw = preferences["vapi-categories-v1"];
    const entries = new Map(defaultCategoryRecords().map((entry) => [entry.id, entry]));
    if (typeof legacyRaw === "string") {
      const legacy: unknown = JSON.parse(legacyRaw);
      if (Array.isArray(legacy)) {
        for (const entry of legacy) {
          const parsed = categoryRecordSchema.safeParse(entry);
          if (parsed.success) entries.set(parsed.data.id, parsed.data);
        }
      }
    }
    return withCurrentDefaultCategoryIcons(
      categoryCatalogSchema.parse({ revision: 0, entries: Array.from(entries.values()) })
    );
  }

  private validateBulkCategories(categoriesCsv: string | null) {
    const available = new Set(this.getCategoryCatalog().entries.map((entry) => entry.id));
    const selected = (categoriesCsv ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
    if (selected.some((id) => !available.has(id))) {
      throw new Error(encodeUserError({ code: "CATEGORY_SELECTION_STALE" }));
    }
  }

  changeCategoryCatalog(input: CategoryCommand): CategoryCatalog {
    const command = categoryCommandSchema.parse(input);
    return this.db
      .transaction(() => {
        const current = this.getCategoryCatalog();
        if (command.kind === "reset" && command.expectedRevision !== current.revision) {
          throw new Error("Categories changed. Review the current catalog before resetting it.");
        }
        const next = categoryCatalogSchema.parse({
          revision: current.revision + 1,
          entries: applyCategoryCommand(current.entries, command)
        });
        const retained = new Set(next.entries.map((entry) => entry.id));
        const removed = new Set(
          current.entries.filter((entry) => !retained.has(entry.id)).map((entry) => entry.id)
        );
        const filterCsv = (csv: string | null) =>
          csv
            ?.split(",")
            .filter((id) => !removed.has(id.trim()))
            .join(",") || null;
        if (removed.size > 0) {
          const ingredients = this.db
            .prepare("SELECT id, category, categories_csv FROM ingredients")
            .all() as Array<{
            id: string;
            category: string | null;
            categories_csv: string | null;
          }>;
          const updateIngredient = this.db.prepare(
            "UPDATE ingredients SET category = ?, categories_csv = ? WHERE id = ?"
          );
          for (const ingredient of ingredients) {
            const categories = filterCsv(ingredient.categories_csv);
            const category =
              ingredient.category && removed.has(ingredient.category)
                ? (categories?.split(",")[0] ?? null)
                : ingredient.category;
            if (categories !== ingredient.categories_csv || category !== ingredient.category) {
              updateIngredient.run(category, categories, ingredient.id);
            }
          }
          const recipes = this.db
            .prepare("SELECT id, categories_csv FROM recipes WHERE categories_csv IS NOT NULL")
            .all() as Array<{ id: string; categories_csv: string }>;
          const updateRecipe = this.db.prepare(
            "UPDATE recipes SET categories_csv = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
          );
          for (const recipe of recipes) {
            const categories = filterCsv(recipe.categories_csv);
            if (categories !== recipe.categories_csv) updateRecipe.run(categories, recipe.id);
          }
          const shoppingRows = this.db
            .prepare("SELECT id, ingredient_snapshot_json FROM shopping_list")
            .all() as Array<{ id: string; ingredient_snapshot_json: string }>;
          const updateSnapshot = this.db.prepare(
            "UPDATE shopping_list SET ingredient_snapshot_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
          );
          for (const row of shoppingRows) {
            const snapshot = JSON.parse(row.ingredient_snapshot_json) as Record<string, unknown>;
            if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) continue;
            const categories = filterCsv(
              typeof snapshot.categories_csv === "string" ? snapshot.categories_csv : null
            );
            const category =
              typeof snapshot.category === "string" && removed.has(snapshot.category)
                ? (categories?.split(",")[0] ?? null)
                : snapshot.category;
            if (categories !== (snapshot.categories_csv ?? null) || category !== snapshot.category) {
              updateSnapshot.run(
                JSON.stringify({ ...snapshot, category, categories_csv: categories }),
                row.id
              );
            }
          }
        }
        if (command.kind === "delete" || command.kind === "reset") {
          const preferences = JSON.parse(this.getAppState("app_preferences_v1") ?? "{}") as Record<
            string,
            unknown
          >;
          const iconIds = command.kind === "delete" ? [command.id] : current.entries.map((entry) => entry.id);
          for (const id of iconIds) delete preferences[`vapi-category-icon-${id}`];
          this.setAppState("app_preferences_v1", JSON.stringify(preferences));
        }
        this.setAppState(CATEGORY_CATALOG_STATE_KEY, JSON.stringify(next));
        return next;
      })
      .immediate();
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
      return `SELECT ${this.ingredientProjection()} FROM ingredients WHERE id IN (${placeholders})`;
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
    const row = this.db
      .prepare(`SELECT ${this.ingredientProjection()} FROM ingredients WHERE id = ?`)
      .get(id) as IngredientRow | undefined;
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
        if (this.packageManagementEnabled()) {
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
        if (this.packageManagementEnabled() && filtered.stockCount > 0 && !excludeStock) {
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
      this.buildUpsertSql({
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
    const packageModeEnabled = this.packageManagementEnabled();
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
          stockMl: this.normalizeStockMl(row.stock_ml),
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
          stock_ml: packageModeEnabled ? packageManagedStockMl : (this.normalizeStockMl(row.stock_ml) ?? 0),
          ...storageAssignment
        };
        stmt.run(normalizedRow);
        if (id) {
          syncShoppingMetadata.run(normalizedRow);
        }
        const afterMl = this.normalizeStockMl(normalizedRow.stock_ml);
        if (id) {
          this.recordStockEvent({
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
    const packageMode = this.packageManagementEnabled();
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
      if (hasCategories) this.validateBulkCategories(categoriesCsv);
      let changed = 0;
      for (const row of rows) {
        const storage = hasStorage ? storageAssignments.get(row.id) : null;
        const beforeMl = this.normalizeStockMl(row.stock_ml);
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
          this.recordStockEvent({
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
    const rowsBySearchKey = new Map<string, AtfCatalogRow[]>();
    const resolvedByIdentity = new Map<string, AtfCatalogRow | null>();
    const query = this.db.prepare(
      `SELECT flavor_id, name, slug, vendor_name, vendor_abbr, recipes,
       average_percent, rec_min_percent, rec_max_percent, NULL AS usage_json, updated_at
       FROM atf_catalog WHERE name_search_key = ?`
    );
    return (identities: readonly FlavorIdentity[]) =>
      identities.map((identity) => {
        const key = canonicalFlavorKey(identity.manufacturer, identity.name);
        if (!key) return null;
        if (resolvedByIdentity.has(key)) return resolvedByIdentity.get(key) ?? null;
        const searchKey = normalizeAtfSearchKey(identity.name);
        if (!rowsBySearchKey.has(searchKey)) {
          rowsBySearchKey.set(searchKey, query.all(searchKey) as AtfCatalogRow[]);
        }
        const match = resolveAtfCatalogMatch(identity, rowsBySearchKey.get(searchKey)!);
        resolvedByIdentity.set(key, match);
        return match;
      });
  }

  getAtfCatalogReference(
    ingredient: { id: string; url?: string | null },
    includeUsage = true
  ): AtfCatalogRow | null {
    const columns = includeUsage
      ? "*"
      : "flavor_id, name, slug, vendor_name, vendor_abbr, recipes, average_percent, rec_min_percent, rec_max_percent, NULL AS usage_json, updated_at";
    const flavorId = parseAtfIngredientId(ingredient.id);
    const slug = atfFlavorSlugFromUrl(ingredient.url);
    const byId = flavorId
      ? (this.db.prepare(`SELECT ${columns} FROM atf_catalog WHERE flavor_id = ?`).get(flavorId) as
          | AtfCatalogRow
          | undefined)
      : undefined;
    const bySlug = slug
      ? (this.db.prepare(`SELECT ${columns} FROM atf_catalog WHERE slug = ?`).all(slug) as AtfCatalogRow[])
      : [];
    if (bySlug.length > 1 || (byId && bySlug[0] && byId.flavor_id !== bySlug[0].flavor_id)) return null;
    return byId ?? bySlug[0] ?? null;
  }

  searchAtfCatalog(query: string, limit = 20, offset = 0, includeUsage = true): AtfCatalogRow[] {
    const normalizedKey = normalizeAtfSearchKey(query);
    if (!normalizedKey) return [];
    const safeLimit = Math.max(1, Math.min(100_000, Math.trunc(limit) || 20));
    const safeOffset = Math.max(0, Math.min(1_000_000, Math.trunc(offset) || 0));
    const tokens = Array.from(new Set(normalizedKey.split(/\s+/).filter(Boolean))).slice(0, 8);
    if (tokens.length === 0) return [];
    const escapeLikeToken = (value: string) => value.replace(/[\\%_]/g, "\\$&");
    const whereClauses: string[] = [];
    const whereParams: unknown[] = [];
    for (const token of tokens) {
      const tokenPattern = `%${escapeLikeToken(token)}%`;
      whereClauses.push(
        "(name_search_key LIKE ? ESCAPE '\\' OR vendor_name_search_key LIKE ? ESCAPE '\\' OR vendor_abbr_search_key LIKE ? ESCAPE '\\')"
      );
      whereParams.push(tokenPattern, tokenPattern, tokenPattern);
    }
    const escaped = escapeLikeToken(normalizedKey);
    const containsPattern = `%${escaped}%`;
    const startsPattern = `${escaped}%`;
    const wordPattern = `% ${escaped}%`;
    return this.db
      .prepare(
        `SELECT ${includeUsage ? "*" : "flavor_id, name, slug, vendor_name, vendor_abbr, recipes, average_percent, rec_min_percent, rec_max_percent, NULL AS usage_json, updated_at"} FROM atf_catalog
         WHERE ${whereClauses.join(" AND ")}
         ORDER BY
           CASE
             WHEN name_search_key = ? THEN 0
             WHEN (vendor_abbr_search_key || ' ' || name_search_key) = ? THEN 1
             WHEN name_search_key LIKE ? ESCAPE '\\' THEN 2
             WHEN (vendor_abbr_search_key || ' ' || name_search_key) LIKE ? ESCAPE '\\' THEN 3
             WHEN name_search_key LIKE ? ESCAPE '\\' THEN 4
             WHEN (vendor_name_search_key || ' ' || name_search_key) LIKE ? ESCAPE '\\' THEN 5
             ELSE 6
           END,
           recipes DESC,
           flavor_id ASC
         LIMIT ?
         OFFSET ?`
      )
      .all(
        ...whereParams,
        normalizedKey,
        normalizedKey,
        startsPattern,
        startsPattern,
        wordPattern,
        containsPattern,
        safeLimit,
        safeOffset
      ) as AtfCatalogRow[];
  }

  listPopularAtfCatalog(limit = 20, includeUsage = true): AtfCatalogRow[] {
    const safeLimit = Math.max(1, Math.min(100_000, Math.trunc(limit) || 20));
    return this.db
      .prepare(
        `SELECT ${includeUsage ? "*" : "flavor_id, name, slug, vendor_name, vendor_abbr, recipes, average_percent, rec_min_percent, rec_max_percent, NULL AS usage_json, updated_at"} FROM atf_catalog
         ORDER BY recipes DESC, flavor_id ASC
         LIMIT ?`
      )
      .all(safeLimit) as AtfCatalogRow[];
  }

  upsertAtfCatalog(
    rows: AtfCatalogRow[],
    options: { preserveStatistics?: boolean; preserveStatisticsFor?: ReadonlySet<number> } = {}
  ) {
    if (!Array.isArray(rows) || rows.length === 0) return;
    const prepare = (preserveStatistics: boolean) =>
      this.db.prepare(
        `INSERT INTO atf_catalog (
        flavor_id,
        name,
        slug,
        vendor_name,
        vendor_abbr,
        name_search_key,
        vendor_name_search_key,
        vendor_abbr_search_key,
        recipes,
        average_percent,
        rec_min_percent,
        rec_max_percent,
        usage_json,
        updated_at
      ) VALUES (
        @flavor_id,
        @name,
        @slug,
        @vendor_name,
        @vendor_abbr,
        @name_search_key,
        @vendor_name_search_key,
        @vendor_abbr_search_key,
        @recipes,
        @average_percent,
        @rec_min_percent,
        @rec_max_percent,
        @usage_json,
        @updated_at
      )
      ON CONFLICT(flavor_id) DO UPDATE SET
        name = excluded.name,
        slug = excluded.slug,
        vendor_name = excluded.vendor_name,
        vendor_abbr = excluded.vendor_abbr,
        name_search_key = excluded.name_search_key,
        vendor_name_search_key = excluded.vendor_name_search_key,
        vendor_abbr_search_key = excluded.vendor_abbr_search_key
        ${
          preserveStatistics
            ? ""
            : `, recipes = excluded.recipes,
        average_percent = excluded.average_percent,
        rec_min_percent = excluded.rec_min_percent,
        rec_max_percent = excluded.rec_max_percent,
        usage_json = excluded.usage_json,
        updated_at = excluded.updated_at`
        }`
      );
    const stmt = prepare(options.preserveStatistics === true);
    const preserved = options.preserveStatisticsFor?.size ? prepare(true) : stmt;
    const tx = this.db.transaction((items: AtfCatalogRow[]) => {
      for (const item of items) {
        (options.preserveStatisticsFor?.has(item.flavor_id) ? preserved : stmt).run({
          ...item,
          name_search_key: normalizeAtfSearchKey(item.name),
          vendor_name_search_key: normalizeAtfSearchKey(item.vendor_name),
          vendor_abbr_search_key: normalizeAtfSearchKey(item.vendor_abbr)
        });
      }
    });
    tx(rows);
  }

  setAtfCatalogCheckpoint(checkpoint: { finishedAt: string; maxFlavorId: number; totalCount: number }) {
    this.db.transaction(() => {
      this.setAtfSyncMeta("completed_max_id", String(checkpoint.maxFlavorId));
      this.setAtfSyncMeta("completed_count", String(checkpoint.totalCount));
      this.setAtfSyncMeta("online_completed_at", checkpoint.finishedAt);
    })();
  }

  setAtfSyncMeta(key: string, value: string) {
    this.db
      .prepare(
        `INSERT INTO atf_sync_meta(key, value) VALUES(?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      )
      .run(key, value);
  }

  getAtfSyncMeta(key: string): string | null {
    const row = this.db.prepare("SELECT value FROM atf_sync_meta WHERE key = ?").get(key) as
      | { value: string }
      | undefined;
    return row?.value ?? null;
  }

  getAtfCatalogCount(): number {
    return this.countRows("SELECT COUNT(*) AS count FROM atf_catalog");
  }

  listAtfCatalogVendors(): Array<{ vendor_name: string | null; vendor_abbr: string | null }> {
    return this.db
      .prepare(
        `SELECT DISTINCT vendor_name, vendor_abbr
         FROM atf_catalog
         WHERE trim(COALESCE(vendor_name, '')) <> ''
            OR trim(COALESCE(vendor_abbr, '')) <> ''`
      )
      .all() as Array<{ vendor_name: string | null; vendor_abbr: string | null }>;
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
    const dateFormat = query.granularity === "day" ? "%Y-%m-%d" : "%Y-%m";
    const reset = JSON.stringify(statisticsReset(this.getAppState(STATISTICS_RESET_KEY)));
    const parameters: Record<string, string> = { statisticsReset: reset };
    const activeBatch = (id: string) =>
      `${id} NOT IN (SELECT value FROM json_each(@statisticsReset, '$.batches'))`;
    const activeLedger = "id NOT IN (SELECT value FROM json_each(@statisticsReset, '$.ledger'))";
    if (query.fromDate) parameters.fromAt = statisticsDayBoundary(query.fromDate);
    parameters.toAt = statisticsDayBoundary(query.toDate ?? statisticsLocalDate(), true);
    const rangeWhere = (column: string) => {
      const predicates: string[] = [];
      if (parameters.fromAt) predicates.push(`datetime(${column}) >= datetime(@fromAt)`);
      if (parameters.toAt) predicates.push(`datetime(${column}) <= datetime(@toAt)`);
      return predicates.join(" AND ") || "1";
    };
    const componentBucket = `strftime('${dateFormat}', batch.mixed_at, 'localtime')`;

    type ConsumptionRow = {
      bucket: string;
      flavor_ml: number;
      nicotine_ml: number;
      pg_ml: number;
      vg_ml: number;
      vpg_ml: number;
      premix_ml: number;
      total_ml: number;
    };
    type CostRow = {
      bucket: string;
      currency: CurrencyCode;
      mixing_micros: number;
      known_component_count: number;
      unknown_component_count: number;
    };
    type PremixRow = {
      bucket: string;
      recipe_id: string;
      recipe_name: string;
      consumed_ml: number;
    };

    const consumptionRows = this.db
      .prepare(
        `SELECT ${componentBucket} AS bucket,
          SUM(CASE WHEN component.role != 'premix-stock'
                    AND component.item_kind_snapshot = 'Flavor'
                   THEN MAX(0, component.tracked_ml) ELSE 0 END) AS flavor_ml,
          SUM(CASE WHEN component.role != 'premix-stock'
                    AND component.item_kind_snapshot = 'Nicotine'
                   THEN MAX(0, component.tracked_ml) ELSE 0 END) AS nicotine_ml,
          SUM(CASE WHEN component.role != 'premix-stock'
                    AND component.item_kind_snapshot = 'PG'
                   THEN MAX(0, component.tracked_ml) ELSE 0 END) AS pg_ml,
          SUM(CASE WHEN component.role != 'premix-stock'
                    AND component.item_kind_snapshot = 'VG'
                   THEN MAX(0, component.tracked_ml) ELSE 0 END) AS vg_ml,
          SUM(CASE WHEN component.role != 'premix-stock'
                    AND component.item_kind_snapshot = 'Other'
                   THEN MAX(0, component.tracked_ml) ELSE 0 END) AS vpg_ml,
          SUM(CASE WHEN component.role = 'premix-stock'
                   THEN MAX(0, component.tracked_ml) ELSE 0 END) AS premix_ml,
          SUM(CASE WHEN component.role = 'premix-stock'
                     OR component.item_kind_snapshot IN ('Flavor', 'Nicotine', 'PG', 'VG', 'Other')
                   THEN MAX(0, component.tracked_ml) ELSE 0 END) AS total_ml
         FROM mix_batches AS batch
         JOIN mix_batch_components AS component ON component.batch_id = batch.id
         WHERE ${activeBatch("batch.id")} AND ${rangeWhere("batch.mixed_at")}
         GROUP BY bucket
         ORDER BY bucket`
      )
      .all(parameters) as ConsumptionRow[];

    const costRows = this.db
      .prepare(
        `SELECT ${componentBucket} AS bucket, component.currency,
          SUM(CASE WHEN component.cost_status = 'known' AND component.total_cost_micros IS NOT NULL
                   THEN component.total_cost_micros ELSE 0 END) AS mixing_micros,
          SUM(CASE WHEN component.cost_status = 'known' AND component.total_cost_micros IS NOT NULL
                   THEN 1 ELSE 0 END) AS known_component_count,
          SUM(CASE WHEN component.cost_status != 'known' OR component.total_cost_micros IS NULL
                   THEN 1 ELSE 0 END) AS unknown_component_count
         FROM mix_batches AS batch
         JOIN mix_batch_components AS component ON component.batch_id = batch.id
         WHERE component.role != 'premix-stock'
           AND component.amount_ml > 0
           AND ${activeBatch("batch.id")} AND ${rangeWhere("batch.mixed_at")}
         GROUP BY bucket, component.currency
         ORDER BY bucket, component.currency`
      )
      .all(parameters) as CostRow[];

    const premixRows = this.db
      .prepare(
        `SELECT bucket, recipe_id, recipe_name, SUM(consumed_ml) AS consumed_ml
         FROM (
           SELECT ${componentBucket} AS bucket,
             COALESCE(component.item_id, batch.recipe_id) AS recipe_id,
             component.item_name_snapshot AS recipe_name,
             MAX(0, component.tracked_ml) AS consumed_ml,
             julianday(batch.mixed_at) AS consumed_at
           FROM mix_batches AS batch
           JOIN mix_batch_components AS component ON component.batch_id = batch.id
           WHERE component.role = 'premix-stock'
             AND ${activeBatch("batch.id")} AND ${rangeWhere("batch.mixed_at")}
           UNION ALL
           SELECT strftime('${dateFormat}', created_at, 'localtime') AS bucket,
             item_id AS recipe_id,
             item_name_snapshot AS recipe_name,
             MAX(0, -delta_ml) AS consumed_ml,
             julianday(created_at) AS consumed_at
           FROM inventory_ledger
           WHERE source = 'premix:mix'
             AND event_type = 'consumption'
             AND batch_id IS NULL
             AND delta_ml < 0
             AND ${activeLedger} AND ${rangeWhere("created_at")}
         )
         GROUP BY bucket, recipe_id, recipe_name
         ORDER BY bucket, MAX(consumed_at), recipe_name COLLATE NOCASE, recipe_name, recipe_id`
      )
      .all(parameters) as PremixRow[];

    const createBucket = (key: string): StatisticsBucket => ({
      key,
      consumption: {
        flavorMl: 0,
        nicotineMl: 0,
        pgMl: 0,
        vgMl: 0,
        vpgMl: 0,
        premixMl: 0,
        totalMl: 0
      },
      premixes: [],
      costsByCurrency: {}
    });
    const buckets = new Map<string, StatisticsBucket>();
    const bucketFor = (key: string) => {
      const existing = buckets.get(key);
      if (existing) return existing;
      const created = createBucket(key);
      buckets.set(key, created);
      return created;
    };

    for (const row of consumptionRows) {
      const bucket = bucketFor(row.bucket);
      bucket.consumption.flavorMl = Number(row.flavor_ml) || 0;
      bucket.consumption.nicotineMl = Number(row.nicotine_ml) || 0;
      bucket.consumption.pgMl = Number(row.pg_ml) || 0;
      bucket.consumption.vgMl = Number(row.vg_ml) || 0;
      bucket.consumption.vpgMl = Number(row.vpg_ml) || 0;
      bucket.consumption.premixMl = Number(row.premix_ml) || 0;
      bucket.consumption.totalMl = Number(row.total_ml) || 0;
    }
    const baseUsage = this.db
      .prepare(
        `SELECT strftime('${dateFormat}', created_at, 'localtime') AS bucket, item_kind_snapshot AS kind, SUM(-delta_ml) AS ml
       FROM inventory_ledger WHERE ${baseConsumptionLedger} AND ${activeLedger} AND ${rangeWhere("created_at")}
       GROUP BY bucket, kind`
      )
      .all(parameters) as { bucket: string; kind: IngredientRow["kind"]; ml: number }[];
    const usageField = {
      Flavor: "flavorMl",
      Nicotine: "nicotineMl",
      PG: "pgMl",
      VG: "vgMl",
      Other: "vpgMl"
    } as const;
    for (const row of baseUsage) {
      const field = usageField[row.kind];
      if (!field) continue;
      const consumption = bucketFor(row.bucket).consumption;
      consumption[field] += row.ml;
      consumption.totalMl += row.ml;
    }
    for (const row of premixRows) {
      bucketFor(row.bucket).premixes.push({
        recipeId: String(row.recipe_id ?? "").trim(),
        recipeName: String(row.recipe_name ?? "").trim() || String(row.recipe_id ?? "").trim(),
        ml: Number(row.consumed_ml) || 0
      });
    }
    for (const bucket of buckets.values()) {
      const completePremixMl = bucket.premixes.reduce((total, premix) => total + premix.ml, 0);
      const legacyDifferenceMl = Math.max(0, completePremixMl - bucket.consumption.premixMl);
      bucket.consumption.premixMl = completePremixMl;
      bucket.consumption.totalMl += legacyDifferenceMl;
    }
    for (const row of costRows) {
      bucketFor(row.bucket).costsByCurrency[row.currency] = {
        mixingMicros: Number(row.mixing_micros) || 0,
        knownComponentCount: Number(row.known_component_count) || 0,
        unknownComponentCount: Number(row.unknown_component_count) || 0
      };
    }

    type MetadataRow = {
      batch_count: number;
      component_count: number;
      legacy_premix_count: number;
      has_unknown_cost: number;
    };
    const metadata = this.db
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM mix_batches WHERE ${activeBatch("id")} AND ${rangeWhere("mixed_at")}) AS batch_count,
          (SELECT COUNT(*)
             FROM mix_batch_components AS component
             JOIN mix_batches AS batch ON batch.id = component.batch_id
            WHERE ${activeBatch("batch.id")} AND ${rangeWhere("batch.mixed_at")}) AS component_count,
          (SELECT COUNT(*)
             FROM inventory_ledger
            WHERE source = 'premix:mix'
              AND event_type = 'consumption'
              AND batch_id IS NULL
              AND delta_ml < 0
              AND ${activeLedger} AND ${rangeWhere("created_at")}) AS legacy_premix_count,
          (SELECT EXISTS(
             SELECT 1
             FROM mix_batch_components AS component
             JOIN mix_batches AS batch ON batch.id = component.batch_id
             WHERE component.role != 'premix-stock'
               AND component.amount_ml > 0
               AND (component.cost_status != 'known' OR component.total_cost_micros IS NULL)
               AND ${activeBatch("batch.id")} AND ${rangeWhere("batch.mixed_at")}
           )) AS has_unknown_cost`
      )
      .get(parameters) as MetadataRow;
    const bounds = this.db
      .prepare(
        `SELECT datetime(MIN(at), 'localtime') AS min_at
         FROM (
           SELECT MIN(datetime(mixed_at)) AS at FROM mix_batches WHERE ${activeBatch("id")}
           UNION ALL
           SELECT MIN(datetime(created_at)) AS at FROM inventory_ledger
           WHERE ((event_type = 'purchase' AND delta_ml > 0) OR (${baseConsumptionLedger})) AND ${activeLedger}
           UNION ALL
           SELECT MIN(datetime(created_at)) AS at
           FROM inventory_ledger
           WHERE source = 'premix:mix'
             AND event_type = 'consumption'
             AND batch_id IS NULL
             AND delta_ml < 0 AND ${activeLedger}
         )`
      )
      .get({ statisticsReset: reset }) as { min_at: string | null };
    const today = statisticsLocalDate();
    let createdDate: string | null = null;
    try {
      const createdAt: unknown = JSON.parse(this.getAppState("database_created_at_v1") ?? "null");
      if (typeof createdAt === "string" && Number.isFinite(Date.parse(createdAt))) {
        const candidate = statisticsLocalDate(Date.parse(createdAt));
        if (isStatisticsDate(candidate) && candidate <= today) createdDate = candidate;
      }
    } catch {
      // Legacy profiles have no creation record. Their earliest history remains the start boundary.
    }
    const historyDate = bounds.min_at ? String(bounds.min_at).slice(0, 10) : null;
    const minDate = [createdDate, historyDate, today]
      .filter((value): value is string => value !== null)
      .sort()[0]!;

    return {
      buckets: Array.from(buckets.values()).sort((left, right) => left.key.localeCompare(right.key)),
      minDate,
      maxDate: today,
      hasUnknownCostData: Boolean(metadata.has_unknown_cost),
      complete: true,
      sourceRows: {
        mixBatches: Number(metadata.batch_count) || 0,
        mixComponents: Number(metadata.component_count) || 0,
        legacyPremixEvents: Number(metadata.legacy_premix_count) || 0
      }
    };
  }

  listShoppingList(): ShoppingListRow[] {
    return this.db
      .prepare(
        "SELECT * FROM shopping_list ORDER BY datetime(COALESCE(updated_at, created_at)) DESC, name COLLATE NOCASE"
      )
      .all() as ShoppingListRow[];
  }

  getShoppingListItem(id: string): ShoppingListRow | null {
    const row = this.db.prepare("SELECT * FROM shopping_list WHERE id = ?").get(id) as
      | ShoppingListRow
      | undefined;
    return row ?? null;
  }

  getLinkedShoppingLocation(ingredient: Pick<IngredientRow, "id" | "name" | "manufacturer">) {
    const matches = this.db
      .prepare(
        `SELECT DISTINCT storage_container_id, storage_position FROM shopping_list
        WHERE name = ? COLLATE NOCASE AND manufacturer = ? COLLATE NOCASE
        AND linked_ingredient_id = ? AND storage_container_id IS NOT NULL LIMIT 2`
      )
      .all(ingredient.name, ingredient.manufacturer, ingredient.id) as {
      storage_container_id: string;
      storage_position: string | null;
    }[];
    return matches.length === 1 ? matches[0] : undefined;
  }

  findShoppingListItem(identity: Pick<ShoppingListRow, "name" | "manufacturer">): ShoppingListRow | null {
    return this.listShoppingList().find((row) => shoppingIdentityMatches(row, identity)) ?? null;
  }

  findShoppingIngredient(identity: Pick<ShoppingListRow, "name" | "manufacturer">): IngredientRow | null {
    const rows = this.db.prepare("SELECT id, name, manufacturer FROM ingredients").all() as Pick<
      IngredientRow,
      "id" | "name" | "manufacturer"
    >[];
    const matches = rows.filter((row) => shoppingIdentityMatches(row, identity));
    if (matches.length > 1) throw new Error("Shopping list: ingredient identity is ambiguous.");
    return matches[0] ? this.getIngredient(matches[0].id) : null;
  }

  requireShoppingRevision(id: string, expectedRevision: number): ShoppingListRow {
    const current = this.getShoppingListItem(id);
    if (!current) {
      throw new ShoppingRestockConflictError("shopping-entry-not-found", "Shopping list: entry not found.");
    }
    if (current.row_revision !== expectedRevision) {
      throw new ShoppingRestockConflictError(
        "shopping-entry-stale",
        "Shopping list: entry changed. Please refresh and retry."
      );
    }
    return current;
  }

  upsertShoppingListItems(rows: ShoppingListRow[], syncLinkedIngredientShopUrl = false) {
    if (!Array.isArray(rows) || rows.length === 0) return;
    const columns = [
      "id",
      "name",
      "manufacturer",
      "linked_ingredient_id",
      "atf_flavor_id",
      "atf_slug",
      "shop_url",
      "stock_ml",
      "storage_container_id",
      "storage_position",
      "ingredient_snapshot_json",
      "created_at",
      "updated_at"
    ] as const;
    const stmt = this.db.prepare(
      this.buildUpsertSql({
        table: "shopping_list",
        columns,
        conflictKey: "id",
        insertValueByColumn: {
          created_at: "COALESCE(@created_at, CURRENT_TIMESTAMP)",
          updated_at: "COALESCE(@updated_at, CURRENT_TIMESTAMP)"
        },
        updateValueByColumn: {
          updated_at: "CURRENT_TIMESTAMP"
        },
        skipUpdateColumns: ["created_at"]
      })
    );
    const syncIngredientMetadata = syncLinkedIngredientShopUrl
      ? this.db.prepare(
          `UPDATE ingredients
           SET shop_url = @shop_url,
               storage_container_id = @storage_container_id,
               storage_position = @storage_position
           WHERE id = @linked_ingredient_id
             AND (shop_url IS NOT @shop_url OR storage_container_id IS NOT @storage_container_id
                  OR storage_position IS NOT @storage_position)`
        )
      : null;
    const tx = this.db.transaction((items: ShoppingListRow[]) => {
      for (const item of items) {
        const storageAssignment = normalizeStorageAssignment(
          item.storage_container_id,
          item.storage_position
        );
        const normalizedItem = {
          ...item,
          ...storageAssignment
        };
        stmt.run(normalizedItem);
        const linkedIngredientId = String(normalizedItem.linked_ingredient_id ?? "").trim();
        const linked = linkedIngredientId ? this.getIngredient(linkedIngredientId) : null;
        if (syncIngredientMetadata && linked && shoppingIdentityMatches(normalizedItem, linked)) {
          syncIngredientMetadata.run(normalizedItem);
        }
      }
    });
    tx(rows);
  }

  deleteShoppingListItem(id: string): number {
    const info = this.db.prepare("DELETE FROM shopping_list WHERE id = ?").run(id);
    return info.changes;
  }

  restockShoppingListItem(command: ShoppingRestockCommand): ShoppingRestockResult {
    return this.runIdempotentMutation("shopping-restock", command.operationId, command, () => {
      if (this.packageManagementEnabled())
        throw new Error("Use package intake while package management is active.");
      const deltaMl = roundTo(command.deltaMl, 3);
      if (!Number.isFinite(deltaMl) || deltaMl === 0)
        throw new Error("Shopping list: stock adjustment must be nonzero.");
      const current = this.requireShoppingRevision(command.id, command.expectedRevision);
      const resolved = resolveShoppingIngredient(this, current, command.preserveIngredientPrice);
      if (deltaMl < 0 && !resolved.existing) throw new Error("Shopping list: no existing stock to reduce.");
      const ingredient = deltaMl < 0 ? resolved.existing! : resolved.ingredient;
      const stockMl = roundTo(Math.max(0, (ingredient.stock_ml ?? 0) + deltaMl), 3);
      if (!Number.isFinite(stockMl) || (deltaMl > 0 && stockMl <= (ingredient.stock_ml ?? 0))) {
        throw new Error("Shopping list: stock adjustment does not add a representable amount.");
      }
      this.upsertIngredients([{ ...ingredient, stock_ml: stockMl }], "shopping:restock", command.currency);
      if (deltaMl > 0 && this.deleteShoppingListItem(current.id) !== 1) {
        throw new ShoppingRestockConflictError(
          "shopping-entry-stale",
          "Shopping list: entry changed before restock was committed."
        );
      }
      return {
        shoppingId: current.id,
        ingredientId: ingredient.id,
        createdIngredient: resolved.createdIngredient,
        stockMl
      };
    });
  }

  private appendIngredientPackages(
    ingredientId: string,
    packages: IngredientPackageInput[],
    source: string,
    currency: CurrencyCode
  ) {
    const before = this.getIngredient(ingredientId);
    if (!before) throw new Error("Ingredient not found.");
    if (this.listIngredientPackages(ingredientId).length + packages.length > 10_000)
      throw new Error("Too many ingredient packages.");
    for (const entry of packages) {
      if (
        entry.storage_container_id &&
        !this.db.prepare("SELECT 1 FROM storage_containers WHERE id = ?").get(entry.storage_container_id)
      ) {
        throw new Error("Storage container not found.");
      }
    }
    const insert = this.db.prepare(`INSERT INTO ingredient_packages (
      id, ingredient_id, label, capacity_ml, remaining_ml, storage_container_id, storage_position, sort_order
    ) VALUES (@id, @ingredient_id, @label, @capacity_ml, @remaining_ml, @storage_container_id, @storage_position, @sort_order)`);
    let nextPosition = nextPackagePosition(this.db, "ingredient", ingredientId);
    for (const entry of packages)
      insert.run({ ...entry, ingredient_id: ingredientId, sort_order: nextPosition++ });
    const addedMl = roundTo(
      packages.reduce((total, entry) => total + entry.remaining_ml, 0),
      6
    );
    this.db
      .prepare(
        `UPDATE ingredients SET stock_ml = ROUND(COALESCE(stock_ml, 0) + ?, 6),
      package_inventory_revision = package_inventory_revision + 1 WHERE id = ?`
      )
      .run(addedMl, ingredientId);
    const beforeMl = this.normalizeStockMl(before.stock_ml) ?? 0;
    this.recordStockEvent({
      itemType: "ingredient",
      itemId: ingredientId,
      source,
      beforeMl,
      afterMl: beforeMl + addedMl,
      ledger: source === "shopping:package-intake" ? { currency, eventType: "purchase" } : undefined
    });
  }

  completeShoppingPackageIntake(command: ShoppingPackageIntakeCommand): ShoppingPackageIntakeResult {
    const { items, currency } = command;
    if (!Array.isArray(items) || items.length === 0 || items.length > 10_000) {
      throw new Error("Package intake is empty or too large.");
    }
    const normalized = items.map((item) => ({
      ...item,
      shoppingId: String(item?.shoppingId ?? "").trim(),
      packages: item.packages.map(normalizePackageInput)
    }));
    const shoppingIds = new Set(normalized.map((item) => item.shoppingId));
    const packageIds = new Set(normalized.flatMap((item) => item.packages.map((entry) => entry.id)));
    const totalPackageCount = normalized.reduce((total, item) => total + item.packages.length, 0);
    if (
      shoppingIds.size !== normalized.length ||
      totalPackageCount > 10_000 ||
      packageIds.size !== totalPackageCount ||
      normalized.some(
        (item) =>
          !item.shoppingId ||
          !Number.isSafeInteger(item.expectedRevision) ||
          item.expectedRevision < 0 ||
          item.packages.length === 0
      )
    ) {
      throw new Error("Package intake contains invalid or duplicate entries.");
    }
    return this.runIdempotentMutation(
      "shopping-package-intake",
      command.operationId,
      command,
      (): ShoppingPackageIntakeResult => {
        if (!this.packageManagementEnabled()) {
          throw new Error("Package management is disabled.");
        }
        const results: ShoppingPackageIntakeResult = {
          processedShoppingIds: [],
          skippedShoppingIds: [],
          ingredientIds: [],
          createdIngredientIds: [],
          packageCount: 0
        };
        for (const item of normalized) {
          const shopping = this.requireShoppingRevision(item.shoppingId, item.expectedRevision);
          const incomingMl = roundTo(
            item.packages.reduce((total, entry) => total + entry.remaining_ml, 0),
            6
          );
          if (incomingMl <= 0.0005) {
            results.skippedShoppingIds.push(item.shoppingId);
            continue;
          }
          const resolved = resolveShoppingIngredient(this, shopping, item.preserveIngredientPrice);
          const ingredientId = resolved.ingredient.id;
          this.upsertIngredients([resolved.ingredient], "shopping:package-intake", currency);
          this.appendIngredientPackages(ingredientId, item.packages, "shopping:package-intake", currency);
          if (this.deleteShoppingListItem(item.shoppingId) !== 1) {
            throw new ShoppingRestockConflictError(
              "shopping-entry-stale",
              "Shopping list: entry changed before package intake was committed."
            );
          }
          results.processedShoppingIds.push(item.shoppingId);
          results.ingredientIds.push(ingredientId);
          if (resolved.createdIngredient) results.createdIngredientIds.push(ingredientId);
          results.packageCount += item.packages.length;
        }
        return results;
      }
    );
  }

  clearShoppingList(): number {
    const info = this.db.prepare("DELETE FROM shopping_list").run();
    return info.changes;
  }

  listRecipes(): RecipeRow[] {
    return this.db
      .prepare(
        `SELECT ${this.recipeProjection()}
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
    const rawRecipe = this.db
      .prepare(`SELECT ${this.recipeProjection()} FROM recipes WHERE id = ?`)
      .get(id) as RecipeRow | undefined;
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
      this.buildUpsertSql({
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
      if (this.recipePackageManagementEnabled()) {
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
          ? this.normalizeStockMl(existing.premix_stock_ml)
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
          ? this.normalizeStockMl(recipeToSave.premix_stock_ml)
          : null;
      if (Number(recipeToSave.is_premix) === 1 && !this.recipePackageManagementEnabled()) {
        this.premixProfiles.changeQuantity(
          recipeToSave.id,
          "",
          beforeMl ?? 0,
          afterMl ?? 0,
          productionProfile ??
            (Number(afterMl) > Number(beforeMl) ? this.currentPremixProfile(recipeToSave.id) : null)
        );
      }
      this.recordStockEvent({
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
          this.recordStockEvent({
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
          this.recordStockEvent({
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
        if (this.recipePackageManagementEnabled()) {
          this.recordStockEvent({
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
        this.recordStockEvent({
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
      this.recordStockEvent({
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
        this.recordStockEvent({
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
    if (this.recipePackageManagementEnabled() && (hasStockDelta || hasStorage)) {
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
      if (hasCategories) this.validateBulkCategories(categoriesCsv);
      let changed = 0;
      for (const row of rows) {
        if (hasStockDelta && row.premix_stock_unit !== "physical-ml") {
          throw new Error(encodeUserError({ code: "MIX_LEGACY_STOCK_REVIEW" }));
        }
        const storage = hasStorage ? storageAssignments.get(row.id) : null;
        const beforeMl = this.normalizeStockMl(row.premix_stock_ml);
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
          this.recordStockEvent({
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

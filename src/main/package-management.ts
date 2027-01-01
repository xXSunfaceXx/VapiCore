import {
  packageTables,
  replacementPackagePositions,
  writePackageOrder,
  type PackageKind
} from "./package-order";
import type Database from "./sqlite-driver";
import { detachRemovedPackages } from "./production-batches";
import type { LiquidInventoryStore } from "./liquid-inventory-store";
import { randomUUID } from "crypto";
import type {
  IngredientPackageInput,
  IngredientPackageRow,
  IngredientPackagesSnapshot,
  PremixStockUnit,
  PackageManagementStatus,
  RecipePackageInput,
  RecipePackageManagementStatus,
  RecipePackageRow,
  RecipePackagesSnapshot
} from "../shared/types";
import { roundTo } from "../shared/utils/math";
import { encodeUserError } from "../shared/user-error";
import {
  combinePremixProfiles,
  type PremixInventoryStore,
  type PremixInventoryProfile
} from "./premix-inventory-profile";
import { normalizeStockMl, recordStockEvent } from "./stock-events";
import { normalizePackageInput, normalizeRecipePackageInput } from "./package-input";
import type { VapiDB } from "./db";

type PackageOwners = Pick<VapiDB, "getIngredient" | "getRecipeWithLines">;

// Owner reads use the same connection and observe the current transaction.
export class PackageManagement {
  constructor(
    private readonly db: Database.Database,
    private readonly owner: PackageOwners,
    private readonly liquidInventory: LiquidInventoryStore,
    private readonly premixProfiles: PremixInventoryStore,
    private readonly currentPremixProfile: (recipeId: string) => PremixInventoryProfile | null
  ) {}

  packageManagementEnabled(): boolean {
    const row = this.db
      .prepare("SELECT package_management_enabled FROM inventory_config WHERE id = 1")
      .get() as { package_management_enabled: number } | undefined;
    return Number(row?.package_management_enabled ?? 0) === 1;
  }

  recipePackageManagementEnabled(): boolean {
    const row = this.db
      .prepare("SELECT recipe_package_management_enabled FROM inventory_config WHERE id = 1")
      .get() as { recipe_package_management_enabled: number } | undefined;
    return Number(row?.recipe_package_management_enabled ?? 0) === 1;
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
      detachRemovedPackages(this.db, "ingredients");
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
    const ingredient = this.owner.getIngredient(ingredientIdRaw);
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
      detachRemovedPackages(this.db, "ingredients", ingredientId);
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
      recordStockEvent(this.db, {
        itemType: "ingredient",
        itemId: ingredientId,
        source: "packages:manage",
        beforeMl: normalizeStockMl(current.stock_ml),
        afterMl: totalMl
      });
    });
    tx.immediate();
    const snapshot = this.getIngredientPackagesSnapshot(ingredientId);
    if (!snapshot) throw new Error("Ingredient package update could not be loaded.");
    return snapshot;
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
          const primaryMl = normalizeStockMl(recipe.premix_stock_ml) ?? 0;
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
            Number(recipe.is_premix) === 1 ? (normalizeStockMl(recipe.finished_stock_ml) ?? 0) : 0;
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
      detachRemovedPackages(this.db, "premixes");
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
    const detail = this.owner.getRecipeWithLines(String(recipeIdRaw ?? "").trim());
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
      detachRemovedPackages(this.db, "premixes", recipeId);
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
      recordStockEvent(this.db, {
        itemType: "recipe",
        itemId: recipeId,
        source: "recipe-packages:manage",
        beforeMl: normalizeStockMl(current.premix_stock_ml),
        afterMl: primaryMl
      });
      if (Number(current.is_premix) === 1) {
        recordStockEvent(this.db, {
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
}

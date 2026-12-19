import { nextPackagePosition } from "./package-order";
import type Database from "./sqlite-driver";
import type {
  CurrencyCode,
  IngredientPackageInput,
  IngredientRow,
  ShoppingListRow,
  ShoppingPackageIntakeCommand,
  ShoppingPackageIntakeResult,
  ShoppingRestockCommand,
  ShoppingRestockResult
} from "../shared/types";
import { roundTo } from "../shared/utils/math";
import { type resolveShoppingIngredient, shoppingIdentityMatches } from "./shopping-ingredient";
import { normalizeStockMl, recordStockEvent } from "./stock-events";
import { normalizeStorageAssignment, normalizePackageInput } from "./package-input";
import { buildUpsertSql } from "./inventory-sql";
import type { VapiDB } from "./db";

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

type ShoppingInventory = Pick<
  VapiDB,
  | "listShoppingList"
  | "getIngredient"
  | "getShoppingListItem"
  | "runIdempotentMutation"
  | "requireShoppingRevision"
  | "upsertIngredients"
  | "deleteShoppingListItem"
  | "listIngredientPackages"
>;

export class ShoppingListRepository {
  constructor(
    private readonly db: Database.Database,
    private readonly inventory: ShoppingInventory,
    private readonly packageManagementEnabled: () => boolean,
    private readonly resolveIngredient: (
      row: ShoppingListRow,
      preservePrice?: boolean
    ) => ReturnType<typeof resolveShoppingIngredient>
  ) {}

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
    return this.inventory.listShoppingList().find((row) => shoppingIdentityMatches(row, identity)) ?? null;
  }

  findShoppingIngredient(identity: Pick<ShoppingListRow, "name" | "manufacturer">): IngredientRow | null {
    const rows = this.db.prepare("SELECT id, name, manufacturer FROM ingredients").all() as Pick<
      IngredientRow,
      "id" | "name" | "manufacturer"
    >[];
    const matches = rows.filter((row) => shoppingIdentityMatches(row, identity));
    if (matches.length > 1) throw new Error("Shopping list: ingredient identity is ambiguous.");
    return matches[0] ? this.inventory.getIngredient(matches[0].id) : null;
  }

  requireShoppingRevision(id: string, expectedRevision: number): ShoppingListRow {
    const current = this.inventory.getShoppingListItem(id);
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
      buildUpsertSql({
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
        const linked = linkedIngredientId ? this.inventory.getIngredient(linkedIngredientId) : null;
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
    return this.inventory.runIdempotentMutation("shopping-restock", command.operationId, command, () => {
      if (this.packageManagementEnabled())
        throw new Error("Use package intake while package management is active.");
      const deltaMl = roundTo(command.deltaMl, 3);
      if (!Number.isFinite(deltaMl) || deltaMl === 0)
        throw new Error("Shopping list: stock adjustment must be nonzero.");
      const current = this.inventory.requireShoppingRevision(command.id, command.expectedRevision);
      const resolved = this.resolveIngredient(current, command.preserveIngredientPrice);
      if (deltaMl < 0 && !resolved.existing) throw new Error("Shopping list: no existing stock to reduce.");
      const ingredient = deltaMl < 0 ? resolved.existing! : resolved.ingredient;
      const stockMl = roundTo(Math.max(0, (ingredient.stock_ml ?? 0) + deltaMl), 3);
      if (!Number.isFinite(stockMl) || (deltaMl > 0 && stockMl <= (ingredient.stock_ml ?? 0))) {
        throw new Error("Shopping list: stock adjustment does not add a representable amount.");
      }
      this.inventory.upsertIngredients(
        [{ ...ingredient, stock_ml: stockMl }],
        "shopping:restock",
        command.currency
      );
      if (deltaMl > 0 && this.inventory.deleteShoppingListItem(current.id) !== 1) {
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
    const before = this.inventory.getIngredient(ingredientId);
    if (!before) throw new Error("Ingredient not found.");
    if (this.inventory.listIngredientPackages(ingredientId).length + packages.length > 10_000)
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
    const beforeMl = normalizeStockMl(before.stock_ml) ?? 0;
    recordStockEvent(this.db, {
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
    return this.inventory.runIdempotentMutation(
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
          const shopping = this.inventory.requireShoppingRevision(item.shoppingId, item.expectedRevision);
          const incomingMl = roundTo(
            item.packages.reduce((total, entry) => total + entry.remaining_ml, 0),
            6
          );
          if (incomingMl <= 0.0005) {
            results.skippedShoppingIds.push(item.shoppingId);
            continue;
          }
          const resolved = this.resolveIngredient(shopping, item.preserveIngredientPrice);
          const ingredientId = resolved.ingredient.id;
          this.inventory.upsertIngredients([resolved.ingredient], "shopping:package-intake", currency);
          this.appendIngredientPackages(ingredientId, item.packages, "shopping:package-intake", currency);
          if (this.inventory.deleteShoppingListItem(item.shoppingId) !== 1) {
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
}

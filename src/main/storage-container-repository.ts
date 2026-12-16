import type Database from "better-sqlite3-multiple-ciphers";
import type { StorageEdit } from "../shared/application/storage-contract";
import type { StorageContainerRow } from "../shared/types";

const textColorPrefix = "storage-text-color:";

/** Storage operations share the owning VapiDB connection and its transaction. */
export class StorageContainerRepository {
  constructor(private readonly db: Database.Database) {}

  listStorageContainers(order: "code" | "insertion" = "code"): StorageContainerRow[] {
    return this.select(undefined, order);
  }

  private select(id?: string, order: "code" | "insertion" = "code"): StorageContainerRow[] {
    return this.db
      .prepare(
        `SELECT container.id,
                container.name,
                upper(container.code) AS code,
                upper(container.color) AS color,
                CASE WHEN json_valid(preference.value_json)
                  THEN json_extract(preference.value_json, '$') END AS text_color,
                (SELECT COUNT(DISTINCT ingredient_id)
                 FROM (
                   SELECT id AS ingredient_id FROM ingredients WHERE storage_container_id = container.id
                     AND NOT EXISTS (SELECT 1 FROM ingredient_packages WHERE ingredient_id = ingredients.id)
                   UNION ALL
                   SELECT ingredient_id FROM ingredient_packages WHERE storage_container_id = container.id
                )) AS ingredient_count,
                (SELECT COUNT(*) FROM shopping_list WHERE storage_container_id = container.id) AS shopping_count,
                (SELECT COUNT(DISTINCT recipe_id)
                 FROM (
                   SELECT id AS recipe_id FROM recipes WHERE storage_container_id = container.id
                   UNION ALL
                   SELECT recipe_id FROM recipe_packages WHERE storage_container_id = container.id
                 )) AS recipe_count,
                (SELECT COUNT(DISTINCT liquid_id) FROM (
                  SELECT id AS liquid_id FROM liquids WHERE storage_container_id = container.id
                  UNION ALL
                  SELECT liquid_id FROM liquid_packages WHERE storage_container_id = container.id
                )) AS liquid_count,
                container.created_at,
                container.updated_at
         FROM storage_containers AS container
         LEFT JOIN app_state AS preference ON preference.key = '${textColorPrefix}' || container.id
         ${id === undefined ? "" : "WHERE container.id = ?"}
         ORDER BY ${order === "insertion" ? "container.rowid" : "container.code COLLATE NOCASE, container.name COLLATE NOCASE"}`
      )
      .all(...(id === undefined ? [] : [id])) as StorageContainerRow[];
  }

  upsertStorageContainer(input: StorageEdit): StorageContainerRow {
    const row = {
      id: String(input.id ?? "").trim(),
      name: String(input.name ?? "").trim(),
      code: String(input.code ?? "")
        .trim()
        .toUpperCase(),
      color: String(input.color ?? "")
        .trim()
        .toUpperCase()
    };
    if (!row.id || row.name.length < 1 || row.name.length > 24) {
      throw new Error("Storage container name is invalid.");
    }
    if (!/^[A-Z0-9]{1,3}$/.test(row.code)) {
      throw new Error("Storage container code is invalid.");
    }
    const textColor = input.text_color?.trim().toUpperCase();
    if (!/^#[0-9A-F]{6}$/.test(row.color) || (textColor !== undefined && !/^#[0-9A-F]{6}$/.test(textColor))) {
      throw new Error("Storage container color is invalid.");
    }
    const save = this.db.prepare(
      `INSERT INTO storage_containers (id, name, code, color)
       VALUES (@id, @name, @code, @color)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         code = excluded.code,
         color = excluded.color,
         updated_at = CURRENT_TIMESTAMP`
    );
    return this.db
      .transaction(() => {
        save.run(row);
        // Older callers omit the preference. Only an explicit null restores automatic contrast.
        if (textColor !== undefined) {
          this.db
            .prepare(
              `INSERT INTO app_state (key, value_json) VALUES (?, ?)
               ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = CURRENT_TIMESTAMP`
            )
            .run(textColorPrefix + row.id, JSON.stringify(textColor));
        } else if (input.text_color === null) this.clearTextColor(row.id);
        const saved = this.select(row.id)[0];
        if (!saved) throw new Error("Storage container could not be saved.");
        return saved;
      })
      .immediate();
  }

  private clearTextColor(id: string) {
    this.db.prepare("DELETE FROM app_state WHERE key = ?").run(textColorPrefix + id);
  }

  deleteStorageContainer(idRaw: string): number {
    const id = String(idRaw ?? "").trim();
    if (!id) return 0;
    const selectShoppingRows = this.db.prepare(
      `SELECT id, storage_container_id, storage_position, ingredient_snapshot_json FROM shopping_list
       WHERE storage_container_id = ? OR CASE WHEN json_valid(ingredient_snapshot_json)
         THEN json_extract(ingredient_snapshot_json, '$.storage_container_id') END = ?`
    );
    const clearIngredientAssignments = this.db.prepare(
      "UPDATE ingredients SET storage_container_id = NULL, storage_position = NULL WHERE storage_container_id = ?"
    );
    const clearShoppingAssignment = this.db.prepare(
      `UPDATE shopping_list
       SET storage_container_id = ?,
           storage_position = ?,
           ingredient_snapshot_json = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    );
    const clearPackageAssignments = this.db.prepare(
      `UPDATE ingredient_packages
       SET storage_container_id = NULL,
           storage_position = NULL,
           updated_at = CURRENT_TIMESTAMP
       WHERE storage_container_id = ?`
    );
    const clearRecipeAssignments = this.db.prepare(
      "UPDATE recipes SET storage_container_id = NULL, storage_position = NULL WHERE storage_container_id = ?"
    );
    const clearRecipePackageAssignments = this.db.prepare(
      `UPDATE recipe_packages
       SET storage_container_id = NULL,
           storage_position = NULL,
           updated_at = CURRENT_TIMESTAMP
       WHERE storage_container_id = ?`
    );
    const deleteContainer = this.db.prepare("DELETE FROM storage_containers WHERE id = ?");
    const transaction = this.db.transaction(() => {
      const shoppingRows = selectShoppingRows.all(id, id) as Array<{
        id: string;
        storage_container_id: string | null;
        storage_position: string | null;
        ingredient_snapshot_json: string;
      }>;
      clearIngredientAssignments.run(id);
      clearPackageAssignments.run(id);
      clearRecipeAssignments.run(id);
      clearRecipePackageAssignments.run(id);
      for (const row of shoppingRows) {
        const containerId = row.storage_container_id === id ? null : row.storage_container_id;
        const position = containerId ? row.storage_position : null;
        let snapshotJson = row.ingredient_snapshot_json;
        try {
          const parsed = JSON.parse(snapshotJson) as unknown;
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            snapshotJson = JSON.stringify({
              ...parsed,
              storage_container_id: containerId,
              storage_position: position
            });
          }
        } catch {
          snapshotJson = row.ingredient_snapshot_json;
        }
        clearShoppingAssignment.run(containerId, position, snapshotJson, row.id);
      }
      const deleted = deleteContainer.run(id).changes;
      if (deleted) this.clearTextColor(id);
      return deleted;
    });
    return transaction.immediate();
  }
}

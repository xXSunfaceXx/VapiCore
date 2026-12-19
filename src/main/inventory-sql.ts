import { packageStorageProjection } from "./package-storage-projection";

export function ingredientProjection(alias = "ingredients") {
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

export function recipeProjection(alias = "recipes") {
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

export function buildUpsertSql(config: {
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

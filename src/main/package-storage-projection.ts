import type { StorageAssignment } from "../shared/storage-location";

export const packageStorageProjection = (
  table: "ingredient_packages" | "recipe_packages" | "liquid_packages",
  owner: "ingredient_id" | "recipe_id" | "liquid_id",
  parent: string,
  condition = ""
) => `(SELECT json_group_array(json_object(
    'storage_container_id', storage_container_id, 'storage_position', storage_position))
  FROM (SELECT storage_container_id, storage_position FROM ${table}
    WHERE ${owner} = ${parent} AND storage_container_id IS NOT NULL ${condition}
    ORDER BY (remaining_ml > 0) DESC, sort_order, julianday(created_at), id)) AS package_storage_locations`;

export const decodePackageStorage = <Row extends object>(
  row: Row
): Row & { package_storage_locations: StorageAssignment[] } => {
  const raw = (row as { package_storage_locations?: unknown }).package_storage_locations;
  return {
    ...row,
    package_storage_locations: typeof raw === "string" ? (JSON.parse(raw) as StorageAssignment[]) : []
  };
};

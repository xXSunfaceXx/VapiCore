import { z } from "zod";

export const storageAssignmentSchema = z.object({
  storage_container_id: z.string().trim().min(1).max(128),
  storage_position: z.string().max(6).nullable()
});
export type StorageAssignment = z.infer<typeof storageAssignmentSchema>;

type StoredLocation = {
  storage_container_id?: string | null;
  storage_position?: string | null;
  effective_storage_container_id?: string | null;
  effective_storage_position?: string | null;
  package_management_enabled?: number;
  package_count?: number;
  recipe_package_management_enabled?: number;
  package_storage_locations?: StorageAssignment[];
};

const usesPackageLocations = (row: StoredLocation) =>
  (row.package_management_enabled === 1 && row.package_count !== 0) ||
  row.recipe_package_management_enabled === 1;

export const resolveStorageLocations = (row: StoredLocation): StorageAssignment[] => {
  const managed = usesPackageLocations(row);
  if (managed && row.package_storage_locations) return row.package_storage_locations;
  const assignment = resolveStorageAssignment(row);
  return assignment.storage_container_id
    ? [{ ...assignment, storage_container_id: assignment.storage_container_id }]
    : [];
};

export const resolveStorageAssignment = (row: StoredLocation) => {
  const managed = usesPackageLocations(row);
  const containerId = (managed ? row.effective_storage_container_id : row.storage_container_id) ?? null;
  return {
    storage_container_id: containerId,
    storage_position: containerId
      ? ((managed ? row.effective_storage_position : row.storage_position) ?? null)
      : null
  };
};

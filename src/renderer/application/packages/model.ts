import {
  packageEntrySchema,
  type PackageEntry,
  type PackageContext
} from "../../../shared/application/packages-contract";
import { roundTo } from "../../../shared/utils/math";
import { parseBulkDecimal } from "../metadata/model";
export type PackageDraft = PackageEntry & {
  capacityInput: string;
  remainingInput: string;
  persisted: boolean;
};
export const packageDraft = (entry: PackageEntry, persisted = true): PackageDraft => ({
  ...entry,
  capacityInput: String(entry.capacity_ml),
  remainingInput: String(entry.remaining_ml),
  persisted
});
export const packageValues = (row: PackageDraft) =>
  packageEntrySchema.safeParse({
    id: row.id,
    label: row.label.trim().replace(/\s+/g, " "),
    capacity_ml: amount(row.capacityInput),
    remaining_ml: amount(row.remainingInput),
    storage_container_id: row.storage_container_id,
    storage_position: row.storage_container_id ? row.storage_position?.trim().toUpperCase() || null : null
  });
const amount = (raw: string) => {
  const value = parseBulkDecimal(raw);
  return value === null ? NaN : roundTo(value, 6);
};
export const packageSignature = (row: PackageEntry) =>
  JSON.stringify([
    row.id,
    row.label.trim().replace(/\s+/g, " "),
    roundTo(row.capacity_ml, 6),
    roundTo(row.remaining_ml, 6),
    row.storage_container_id,
    row.storage_position?.trim().toUpperCase() || null
  ]);
export const packageChanged = (entry: PackageEntry | undefined, previous: PackageEntry | undefined) =>
  !entry || !previous || packageSignature(entry) !== packageSignature(previous);

export function mergePackageDrafts(
  next: PackageContext,
  previous: ReadonlyMap<string, PackageEntry> | undefined,
  local: readonly PackageDraft[],
  deleted?: string,
  acknowledged: readonly PackageEntry[] = []
) {
  const drafts = new Map(local.map((row) => [row.id, row]));
  const saved = new Map(acknowledged.map((entry) => [entry.id, entry]));
  const baseline = (id: string) => saved.get(id) ?? previous?.get(id);
  const incoming = next.packages.map((entry) => {
    const draft = drafts.get(entry.id);
    drafts.delete(entry.id);
    const merged = packageDraft(entry);
    if (!draft) return merged;
    // Rebase only the locally edited fields, keeping other changes such as stock consumed elsewhere.
    const old = baseline(entry.id);
    if (draft.label !== old?.label) merged.label = draft.label;
    if (amount(draft.capacityInput) !== old?.capacity_ml || old?.capacity_ml === entry.capacity_ml)
      merged.capacityInput = draft.capacityInput;
    if (amount(draft.remainingInput) !== old?.remaining_ml || old?.remaining_ml === entry.remaining_ml)
      merged.remainingInput = draft.remainingInput;
    if (
      draft.storage_container_id !== old?.storage_container_id ||
      draft.storage_position !== old?.storage_position
    ) {
      merged.storage_container_id = draft.storage_container_id;
      merged.storage_position = draft.storage_position;
    }
    return merged;
  });
  for (const row of drafts.values()) {
    if (row.id === deleted) continue;
    const old = baseline(row.id);
    const parsed = packageValues(row);
    if (packageChanged(parsed.data, old)) incoming.push({ ...row, persisted: Boolean(old) || row.persisted });
  }
  return incoming;
}

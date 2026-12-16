import {
  metadataPatchSchema,
  type MetadataAction,
  type MetadataContext,
  type MetadataPatch
} from "../../../shared/application/metadata-contract";
import { roundTo } from "../../../shared/utils/math";
import type { WorkflowKey } from "../text";

export type MetadataDraft =
  | Exclude<MetadataPatch, { action: "stock" | "price" | "storage" }>
  | {
      action: "storage";
      containerId: string | null | undefined;
      keepPackagePositions?: true;
      positions: { id: string; position: string }[];
    }
  | { action: "stock"; stockDeltaMl: string }
  | { action: "price"; purchaseCost: string; purchaseVolumeMl: string };
export const metadataTitles: Record<MetadataAction, WorkflowKey> = {
  storage: "ui.bulkEdit.storageTitle",
  rating: "ui.bulkEdit.ratingTitle",
  category: "ui.bulkEdit.categoryTitle",
  stock: "ui.bulkEdit.stockTitle",
  price: "ui.bulkEdit.priceTitle"
};
export const metadataLabels: Record<MetadataAction, WorkflowKey> = {
  storage: "ui.bulkEdit.storageAction",
  rating: "ui.bulkEdit.ratingAction",
  category: "ui.bulkEdit.categoryAction",
  stock: "ui.bulkEdit.stockAction",
  price: "ui.bulkEdit.priceAction"
};
export const emptyMetadata = (action: MetadataAction): MetadataDraft =>
  action === "storage"
    ? { action, containerId: undefined, positions: [] }
    : action === "stock"
      ? { action, stockDeltaMl: "" }
      : action === "price"
        ? { action, purchaseCost: "", purchaseVolumeMl: "" }
        : action === "rating"
          ? { action, rating: 0 }
          : { action, categories: [] };
export function parseBulkDecimal(raw: string): number | null {
  const value = raw.trim().replace(",", ".");
  if (value.length > 32 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
export const stepStockDelta = (raw: string, direction: -1 | 1) =>
  String(roundTo(Math.max(-1_000_000, Math.min(1_000_000, (parseBulkDecimal(raw) ?? 0) + 5 * direction)), 3));
export const metadataAllowed = (context: MetadataContext, action: MetadataAction) =>
  action === "storage"
    ? context.storageEditable
    : action === "stock"
      ? context.stockEditable
      : action !== "price" || context.group === "ingredients";
const validateDraft = (draft: MetadataDraft, currency: MetadataContext["currency"], storageRevision = "") =>
  metadataPatchSchema.safeParse(
    draft.action === "storage"
      ? {
          action: draft.action,
          containerId: draft.containerId,
          ...(draft.keepPackagePositions && { keepPackagePositions: true }),
          storageRevision,
          positions: draft.positions.map((row) => ({
            id: row.id,
            position: draft.containerId ? row.position.trim() || null : null
          }))
        }
      : draft.action === "stock"
        ? { ...draft, stockDeltaMl: parseBulkDecimal(draft.stockDeltaMl) }
        : draft.action === "price"
          ? {
              ...draft,
              purchaseCost: parseBulkDecimal(draft.purchaseCost),
              purchaseVolumeMl: parseBulkDecimal(draft.purchaseVolumeMl),
              currency
            }
          : draft
  );
export function toMetadataPatch(
  draft: MetadataDraft,
  currency: MetadataContext["currency"],
  storageRevision = ""
): MetadataPatch | null {
  const result = validateDraft(draft, currency, storageRevision);
  return result.success ? result.data : null;
}
export function numericFieldInvalid(
  draft: MetadataDraft,
  currency: MetadataContext["currency"],
  field: "stockDeltaMl" | "purchaseCost" | "purchaseVolumeMl"
): boolean {
  const result = validateDraft(draft, currency);
  return (
    !result.success && result.error.issues.some((issue) => issue.path.length === 0 || issue.path[0] === field)
  );
}

export const normalizeStoragePosition = (value: string) =>
  value
    .toUpperCase()
    .replace(/[^\p{L}\p{N}-]/gu, "")
    .slice(0, 6);

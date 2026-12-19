import { ingredientCostPerMl as effectiveIngredientCostPerMl } from "../shared/domain/money/ingredient-cost";
import type Database from "./sqlite-driver";
import type {
  CurrencyCode,
  InventoryLedgerCostStatus,
  InventoryLedgerEventType,
  IngredientRow,
  StockEventRow
} from "../shared/types";
import { roundTo } from "../shared/utils/math";
import { multiplyMoneyMicros, toMoneyMicros } from "../shared/domain/money/fixed-point";

export type StockLedgerContext = {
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

export function normalizeStockMl(valueRaw: number | null | undefined): number | null {
  if (valueRaw === null || valueRaw === undefined) return null;
  const value = Number(valueRaw);
  if (!Number.isFinite(value) || value < 0) return null;
  return value;
}

function inferStockEventType(deltaMlRaw: number): StockEventRow["event_type"] {
  const deltaMl = Number(deltaMlRaw);
  if (deltaMl > 0) return "refill";
  if (deltaMl < 0) return "consume";
  return "adjust";
}

export function recordStockEvent(
  db: Database.Database,
  payload: {
    itemType: StockEventRow["item_type"];
    itemId: string;
    source: string;
    beforeMl: number | null;
    afterMl: number | null;
    ledger?: StockLedgerContext;
  }
) {
  const itemId = String(payload.itemId ?? "").trim();
  if (!itemId) return;
  const beforeMl = normalizeStockMl(payload.beforeMl);
  const afterMl = normalizeStockMl(payload.afterMl);
  if (beforeMl === null && afterMl === null) return;
  const beforeSafe = beforeMl ?? 0;
  const afterSafe = afterMl ?? 0;
  const deltaMl = roundTo(afterSafe - beforeSafe, 6);
  if (deltaMl === 0) return;
  const stockEventInfo = db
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
      inferStockEventType(deltaMl),
      String(payload.source ?? "unknown").trim() || "unknown",
      beforeMl,
      deltaMl,
      afterMl,
      payload.ledger?.createdAt ?? null
    );
  const source = String(payload.source ?? "unknown").trim() || "unknown";
  const snapshot =
    payload.itemType === "ingredient"
      ? (db
          .prepare(
            "SELECT name, kind, cost_per_ml, purchase_cost, purchase_volume_ml FROM ingredients WHERE id = ?"
          )
          .get(itemId) as
          | Pick<IngredientRow, "name" | "kind" | "cost_per_ml" | "purchase_cost" | "purchase_volume_ml">
          | undefined)
      : (db.prepare("SELECT name, is_premix FROM recipes WHERE id = ?").get(itemId) as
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
      ? (db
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
  db.prepare(
    `INSERT INTO inventory_ledger (
         operation_id, item_type, item_id, event_type, source,
         before_ml, delta_ml, after_ml, item_name_snapshot, item_kind_snapshot,
         unit_cost_micros, total_cost_micros, currency, cost_status, batch_id, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))`
  ).run(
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

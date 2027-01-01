import { z } from "zod";
import type Database from "./sqlite-driver";
import { productionBatchSchema } from "../shared/production-batch";
import { nonNegativeNumberSchema, percentageSchema, positiveNumberSchema } from "../shared/zod-helpers";
import { roundTo } from "../shared/utils/math";
import { type BatchIngredient, premixBatchFlavours, recordProductionBatch } from "./production-batches";

const production = productionBatchSchema.pick({ mixed_at: true, produced_ml: true });
const formula = z.object({
  lines: z.array(z.object({ ingredient_id: z.string().min(1), percent: percentageSchema })).max(10_000),
  actual: z.object({ pgPct: percentageSchema, vgPct: percentageSchema }).optional().catch(undefined),
  calculation: z
    .object({
      totals: z.object({ nicTotalMg: nonNegativeNumberSchema, sumMl: positiveNumberSchema })
    })
    .optional()
    .catch(undefined)
});

function readFormula(raw: unknown) {
  if (typeof raw !== "string") return;
  try {
    return formula.safeParse(JSON.parse(raw)).data;
  } catch {
    return;
  }
}

// A liquid is a physical production record, even when the source recipe has
// since been deleted. A premix, however, can have many independent productions.
export function backfillProductionBatches(db: Database.Database): void {
  if (!db.inTransaction) throw new Error("Missing migration transaction.");
  const liquids = db
    .prepare<[], { id: string; mixed_at: string | null; produced_ml: number }>(
      `
    SELECT id, mixed_at, produced_ml FROM liquids l
    WHERE NOT EXISTS (SELECT 1 FROM production_batches p WHERE p.liquid_id=l.id)
    ORDER BY mixed_at, rowid
  `
    )
    .all();
  for (const row of liquids) {
    const batch = production.safeParse({ mixed_at: row.mixed_at, produced_ml: row.produced_ml });
    if (batch.success) recordProductionBatch(db, { group: "liquids", id: row.id }, batch.data);
  }

  // Schema 38 stored no reference to the original mix ID. Match existing
  // records one for one, even when two equal amounts were mixed at the same time.
  // A withdrawal from premix stock produces a liquid and must not count twice.
  const premixes = db
    .prepare<
      [],
      {
        id: string;
        recipe_id: string;
        mixed_at: string;
        produced_ml: number;
        calculation_basis_ml: number;
      }
    >(
      `
    WITH batches AS (
      SELECT b.id, b.rowid AS seq, b.recipe_id, b.mixed_at, b.produced_ml, b.calculation_basis_ml,
             row_number() OVER (PARTITION BY b.recipe_id, b.mixed_at, b.produced_ml ORDER BY b.rowid DESC) AS occurrence
      FROM mix_batches b JOIN recipes r ON r.id=b.recipe_id AND r.is_premix=1
      WHERE b.recipe_kind_snapshot='premix' AND b.legacy_data=0 AND b.added_to_stock_ml>0
        AND NOT EXISTS (SELECT 1 FROM mix_batch_components c WHERE c.batch_id=b.id AND c.role='premix-stock')
    ), recorded AS (
      SELECT recipe_id, mixed_at, produced_ml, count(*) AS amount
      FROM production_batches WHERE recipe_id IS NOT NULL GROUP BY recipe_id, mixed_at, produced_ml
    )
    SELECT b.* FROM batches b LEFT JOIN recorded USING (recipe_id, mixed_at, produced_ml)
    WHERE b.occurrence>coalesce(recorded.amount, 0) ORDER BY b.mixed_at, b.seq
  `
    )
    .all();
  const snapshot = db
    .prepare(
      `
    SELECT recipe_snapshot_json FROM mix_batches
    WHERE id=? AND length(CAST(recipe_snapshot_json AS BLOB)) <= 4000000
  `
    )
    .pluck();
  const components = db.prepare<[string], BatchIngredient>(`
    SELECT item_id, role, item_kind_snapshot, item_name_snapshot, manufacturer_snapshot
    FROM mix_batch_components WHERE batch_id=? AND role='recipe-line' ORDER BY line_no LIMIT 10001
  `);
  for (const row of premixes) {
    const batch = production.safeParse({ mixed_at: row.mixed_at, produced_ml: row.produced_ml });
    if (!batch.success) continue;
    const saved = readFormula(snapshot.get(row.id));
    const details = saved ? components.all(row.id) : [];
    const flavours = saved && details.length <= 10_000 ? premixBatchFlavours(saved.lines, details) : [];
    const totals = saved?.calculation?.totals;
    // The target nicotine strength refers to the diluted liquid. Use only the
    // recorded nicotine mass and the actual concentrate volume for this batch.
    const dose = roundTo((row.produced_ml / row.calculation_basis_ml) * 100, 6);
    const strength = totals && roundTo(totals.nicTotalMg / totals.sumMl, 12);
    recordProductionBatch(
      db,
      { group: "premixes", id: row.recipe_id },
      {
        ...batch.data,
        ...(dose > 0 && dose <= 100 && { premix_percent: dose }),
        ...(saved?.actual && { pg_pct: saved.actual.pgPct, vg_pct: saved.actual.vgPct }),
        ...(strength !== undefined && Number.isFinite(strength) && { nic_strength_mg_ml: strength }),
        ...(flavours.length &&
          flavours.length === details.filter((c) => c.item_kind_snapshot === "Flavor").length && { flavours })
      }
    );
  }
}

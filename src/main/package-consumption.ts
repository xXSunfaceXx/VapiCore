import { roundTo } from "../shared/utils/math";

export type ConsumablePackage = { id: string; remaining_ml: number };

/** Rows arrive in use order: oldest creation timestamp, then ID. Pure preflight. */
export function planPackageConsumption<T extends ConsumablePackage>(rows: readonly T[], amount: number) {
  if (!Number.isFinite(amount) || amount <= 0) return null;
  if (rows.some((row) => !Number.isFinite(row.remaining_ml) || row.remaining_ml < 0)) return null;
  let remaining = Math.round(amount * 1_000_000);
  if (remaining > rows.reduce((total, row) => total + Math.round(row.remaining_ml * 1_000_000), 0))
    return null;
  return rows.map((row) => {
    const available = Math.round(row.remaining_ml * 1_000_000);
    const consumed = Math.min(available, remaining);
    remaining -= consumed;
    return {
      ...row,
      remaining_ml: roundTo((available - consumed) / 1_000_000, 6),
      consumed_ml: consumed / 1_000_000
    };
  });
}

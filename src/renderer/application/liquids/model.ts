import { liquidEditSchema, type LiquidSnapshot, type LiquidEdit } from "../../../shared/liquid-inventory";
import { parseBulkDecimal } from "../metadata/model";

export type LiquidDraft = {
  name: string;
  stock: string;
  days: string;
  started: string;
  container: string;
  position: string;
  notes: string;
};
export function localDateInput(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
export const liquidDraft = (snapshot: LiquidSnapshot): LiquidDraft => ({
  name: snapshot.liquid.name,
  stock: String(snapshot.liquid.stock_ml),
  days: String(snapshot.liquid.steep_days),
  started: localDateInput(snapshot.liquid.steep_started_at),
  container: snapshot.liquid.storage_container_id ?? "",
  position: snapshot.liquid.storage_position ?? "",
  notes: snapshot.liquid.notes
});
export function liquidPatch(draft: LiquidDraft, snapshot: LiquidSnapshot): LiquidEdit["patch"] | null {
  const initial = liquidDraft(snapshot);
  const days = parseBulkDecimal(draft.days);
  if (days === null) return null;
  let started = snapshot.liquid.steep_started_at;
  if (draft.started !== initial.started) {
    if (!draft.started) started = null;
    else {
      const value = new Date(draft.started);
      if (!Number.isFinite(value.getTime()) || localDateInput(value.toISOString()) !== draft.started)
        return null;
      started = value.toISOString();
    }
  }
  const values: LiquidEdit["patch"] = {
    name: draft.name,
    notes: draft.notes,
    steep_days: days,
    steep_started_at: started
  };
  if (!snapshot.package_management_enabled) {
    const stock = parseBulkDecimal(draft.stock);
    if (stock === null) return null;
    values.stock_ml = stock;
    values.storage_container_id = draft.container || null;
    values.storage_position = draft.container ? draft.position || null : null;
  }
  const checked = liquidEditSchema.shape.patch.safeParse(values);
  if (!checked.success) return null;
  const patch: LiquidEdit["patch"] = {};
  if (draft.name !== initial.name) patch.name = checked.data.name;
  if (draft.notes !== initial.notes) patch.notes = checked.data.notes;
  if (draft.days !== initial.days) patch.steep_days = checked.data.steep_days;
  if (draft.started !== initial.started) patch.steep_started_at = checked.data.steep_started_at;
  if (!snapshot.package_management_enabled) {
    if (draft.stock !== initial.stock) patch.stock_ml = checked.data.stock_ml;
    if (draft.container !== initial.container || draft.position !== initial.position) {
      patch.storage_container_id = checked.data.storage_container_id;
      patch.storage_position = checked.data.storage_position;
    }
  }
  return patch;
}

import { roundTo } from "../shared/utils/math";

type InferredIngredientKind = "Flavor" | "Nicotine" | "Other" | "PG" | "VG";
type InferredCarrier = {
  carrier: "PG" | "VG";
  pg_pct: number;
  vg_pct: number;
};

export const inferKindFromName = (name: string): InferredIngredientKind => {
  if (/^\s*pg\s*$/i.test(name)) return "PG";
  if (/^\s*vg\s*$/i.test(name)) return "VG";
  if (/(^|\b)nic(otine)?\b/i.test(name)) return "Nicotine";
  return "Flavor";
};

export const inferCarrierFromNameAndUrl = (name: string, url: string | null): InferredCarrier => {
  const hay = `${name} ${url ?? ""}`.toLowerCase();
  if (/\bvg\b/.test(hay) || hay.includes("-vg") || hay.includes("_vg")) {
    return { carrier: "VG", pg_pct: 0, vg_pct: 100 };
  }
  if (/\bpg\b/.test(hay) || hay.includes("-pg") || hay.includes("_pg")) {
    return { carrier: "PG", pg_pct: 100, vg_pct: 0 };
  }
  return { carrier: "PG", pg_pct: 100, vg_pct: 0 };
};

export const parseNicStrengthFromName = (name: string): number | null => {
  const match = name.match(/(\d+(?:[.,]\d+)?)\s*mg\s*\/\s*ml/i);
  if (!match) return null;
  const n = Number(match[1]!.replace(",", "."));
  return Number.isFinite(n) ? roundTo(n, 2) : null;
};

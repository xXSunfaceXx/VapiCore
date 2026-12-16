import { z } from "zod";
const number = z.number().finite().nonnegative();
export const catalogStorageRowSchema = z.object({
  flavor_id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  name: z.string().trim().min(1).max(512),
  slug: z.string().trim().min(1).max(512),
  vendor_name: z.string().max(256).nullable(),
  vendor_abbr: z.string().max(256).nullable(),
  recipes: z.number().int().nonnegative(),
  average_percent: number,
  rec_min_percent: number,
  rec_max_percent: number,
  usage_json: z.string().max(1000000).nullable(),
  updated_at: z.string().refine((value) => value === "" || Number.isFinite(Date.parse(value)))
});

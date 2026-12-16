import { z } from "zod";

export const STATISTICS_RESET_KEY = "statistics_reset_v1";
const resetSchema = z.object({
  batches: z.array(z.string().min(1)),
  ledger: z.array(z.number().int().positive())
}).strict();
export const statisticsReset = (raw: string | null) =>
  resetSchema.parse(raw === null ? { batches: [], ledger: [] } : JSON.parse(raw));

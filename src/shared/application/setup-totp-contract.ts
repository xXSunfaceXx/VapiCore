import { z } from "zod";
import { totpPreparedSchema } from "../totp-contract";

export const setupTotpPreparedSchema = z
  .object({
    enrollmentId: z.uuid(),
    expiresAt: z.number().int().positive(),
    recoveryCodes: totpPreparedSchema.shape.recoveryCodes
  })
  .strict();
export type SetupTotpPrepared = z.infer<typeof setupTotpPreparedSchema>;

import { z } from "zod";

export const totpCodeSchema = z.string().trim().max(80);
export const totpPasswordSchema = z.object({ password: z.string().min(1).max(256) }).strict();
export const totpBeginSchema = totpPasswordSchema.extend({ code: totpCodeSchema.optional() });
export const totpCancelSchema = z.object({ enrollmentId: z.uuid() }).strict();
export const totpConfirmSchema = z.object({ enrollmentId: z.uuid(), code: totpCodeSchema }).strict();
export const totpDisableSchema = totpPasswordSchema.extend({ code: totpCodeSchema });
export const totpStatusSchema = z
  .object({ enabled: z.boolean(), recoveryCodesRemaining: z.number().int().min(0).max(10) })
  .strict();
export const totpEnrollmentSchema = z
  .object({
    enrollmentId: z.uuid(),
    secret: z.string().regex(/^[A-Z2-7]{32}$/),
    uri: z.string().startsWith("otpauth://totp/"),
    expiresAt: z.number().int().positive()
  })
  .strict();
export const totpActivateSchema = z.strictObject({
  enrollmentId: z.uuid(),
  activationId: z.uuid(),
  recoveryCodesSaved: z.literal(true)
});
export const totpPreparedSchema = z
  .object({
    activationId: z.uuid(),
    recoveryCodes: z.array(z.string().regex(/^(?:[A-F0-9]{8}-){3}[A-F0-9]{8}$/)).length(10)
  })
  .strict();
export type TotpStatus = z.infer<typeof totpStatusSchema>;
export type TotpEnrollment = z.infer<typeof totpEnrollmentSchema>;

export const TOTP_CONFIGURATION_KEY = "security:totp:v1";
export const TOTP_SETUP_PENDING_KEY = "vapi-setup-totp-pending";

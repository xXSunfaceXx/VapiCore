import { z } from "zod";

export const USER_ERROR_CODES = [
  "DB_LOCKED",
  "DB_BUSY",
  "DB_CONNECTION_LOCKED",
  "WRITE_CONFLICT",
  "PACKAGE_STOCK_TOO_LARGE",
  "CATEGORY_SELECTION_STALE",
  "DB_UNLOCK_INVALID_PASSWORD",
  "DB_UNLOCK_FAILED",
  "DB_SECURITY_FAILED",
  "DB_TOTP_REQUIRED",
  "DB_TOTP_INVALID",
  "DB_TOTP_RATE_LIMITED",
  "DB_TOTP_REQUIRES_ENCRYPTION",
  "DB_TOTP_ALREADY_ENABLED",
  "DB_TOTP_ENROLLMENT_EXPIRED",
  "DB_TOTP_DISABLE_FIRST",
  "DB_BACKUP_FAILED",
  "DB_RESTORE_FAILED",
  "DB_RESTORE_ROLLED_BACK",
  "DB_RESTORE_PREVIOUS_PRESERVED",
  "DB_RESTORE_ACTIVE_PRESERVED",
  "DB_RESTORE_SOURCE_PRESERVED",
  "DB_FILE_NAME_CONFLICT",
  "DB_FILE_NAME_CHANGE_FAILED",
  "IMPORT_INVALID",
  "IMPORT_FIELD_INVALID",
  "IMPORT_CSV_INVALID",
  "IMPORT_PACKAGE_STOCK_CONFIRMATION",
  "IMPORT_FAILED",
  "RESTOCK_CONFLICT",
  "RESTOCK_FAILED",
  "SHOPPING_DUPLICATE",
  "MIX_LEGACY_STOCK_REVIEW",
  "MIX_PREMIX_PROFILE_MISSING",
  "MIX_PREMIX_STOCK_EMPTY",
  "MIX_PREMIX_PROFILE_CONFLICT",
  "MIX_INVALID",
  "MIX_STOCK_CONFLICT",
  "MIX_STOCK_REQUIRED",
  "MIX_PREMIX_CALCULATOR_REQUIRED",
  "MIX_FAILED"
] as const;

export const userErrorCodeSchema = z.enum(USER_ERROR_CODES);
const userErrorParamValueSchema = z.union([z.string().max(240), z.number().finite(), z.boolean()]);
const userErrorParamsSchema = z
  .record(z.string().trim().min(1).max(64), userErrorParamValueSchema)
  .refine((params) => Object.keys(params).length <= 12, "Too many user error parameters.");

export const userErrorPayloadSchema = z
  .object({
    code: userErrorCodeSchema,
    params: userErrorParamsSchema.optional()
  })
  .strict();

export type UserErrorCode = z.infer<typeof userErrorCodeSchema>;
export type UserErrorPayload = z.infer<typeof userErrorPayloadSchema>;

export const USER_ERROR_MARKER = "VAPICORE_USER_ERROR:";

export const encodeUserError = (payloadRaw: UserErrorPayload): string => {
  const payload = userErrorPayloadSchema.parse(payloadRaw);
  return `${USER_ERROR_MARKER}${encodeURIComponent(JSON.stringify(payload))}`;
};

export const parseUserError = (value: unknown): UserErrorPayload | null => {
  const message = value instanceof Error ? value.message : String(value ?? "");
  const markerIndex = message.indexOf(USER_ERROR_MARKER);
  if (markerIndex < 0) return null;
  const encoded =
    message
      .slice(markerIndex + USER_ERROR_MARKER.length)
      .trim()
      .split(/\s/, 1)[0] ?? "";
  if (!encoded) return null;
  try {
    const parsed = userErrorPayloadSchema.safeParse(JSON.parse(decodeURIComponent(encoded)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

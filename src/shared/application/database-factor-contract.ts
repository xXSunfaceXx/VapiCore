import { APP_BUNDLED_LANGUAGE_OPTIONS } from "../language";
import { z } from "zod";

export const databaseFactorKindSchema = z.enum(["none", "keyfile", "fido2", "openpgp"]);
export type DatabaseFactorKind = z.infer<typeof databaseFactorKindSchema>;
export const databaseFactorInfoSchema = z
  .object({
    kind: databaseFactorKindSchema,
    kinds: z
      .array(databaseFactorKindSchema.exclude(["none"]))
      .min(2)
      .max(3)
      .optional(),
    revision: z.string().regex(/^[a-f0-9]{64}$/),
    recovery: z.boolean(),
    hasPublicCertificate: z.literal(true).optional(),
    previousHasPublicCertificate: z.literal(true).optional(),
    previousKind: databaseFactorKindSchema.optional(),
    previousKinds: z
      .array(databaseFactorKindSchema.exclude(["none"]))
      .min(2)
      .max(3)
      .optional()
  })
  .strict();
export function databaseFactorKinds(info: z.infer<typeof databaseFactorInfoSchema> | undefined) {
  if (!info || info.kind === "none") return [];
  return info.kinds ?? [info.kind];
}
export const databaseFactorFaultSchema = z.enum([
  "DB_FACTOR_REQUIRED",
  "DB_FACTOR_INVALID",
  "DB_FACTOR_CHANGED",
  "DB_FACTOR_UNSUPPORTED",
  "DB_FACTOR_DEVICE",
  "DB_FACTOR_PGP_UNAVAILABLE",
  "DB_FACTOR_PGP_READER",
  "DB_FACTOR_PGP_PIN",
  "DB_FACTOR_PGP_PIN_BLOCKED",
  "DB_FACTOR_CERTIFICATE_CARD",
  "DB_FACTOR_CERTIFICATE_MISSING",
  "DB_FACTOR_CERTIFICATE_SIZE",
  "DB_FACTOR_CERTIFICATE_INVALID",
  "DB_FACTOR_CERTIFICATE_MISMATCH",
  "DB_FACTOR_CERTIFICATE_WRITE",
  "DB_FACTOR_MULTIPLE_DEVICES",
  "DB_FACTOR_PIN",
  "DB_FACTOR_PIN_BLOCKED",
  "DB_FACTOR_PIN_AUTH_BLOCKED",
  "DB_FACTOR_PIN_NOT_SET",
  "DB_FACTOR_PIN_DIALOG",
  "DB_FACTOR_PIN_INPUT",
  "DB_FACTOR_TIMEOUT",
  "DB_FACTOR_CANCELLED",
  "DB_FACTOR_REMOVE_FIRST",
  "DB_FACTOR_FAILED"
]);
export type DatabaseFactorFault = z.infer<typeof databaseFactorFaultSchema>;
const factorRequest = z
  .object({
    kind: databaseFactorKindSchema,
    language: z.enum(APP_BUNDLED_LANGUAGE_OPTIONS),
    createFile: z.boolean().optional(),
    includePublicCertificate: z.boolean().optional(),
    fingerprint: z
      .string()
      .regex(/^[A-F0-9]{40,64}$/)
      .optional(),
    sourceToken: z.uuid().optional(),
    previous: z.boolean().optional()
  })
  .strict();
export const databaseFactorRequestSchema = factorRequest
  .extend({
    removal: z
      .object({
        kinds: z
          .array(databaseFactorKindSchema.exclude(["none"]))
          .min(1)
          .max(3)
          .refine((kinds) => new Set(kinds).size === kinds.length),
        expectedRevision: databaseFactorInfoSchema.shape.revision
      })
      .strict()
      .optional()
  })
  .refine(
    (request) =>
      !request.removal ||
      (request.kind === "none" &&
        request.previous === undefined &&
        request.sourceToken === undefined &&
        request.createFile === undefined &&
        request.includePublicCertificate === undefined &&
        request.fingerprint === undefined)
  );
export const certificateImportRequestSchema = factorRequest
  .pick({
    language: true,
    sourceToken: true,
    previous: true
  })
  .extend({ useStored: z.literal(true).optional() });
export const portableCertificateRequestSchema = z
  .object({
    enabled: z.boolean(),
    expectedRevision: z.string().regex(/^[a-f0-9]{64}$/)
  })
  .strict();
export const databaseFactorTokenSchema = z.object({ token: z.uuid() }).strict();
export const databaseFactorPreparedSchema = z
  .object({
    token: z.uuid(),
    kind: databaseFactorKindSchema
  })
  .strict();
export const databaseFactorChangeSchema = z
  .object({
    operationId: z.uuid(),
    token: z.uuid(),
    password: z.string().min(1).max(256),
    expectedRevision: z.string().regex(/^[a-f0-9]{64}$/),
    acknowledged: z.literal(true)
  })
  .strict();
export const databaseCardIssueSchema = z.enum(["missing-certificate", "unusable-key", "reader-error"]);
export type DatabaseCardIssue = z.infer<typeof databaseCardIssueSchema>;
export const databaseFactorCapabilitiesSchema = z
  .object({
    fido2: z.boolean(),
    openpgp: z.boolean(),
    cardIssue: databaseCardIssueSchema.optional(),
    cards: z.array(z.object({ fingerprint: z.string().regex(/^[A-F0-9]{40,64}$/) }).strict()).max(100)
  })
  .strict();

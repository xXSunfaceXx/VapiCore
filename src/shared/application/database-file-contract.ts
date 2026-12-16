import { z } from "zod";
export const DEFAULT_DATABASE_FILENAME = "vapicore.db";
export function normalizeDatabaseFileName(raw: string) {
  const base = raw.trim().replace(/\\/g, "/").split("/").filter(Boolean).at(-1) ?? "";
  const reserved = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]|conin\$|conout\$)(?:\.|$)/i;
  if (reserved.test(base)) throw new Error("Reserved database filename.");
  const extension = /\.(?:db|sqlite|sqlite3)$/i.exec(base)?.[0] ?? ".db";
  const extended = /\.(?:db|sqlite|sqlite3)$/i.test(base) ? base : base + ".db";
  const safe = extended
    .replace(/[^a-zA-Z0-9._-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/\.+/g, ".");
  const stem = (safe.lastIndexOf(".") > 0 ? safe.slice(0, safe.lastIndexOf(".")) : safe)
    .replace(/^-+|-+$/g, "")
    .replace(/[.-]+$/g, "")
    .slice(0, 92);
  if (!stem || stem === "." || stem === "..") return DEFAULT_DATABASE_FILENAME;
  const name = stem + extension.toLowerCase();
  if (reserved.test(name)) throw new Error("Reserved database filename.");
  return name;
}
export const databaseFileNameSchema = z
  .string()
  .min(1)
  .max(100)
  .refine((name) => {
    try {
      return normalizeDatabaseFileName(name) === name;
    } catch {
      return false;
    }
  });
export const databaseFileStateSchema = z
  .object({ name: databaseFileNameSchema, revision: z.string().regex(/^[a-f0-9]{64}$/) })
  .strict();
export const databaseFileRenameSchema = z
  .object({
    name: databaseFileNameSchema,
    expectedRevision: z.string().regex(/^[a-f0-9]{64}$/),
    operationId: z.uuid(),
    confirmed: z.literal(true)
  })
  .strict();
export const databaseFileFaultSchema = z.enum([
  "DB_FILE_CHANGED",
  "DB_FILE_CONFLICT",
  "DB_FILE_UNSAFE",
  "DB_FILE_RECOVERY",
  "DB_FILE_FAILED"
]);
export type DatabaseFileState = z.infer<typeof databaseFileStateSchema>;
export type DatabaseFileRename = z.infer<typeof databaseFileRenameSchema>;
export type DatabaseFileFault = z.infer<typeof databaseFileFaultSchema>;

import path from "node:path";
import { z } from "zod";
import { updateTargetSchema, updateVersionSchema } from "../../shared/application/update-contract";

import { updateProgramFileSchema as windowsUpdateFileSchema } from "./update-program-plan";
export { updateProgramFileSchema as windowsUpdateFileSchema } from "./update-program-plan";
const absolute = z
  .string()
  .min(1)
  .max(32760)
  .refine((value) => path.isAbsolute(value) && path.normalize(value) === value);
export const windowsUpdatePlanSchema = z.strictObject({
  schemaVersion: z.literal(1),
  token: z.uuid(),
  mode: z.enum(["nsis", "portable-zip"]),
  scope: z.enum(["user", "machine"]).nullable(),
  parentPid: z.number().int().positive(),
  program: absolute,
  executable: absolute,
  workspace: absolute,
  stage: absolute.nullable(),
  candidate: absolute,
  parentIdentity: z.strictObject({ dev: z.string(), ino: z.string() }),
  stageIdentity: z.strictObject({ dev: z.string(), ino: z.string() }).nullable(),
  source: z.strictObject({
    name: z.string().regex(/^\.vapicore-update-[a-f0-9-]{36}\.partial$/),
    dev: z.string(),
    ino: z.string()
  }),
  target: updateTargetSchema,
  version: updateVersionSchema,
  envelope: z.string().min(4).max(176000),
  artifact: windowsUpdateFileSchema,
  helper: windowsUpdateFileSchema,
  previous: z.array(windowsUpdateFileSchema).max(65534),
  next: z.array(windowsUpdateFileSchema).max(65534),
  args: z
    .array(
      z
        .string()
        .max(32760)
        .refine((value) => !value.includes("\0"))
    )
    .max(128)
});
export type WindowsUpdatePlan = z.infer<typeof windowsUpdatePlanSchema>;
export type WindowsUpdateFile = z.infer<typeof windowsUpdateFileSchema>;
export const WINDOWS_UPDATE_WORKSPACE = ".vapicore-windows-install";
export const WINDOWS_UPDATE_HELPER = "vapicore-update-helper.exe";

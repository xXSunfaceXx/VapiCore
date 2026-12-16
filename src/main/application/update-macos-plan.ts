import path from "node:path";
import { z } from "zod";
import { updateTargetSchema, updateVersionSchema } from "../../shared/application/update-contract";
import { updateProgramFileSchema } from "./update-program-plan";

const absolute = z
  .string()
  .min(1)
  .max(4096)
  .refine((value) => path.isAbsolute(value) && path.normalize(value) === value && !value.includes("\0"));
export const macUpdatePlanSchema = z.strictObject({
  schemaVersion: z.literal(1),
  token: z.uuid(),
  program: absolute,
  workspace: absolute,
  parentIdentity: z.strictObject({ dev: z.string().regex(/^\d+$/), ino: z.string().regex(/^\d+$/) }),
  source: z.strictObject({
    name: z.string().regex(/^\.vapicore-update-[a-f0-9-]{36}\.partial$/),
    dev: z.string(),
    ino: z.string()
  }),
  target: updateTargetSchema.refine((value) => value.platform === "darwin" && value.format === "dmg"),
  version: updateVersionSchema,
  currentBuildNumber: z.number().int().positive().max(2147483647),
  buildNumber: z.number().int().positive().max(2147483647),
  envelope: z.string().min(4).max(176000),
  artifact: updateProgramFileSchema.extend({ name: z.literal("candidate.dmg") }),
  helper: updateProgramFileSchema,
  publicKey: z.string().regex(/^[A-Za-z0-9+/]{43}=$/),
  signature: z.string().regex(/^[A-Za-z0-9+/]{86}==$/),
  feedUrl: z.string().max(160),
  previous: z.array(updateProgramFileSchema).length(4),
  args: z
    .array(
      z
        .string()
        .max(32760)
        .refine((value) => !value.includes("\0"))
    )
    .max(128)
});
export const MAC_UPDATE_WORKSPACE = ".vapicore-macos-install";
export const MAC_UPDATE_HELPER = "Contents/Helpers/VapiCore Update.app/Contents/MacOS/VapiCore Update";
export const MAC_BUNDLE_FILES = [
  "Contents/Info.plist",
  "Contents/MacOS/VapiCore",
  "Contents/Resources/app.asar",
  "Contents/Resources/vapicore-update-release.json"
] as const;

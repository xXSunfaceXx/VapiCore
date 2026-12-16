import { currencySchema } from "../zod-helpers";
import { z } from "zod";
import { outputPackageSchema } from "./output-package-contract";
export { outputPackageSchema } from "./output-package-contract";
import { premixMixSetupSchema } from "../contracts/ipc-responses";
import { storageContainerRowSchema } from "../contracts/database-records";

const amount = z.number().finite().positive().max(1_000_000);
const optionalId = z.string().trim().min(1).max(256).nullable();
export const premixCommandSchema = z
  .object({
    recipeId: z.string().trim().min(1).max(256),
    targetMl: amount,
    targetNicMgMl: z.number().finite().nonnegative(),
    targetPgPct: z.number().min(0).max(100),
    targetVgPct: z.number().min(0).max(100),
    nicBaseOnlyMode: z.boolean(),
    vpgOnlyMode: z.boolean(),
    selectedPgIngredientId: optionalId,
    selectedVgIngredientId: optionalId,
    selectedVpgIngredientId: optionalId,
    selectedNicIngredientId: optionalId,
    currency: currencySchema.optional()
  })
  .strict()
  .refine((command) => !(command.nicBaseOnlyMode && command.vpgOnlyMode));

export const premixCommitSchema = premixCommandSchema
  .safeExtend({
    operationId: z.uuid(),
    previewToken: z.string().regex(/^[a-f0-9]{64}$/),
    outputPackage: outputPackageSchema.nullable()
  })
  .refine(
    (command) =>
      command.outputPackage === null || Math.abs(command.outputPackage.amount_ml - command.targetMl) <= 0.0005
  );

export const premixStockIssueSchema = z.enum(["MIX_PREMIX_STOCK_EMPTY"]);
export type PremixStockIssue = z.infer<typeof premixStockIssueSchema>;

export const premixContextSchema = z
  .object({
    setup: premixMixSetupSchema,
    stockIssue: premixStockIssueSchema.nullable(),
    inventoryAutomationEnabled: z.boolean(),
    packageManagementEnabled: z.boolean(),
    currency: currencySchema,
    containers: storageContainerRowSchema.array().max(10000)
  })
  .strict();
export type PremixContext = z.infer<typeof premixContextSchema>;
export type PremixCommit = z.infer<typeof premixCommitSchema>;
export type OutputPackage = z.infer<typeof outputPackageSchema>;

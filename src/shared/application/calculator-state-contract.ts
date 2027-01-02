import { z } from "zod";
import { catalogEntryId } from "./catalog-contract";
import { plannedFlavorSchema } from "./planned-flavor";
import { PG_DENSITY_G_PER_ML, VG_DENSITY_G_PER_ML } from "../constants";
import { recipeRowSchema, withoutProductionBatches } from "../contracts/recipe-records";
import { PURE_NICOTINE_DENSITY_G_ML } from "../domain/mixing/ingredient-density";

const density = z.number().finite().min(0.2).max(3);
const percentage = z.number().finite().min(0).max(100);
export const calculatorDefaultsSchema = z
  .object({
    defaultRecipeTotalMl: z.number().finite().min(1).max(10000).default(100),
    defaultTargetNic: z.number().finite().min(0).max(100).default(0),
    defaultTargetPg: percentage.default(50),
    defaultTargetVg: percentage.default(50),
    defaultNicBaseStrength: z.number().finite().min(0).max(999.99).default(20),
    defaultNicPg: percentage.default(50),
    defaultNicVg: percentage.default(50),
    defaultSteepDays: z.number().int().min(0).max(3650).default(0),
    densityPg: density.default(PG_DENSITY_G_PER_ML),
    densityVg: density.default(VG_DENSITY_G_PER_ML),
    densityNicotinePure: density.default(PURE_NICOTINE_DENSITY_G_ML),
    densityFlavor: density.default(PG_DENSITY_G_PER_ML)
  })
  .strict()
  .refine((value) => Math.abs(value.defaultTargetPg + value.defaultTargetVg - 100) < 0.00001, {
    path: ["defaultTargetPg"]
  })
  .refine((value) => Math.abs(value.defaultNicPg + value.defaultNicVg - 100) < 0.00001, {
    path: ["defaultNicPg"]
  })
  .refine((value) => value.defaultNicBaseStrength <= value.densityNicotinePure * 1000, {
    path: ["defaultNicBaseStrength"]
  });
export type CalculatorDefaults = z.infer<typeof calculatorDefaultsSchema>;
export const defaultCalculatorDefaults = (): CalculatorDefaults => calculatorDefaultsSchema.parse({});

const draftNumber = z.number().finite().min(-1e9).max(1e9).nullable();
const selectedId = z.string().max(260).optional();
export const calculatorDraftSchema = z
  .object({
    source: recipeRowSchema.transform(withoutProductionBatches).nullable(),
    name: z.string().max(200),
    rating: z.number().finite().min(0).max(5),
    steepDays: draftNumber,
    tags: z.string().max(20000),
    notes: z.string().max(100000),
    categories: z.string().max(128).array().max(2048),
    input: z
      .object({
        totalMl: draftNumber,
        targetNicMgPerMl: draftNumber,
        targetPgPct: draftNumber,
        targetVgPct: draftNumber,
        nicBaseStrength: draftNumber,
        nicBaseCarrier: z.enum(["PG", "VG", "Mixed"]),
        nicBaseDensity: draftNumber,
        nicPgPct: draftNumber.optional(),
        nicVgPct: draftNumber.optional(),
        pgDensity: draftNumber.optional(),
        vgDensity: draftNumber.optional(),
        precedence: z.enum(["PG", "VG"]).optional(),
        isPreMix: z.boolean().optional(),
        allowNicInPreMix: z.boolean().optional(),
        nicBaseOnlyMode: z.boolean().optional(),
        vpgOnlyMode: z.boolean().optional(),
        addToPremixStock: z.literal(false),
        selectedNicIngredientId: selectedId,
        selectedPgIngredientId: selectedId,
        selectedVgIngredientId: selectedId,
        selectedVpgIngredientId: selectedId
      })
      .strict()
      .refine((input) => !(input.nicBaseOnlyMode && input.vpgOnlyMode)),
    lines: z
      .object({
        id: z.string().min(1).max(260),
        aromaId: z.string().max(260),
        planned: plannedFlavorSchema.optional(),
        percent: draftNumber,
        kind: z.enum(["Flavor", "Nicotine", "PG", "VG", "Other"])
      })
      .strict()
      .refine(
        (line) => !line.planned || (line.kind === "Flavor" && line.aromaId === catalogEntryId(line.planned))
      )
      .array()
      .max(2048)
      .refine((lines) => new Set(lines.map((line) => line.id)).size === lines.length),
    startSteeping: z.literal(false),
    showVpg: z.boolean()
  })
  .strict();

export const calculatorDraftRecordSchema = z
  .object({
    version: z.literal(1),
    draft: calculatorDraftSchema,
    dirty: z.boolean()
  })
  .strict()
  .refine((value) => JSON.stringify(value).length <= 2_000_000);
export type CalculatorDraftRecord = z.infer<typeof calculatorDraftRecordSchema>;

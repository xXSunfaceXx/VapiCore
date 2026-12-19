import { randomUUID } from "node:crypto";
import type { CurrencyCode } from "../../shared/currency";
import { ingredientContextSchema } from "../../shared/application/workspace-contract";
import { recordIdSchema } from "../../shared/application/calculator-contract";
import { ingredientCurveSettingSchema, readAtfUsageCache } from "../../shared/application/atf-usage-contract";
import { parseInput, ProfileServiceError, type ProfileCommandContext } from "./profile-command-context";
import { catalogQuerySchema } from "../../shared/application/catalog-contract";
import {
  getManufacturerContext,
  changeManufacturer,
  getCategoryAdministration,
  changeCategoryAdministration,
  readCategoryIcons
} from "./administration-service";
import { getShoppingDetails, saveShoppingDetails } from "./shopping-details-service";
import { atfUsageSource } from "./atf-usage-service";
import { getShoppingIntakeContext, commitShoppingIntake } from "./shopping-intake-service";
import { searchCatalog, addCatalogToShopping } from "./catalog-service";
import { hydrateCatalogSeed } from "./catalog-seed";
import { withCatalogIngredientSummaries } from "./catalog-statistics";
import { createInventoryCommands } from "./inventory-commands";
import { applyListAction, listShopping } from "./list-actions-service";
import { addMissingShoppingFlavors } from "./shopping-missing-service";
import type { createShoppingMissingJobs } from "./shopping-missing-jobs";
import { getMetadataContext, applyMetadata } from "./metadata-service";
import { ingredientRowSchema, ingredientWriteRowSchema } from "../../shared/contracts/database-records";

type CatalogContext = ProfileCommandContext & {
  preferredCurrency: () => CurrencyCode;
  shoppingMissing: ReturnType<typeof createShoppingMissingJobs>;
  isActive: () => boolean;
  options: { catalogSeedPath?: string };
};

export function createCatalogCommands({
  run,
  requireDatabase,
  preferredCurrency,
  shoppingMissing,
  isActive,
  options
}: CatalogContext) {
  return {
    getManufacturerContext: () =>
      run(() => {
        const active = requireDatabase();
        hydrateCatalogSeed(active, options.catalogSeedPath);
        return getManufacturerContext(active);
      }),
    changeManufacturer: (input: unknown) => run(() => changeManufacturer(requireDatabase(), input)),
    getCategoryAdministration: () => run(() => getCategoryAdministration(requireDatabase())),
    changeCategoryAdministration: (input: unknown) =>
      run(() => changeCategoryAdministration(requireDatabase(), input)),
    getIngredientContext: () =>
      run(() => {
        const active = requireDatabase();
        return ingredientContextSchema.parse({
          categories: active.getCategoryCatalog(),
          categoryIcons: readCategoryIcons(active),
          manufacturers: getManufacturerContext(active).entries.map((row) => row.code),
          storage: active.listStorageContainers(),
          packageManagementEnabled: active.getPackageManagementStatus().enabled
        });
      }),
    listIngredients: () =>
      run(() => {
        const active = requireDatabase();
        return ingredientRowSchema
          .array()
          .parse(withCatalogIngredientSummaries(active, active.listIngredients()));
      }),
    saveIngredients: (input: unknown) =>
      run(() => {
        const active = requireDatabase();
        const rows = parseInput(ingredientWriteRowSchema.array().min(1).max(5000), input);
        return ingredientRowSchema
          .array()
          .parse(withCatalogIngredientSummaries(active, active.saveIngredientEdits(rows)));
      }),
    getIngredientCurve: (input: unknown) =>
      run(async () => {
        const db = requireDatabase();
        const row = db.getIngredient(parseInput(recordIdSchema, input).id);
        if (!row) throw new ProfileServiceError("INVALID_INPUT");
        const enabled = db.ingredientRecipeCurveEnabled(row.id);
        return {
          name: row.name,
          manufacturer: row.manufacturer,
          enabled,
          hasAtf: row.kind === "Flavor" && Boolean(readAtfUsageCache(row) || atfUsageSource(db, row)),
          distribution: enabled ? await db.ingredientRecipeDistribution(row) : null
        };
      }),
    setIngredientCurve: (input: unknown) =>
      run(() => {
        const { id, enabled } = parseInput(ingredientCurveSettingSchema, input);
        const db = requireDatabase();
        if (!db.getIngredient(id)) throw new ProfileServiceError("INVALID_INPUT");
        db.setIngredientRecipeCurve(id, enabled);
        return null;
      }),
    applyListAction: (input: unknown) => run(() => applyListAction(requireDatabase(), input)),
    getShoppingIntakeContext: (input: unknown) =>
      run(() => getShoppingIntakeContext(requireDatabase(), input, preferredCurrency())),
    commitShoppingIntake: (input: unknown) =>
      run(() => commitShoppingIntake(requireDatabase(), input, preferredCurrency())),
    getShoppingDetails: (input: unknown) =>
      run(() => getShoppingDetails(requireDatabase(), input, preferredCurrency())),
    saveShoppingDetails: (input: unknown) =>
      run(() => saveShoppingDetails(requireDatabase(), input, preferredCurrency())),
    listShopping: () => run(() => listShopping(requireDatabase())),
    scanMissingShoppingFlavors: (input: unknown = { requestId: randomUUID() }, ownerId = 0) =>
      shoppingMissing.scan(input, ownerId, (operation) => run(() => operation(requireDatabase())), isActive),
    getShoppingMissingProgress: (input: unknown, ownerId = 0) =>
      Promise.resolve(shoppingMissing.progress(input, ownerId)),
    cancelShoppingMissingScan: (input: unknown, ownerId = 0) =>
      Promise.resolve(shoppingMissing.cancel(input, ownerId)),
    addMissingShoppingFlavors: (input: unknown) =>
      run(() => addMissingShoppingFlavors(requireDatabase(), input, isActive)),
    searchCatalog: (input: unknown) =>
      run(() => {
        const request = parseInput(catalogQuerySchema, input);
        const active = requireDatabase();
        if (request.source !== "stash") hydrateCatalogSeed(active, options.catalogSeedPath);
        return searchCatalog(active, request);
      }),
    addCatalogToShopping: (input: unknown) => run(() => addCatalogToShopping(requireDatabase(), input)),
    ...createInventoryCommands((operation) => run(() => operation(requireDatabase()))),
    getMetadataContext: (input: unknown) =>
      run(() => getMetadataContext(requireDatabase(), input, preferredCurrency())),
    applyMetadata: (input: unknown) => run(() => applyMetadata(requireDatabase(), input, preferredCurrency()))
  };
}

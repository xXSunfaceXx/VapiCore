import type { CurrencyCode } from "./currency";
import type { ProductionBatch } from "./production-batch";
import type { StorageAssignment } from "./storage-location";

export type { ProductionBatch };
export type Carrier = "PG" | "VG" | "Mixed";
export type PremixStockUnit = "physical-ml" | "legacy-unknown";
export type RecipePackageKind = "primary" | "finished";

export type IngredientKind = "Flavor" | "Nicotine" | "Other" | "PG" | "VG";
export type { CurrencyCode } from "./currency";

type AtfFlavorUsagePoint = {
  percent: number;
  recipes: number;
};

type AtfFlavorUsageSeries = {
  total: AtfFlavorUsagePoint[];
  private: AtfFlavorUsagePoint[];
  public: AtfFlavorUsagePoint[];
};

export type AtfFlavorStats = {
  sourceUrl: string;
  fetchedAt: string;
  flavorId: number;
  flavorName: string;
  flavorSlug: string;
  vendorName: string | null;
  vendorAbbr: string | null;
  recipes: number;
  averagePercent: number;
  recMinPercent: number;
  recMaxPercent: number;
  usage: AtfFlavorUsageSeries;
};

export type AtfCatalogRow = {
  flavor_id: number;
  name: string;
  slug: string;
  vendor_name: string | null;
  vendor_abbr: string | null;
  recipes: number;
  average_percent: number;
  rec_min_percent: number;
  rec_max_percent: number;
  usage_json: string | null;
  updated_at: string;
};

export type AtfIngredientSummary = Pick<
  AtfFlavorStats,
  | "flavorId"
  | "flavorSlug"
  | "flavorName"
  | "vendorName"
  | "vendorAbbr"
  | "fetchedAt"
  | "averagePercent"
  | "recMinPercent"
  | "recMaxPercent"
>;

export type IngredientRow = {
  production_batches?: ProductionBatch[];
  id: string;
  row_revision?: number;
  name: string;
  manufacturer: string;
  kind: IngredientKind;
  carrier: Carrier;
  pg_pct: number;
  vg_pct: number;
  nic_strength_mg_ml: number | null;
  density_g_ml: number;
  user_single_pct: number | null;
  user_recommended_pct: number | null;
  user_max_pct: number | null;
  steep_days: number | null;
  steep_days_max: number | null;
  vendor: string | null;
  purchase_date: string | null;
  purchase_cost: number | null;
  purchase_volume_ml: number | null;
  cost_per_ml: number | null;
  stock_ml: number | null;
  low_stock_threshold_ml: number | null;
  storage_container_id?: string | null;
  storage_position?: string | null;
  url: string | null;
  shop_url: string | null;
  notes: string | null;
  rating: number;
  is_active: number;
  is_stashed: number;
  category: string | null;
  categories_csv: string | null;
  tags_csv?: string | null;
  atf_stats_json: string | null;
  atf_stats_updated_at: string | null;
  /** Read-only local catalog projection, never stored as a personal dosage or curve cache. */
  atf_summary?: AtfIngredientSummary;
  package_inventory_revision?: number;
  package_management_enabled?: number;
  package_count?: number;
  effective_storage_container_id?: string | null;
  package_storage_locations?: StorageAssignment[];
  effective_storage_position?: string | null;
};

export type ShoppingListRow = {
  id: string;
  row_revision: number;
  name: string;
  manufacturer: string;
  linked_ingredient_id: string | null;
  atf_flavor_id: number | null;
  atf_slug: string | null;
  shop_url: string | null;
  stock_ml: number | null;
  storage_container_id?: string | null;
  storage_position?: string | null;
  ingredient_snapshot_json: string;
  created_at: string;
  updated_at: string;
};

export type StorageContainerRow = {
  id: string;
  name: string;
  code: string;
  color: string;
  text_color?: string | null;
  ingredient_count: number;
  shopping_count: number;
  recipe_count?: number;
  liquid_count?: number;
  created_at: string;
  updated_at: string;
};

export type IngredientPackageRow = {
  id: string;
  ingredient_id: string;
  label: string;
  capacity_ml: number;
  remaining_ml: number;
  storage_container_id: string | null;
  storage_position: string | null;
  created_at: string;
  updated_at: string;
};

export type IngredientPackageInput = Pick<
  IngredientPackageRow,
  "id" | "label" | "capacity_ml" | "remaining_ml" | "storage_container_id" | "storage_position"
>;

export type IngredientPackagesSnapshot = {
  ingredient: IngredientRow;
  packages: IngredientPackageRow[];
};

export type PackageManagementStatus = {
  enabled: boolean;
  ingredientCount: number;
  packageCount: number;
};

export type RecipePackageRow = {
  id: string;
  recipe_id: string;
  inventory_kind: RecipePackageKind;
  label: string;
  capacity_ml: number;
  remaining_ml: number;
  storage_container_id: string | null;
  storage_position: string | null;
  created_at: string;
  updated_at: string;
};

export type RecipePackageInput = Pick<
  RecipePackageRow,
  | "id"
  | "inventory_kind"
  | "label"
  | "capacity_ml"
  | "remaining_ml"
  | "storage_container_id"
  | "storage_position"
>;

export type RecipePackagesSnapshot = {
  recipe: RecipeRow;
  packages: RecipePackageRow[];
};

export type RecipePackageManagementStatus = {
  enabled: boolean;
  recipeCount: number;
  packageCount: number;
};

export type RecipePackageOutputTarget = {
  mode: "new";
  inventory_kind: RecipePackageKind;
  package_id: string;
  amount_ml: number;
  expected_remaining_ml: null;
  label: string;
  capacity_ml: number;
  storage_container_id: string | null;
  storage_position: string | null;
};

export type ShoppingPackageIntakeItem = {
  shoppingId: string;
  preserveIngredientPrice?: true;
  expectedRevision: number;
  packages: IngredientPackageInput[];
};

export type ShoppingPackageIntakeCommand = {
  operationId: string;
  currency: CurrencyCode;
  items: ShoppingPackageIntakeItem[];
};

export type ShoppingRestockCommand = {
  operationId: string;
  preserveIngredientPrice?: true;
  id: string;
  expectedRevision: number;
  deltaMl: number;
  currency: CurrencyCode;
};

export type ShoppingPackageIntakeResult = {
  processedShoppingIds: string[];
  skippedShoppingIds: string[];
  ingredientIds: string[];
  createdIngredientIds: string[];
  packageCount: number;
};

export type IngredientPackageMixCommit = {
  outputIngredient: IngredientRow;
  expectedOutputRevision: number;
  outputPackage: IngredientPackageInput;
  ingredientStockUpdates: IngredientStockUpdate[];
  currency: CurrencyCode;
};

export type BaseIngredientMixCommit = IngredientPackageMixCommit & {
  operationId: string;
  packageManagementEnabled: boolean;
  expectedOutput: IngredientRow | null;
  expectedSources: IngredientRow[];
};

export type ShoppingRestockResult = {
  shoppingId: string;
  ingredientId: string;
  createdIngredient: boolean;
  stockMl: number;
};

export type StockEventRow = {
  id: number;
  item_type: "ingredient" | "recipe" | "recipe-finished" | "liquid";
  item_id: string;
  event_type: "refill" | "consume" | "adjust";
  source: string;
  before_ml: number | null;
  delta_ml: number;
  after_ml: number | null;
  created_at: string;
};

export type InventoryLedgerEventType =
  | "purchase"
  | "correction"
  | "mix-consumption"
  | "production"
  | "consumption"
  | "waste"
  | "legacy";

export type InventoryLedgerCostStatus = "known" | "unknown" | "legacy";

export type InventoryLedgerRow = {
  id: number;
  operation_id: string;
  item_type: "ingredient" | "recipe" | "recipe-finished" | "liquid";
  item_id: string;
  event_type: InventoryLedgerEventType;
  source: string;
  before_ml: number | null;
  delta_ml: number;
  after_ml: number | null;
  item_name_snapshot: string;
  item_kind_snapshot: string;
  unit_cost_micros: number | null;
  total_cost_micros: number | null;
  currency: CurrencyCode;
  cost_status: InventoryLedgerCostStatus;
  batch_id: string | null;
  created_at: string;
};

export type MixBatchRow = {
  id: string;
  recipe_id: string;
  recipe_name_snapshot: string;
  recipe_kind_snapshot: "recipe" | "premix";
  calculation_basis_ml: number;
  produced_ml: number;
  added_to_stock_ml: number;
  total_cost_micros: number;
  currency: CurrencyCode;
  cost_complete: number;
  legacy_data: number;
  mixed_at: string;
  recipe_snapshot_json: string;
  created_at: string;
};

export type MixBatchComponentRow = {
  batch_id: string;
  line_no: number;
  item_id: string | null;
  role: "recipe-line" | "premix-stock" | "nicotine-base" | "vpg-base" | "pg-base" | "vg-base";
  item_name_snapshot: string;
  manufacturer_snapshot: string;
  item_kind_snapshot: string;
  amount_ml: number;
  tracked_ml: number;
  untracked_ml: number;
  unit_cost_micros: number | null;
  total_cost_micros: number | null;
  currency: CurrencyCode;
  cost_status: InventoryLedgerCostStatus;
  component_snapshot_json: string;
};

export type MixBatchCommit = {
  batch: Omit<MixBatchRow, "created_at">;
  components: MixBatchComponentRow[];
};

export type MixBatchDetail = {
  batch: MixBatchRow;
  components: MixBatchComponentRow[];
};

export type StatisticsGranularity = "day" | "month";

export type StatisticsQuery = {
  fromDate: string | null;
  toDate: string | null;
  granularity: StatisticsGranularity;
};

export type StatisticsCostValues = {
  mixingMicros: number;
  knownComponentCount: number;
  unknownComponentCount: number;
};

export type StatisticsPremixConsumption = {
  recipeId: string;
  recipeName: string;
  ml: number;
};

export type StatisticsBucket = {
  key: string;
  consumption: {
    flavorMl: number;
    nicotineMl: number;
    pgMl: number;
    vgMl: number;
    vpgMl: number;
    premixMl: number;
    totalMl: number;
  };
  premixes: StatisticsPremixConsumption[];
  costsByCurrency: Partial<Record<CurrencyCode, StatisticsCostValues>>;
};

export type StatisticsDataset = {
  buckets: StatisticsBucket[];
  minDate: string;
  maxDate: string;
  hasUnknownCostData: boolean;
  complete: true;
  sourceRows: {
    mixBatches: number;
    mixComponents: number;
    legacyPremixEvents: number;
  };
};

export type RecipeRow = {
  production_batches?: ProductionBatch[];
  id: string;
  row_revision?: number;
  name: string;
  target_ml: number;
  target_nic_mg_ml: number;
  target_pg_pct: number;
  target_vg_pct: number;
  nic_base_strength: number;
  nic_pg_pct: number;
  nic_vg_pct: number;
  nic_base_carrier: Carrier;
  nic_base_density: number;
  precedence: "PG" | "VG";
  is_premix: number;
  allow_nic_premix: number;
  rating: number;
  steep_days: number | null;
  steep_alarm_enabled: number;
  steep_mixed_at: string | null;
  tags_csv: string | null;
  categories_csv: string | null;
  notes: string | null;
  premix_stock_ml: number | null;
  premix_track_inventory: number;
  premix_stock_unit: PremixStockUnit;
  finished_stock_ml?: number | null;
  storage_container_id?: string | null;
  storage_position?: string | null;
  package_inventory_revision?: number;
  recipe_package_management_enabled?: number;
  primary_package_count?: number;
  finished_package_count?: number;
  effective_storage_container_id?: string | null;
  effective_storage_position?: string | null;
  effective_finished_storage_container_id?: string | null;
  package_storage_locations?: StorageAssignment[];
  effective_finished_storage_position?: string | null;
  payload_json: string | null;
  updated_at: string | null;
};

export type RecipeLineRow = {
  recipe_id: string;
  line_no?: number;
  ingredient_id: string;
  percent: number;
  ingredient_snapshot_json?: string | null;
};

export type IngredientStockUpdate = {
  ingredientId: string;
  expectedStockMl: number;
  stockMl: number;
};

export type IngredientBulkStorageAssignment = {
  id: string;
  storageContainerId: string | null;
  storagePosition: string | null;
};

export type IngredientBulkUpdatePatch = {
  stockDeltaMl?: number;
  purchaseCost?: number;
  purchaseVolumeMl?: number;
  costPerMl?: number;
  storageAssignments?: IngredientBulkStorageAssignment[];
  keepPackagePositions?: true;
  rating?: number;
  categoriesCsv?: string | null;
  tagsCsv?: string | null;
};

export type IngredientBulkUpdateCommand = {
  ids: string[];
  patch: IngredientBulkUpdatePatch;
};

export type RecipeBulkUpdatePatch = {
  stockDeltaMl?: number;
  storageAssignments?: RecipeBulkStorageAssignment[];
  rating?: number;
  categoriesCsv?: string | null;
};

export type RecipeBulkStorageAssignment = {
  id: string;
  storageContainerId: string | null;
  storagePosition: string | null;
};

export type RecipeBulkUpdateCommand = {
  ids: string[];
  patch: RecipeBulkUpdatePatch;
};

export type RecordRecipeMixCommand = {
  operationId?: string;
  recipeId: string;
  amountMl: number;
  amountMode: "calculation-basis" | "produced-volume";
  startSteeping: boolean;
  deductIngredientStock?: boolean;
  outputPackage?: RecipePackageOutputTarget | null;
  currency?: CurrencyCode;
};

export type RecordRecipeOutputCommand = {
  operationId: string;
  expectedRevision: number;
  recipeId: string;
  expectedUpdatedAt: string | null;
  amountMl: number;
  startSteeping: boolean;
  outputPackage?: RecipePackageOutputTarget | null;
};

export type RecordRecipeOutputResult = {
  recipeId: string;
  stockMl: number;
  mixedAt: string | null;
  packageId: string | null;
};

export type RecipeMixStockShortageReason = "missing-selection" | "missing-stock" | "insufficient-stock";

export type RecipeMixStockShortage = {
  requirementKey?: string;
  ingredientId: string | null;
  ingredientName: string;
  manufacturer: string;
  requiredMl: number;
  availableMl: number | null;
  shortfallMl: number;
  reason: RecipeMixStockShortageReason;
};

export type RecordRecipeMixResult = {
  recipeRevision?: number;
  recipeId: string;
  mixedAt: string;
  calculationBatchMl: number;
  producedBatchMl: number;
  addToStockMl: number;
  ingredientStockUpdates: IngredientStockUpdate[];
  batchId: string;
  totalCostMicros: number;
  currency: CurrencyCode;
  costComplete: boolean;
};

export type DebugMeta = {
  enabled: boolean;
  path: string;
  fileStatus: "disabled" | "opening" | "ready" | "failed";
  droppedEntries: number;
};

export type DebugIssueReport = {
  fileName: string;
  generatedAt: string;
  content: string;
};

export type RendererErrorReport = {
  source:
    | "console-error"
    | "error-boundary"
    | "window-error"
    | "unhandled-rejection"
    | "ui-event-loop-lag"
    | "ui-long-task"
    | "ui-input-latency";
  context: string | null;
  message: string;
  stack: string | null;
  href: string | null;
  line: number | null;
  col: number | null;
  userAgent: string | null;
};

export type AtfFlavorStashExportOptions = {
  includeStock: boolean;
  includeCosts: boolean;
  includeNotes?: boolean;
};

export type RuntimeSettings = {
  networkEnabled: boolean;
  inventoryAutomationEnabled: boolean;
  statisticsEnabled: boolean;
  debugMode: boolean;
};

export type AppPreferencesMap = Record<string, string>;

export type AppDbStats = {
  ingredientsCount: number;
  recipesCount: number;
  premixesCount: number;
  dbBytes: number;
  dbCreatedAt: string | null;
  atfCatalogCount: number;
  atfCatalogUpdatedAt: string | null;
};

export type RamUsage = {
  rssBytes: number;
  measuredAt: string;
};

export type DbSecurityStatus = {
  mode: "plain" | "encrypted";
  locked: boolean;
  hasPlainFile: boolean;
  hasEncryptedFile: boolean;
  recoveryPending: boolean;
  sessionHasPassword: boolean;
  backupProtectionWarning?: "enable" | "change" | "disable";
  totpRequired?: boolean;
};

export type DbBackupEntry = {
  id: string;
  fileName: string;
  createdAt: string;
  sizeBytes: number;
  encrypted: boolean;
};

export const DB_BACKUP_INTERVALS = ["disabled", "hourly", "daily", "weekly", "monthly"] as const;
export type DbBackupInterval = (typeof DB_BACKUP_INTERVALS)[number];

export type PremixMixIngredientOption = {
  id: string;
  name: string;
  manufacturer: string;
  kind: IngredientKind;
  stockMl: number | null;
  nicStrengthMgMl: number | null;
  pgPct: number;
  vgPct: number;
};

export type PremixMixSetup = {
  recipeId: string;
  recipeName: string;
  premixStockMl: number | null;
  defaults: {
    targetMl: number;
    targetNicMgMl: number;
    targetPgPct: number;
    targetVgPct: number;
    nicBaseOnlyMode: boolean;
    selectedPgIngredientId: string | null;
    selectedVgIngredientId: string | null;
    selectedVpgIngredientId: string | null;
    selectedNicIngredientId: string | null;
  };
  options: {
    pg: PremixMixIngredientOption[];
    vg: PremixMixIngredientOption[];
    vpg: PremixMixIngredientOption[];
    nicotine: PremixMixIngredientOption[];
  };
};

export type PremixMixCommand = {
  recipeId: string;
  targetMl: number;
  targetNicMgMl: number;
  targetPgPct: number;
  targetVgPct: number;
  nicBaseOnlyMode: boolean;
  vpgOnlyMode: boolean;
  selectedPgIngredientId: string | null;
  selectedVgIngredientId: string | null;
  selectedVpgIngredientId: string | null;
  selectedNicIngredientId: string | null;
  currency?: CurrencyCode;
};

export type PremixMixCommitCommand = PremixMixCommand & {
  operationId?: string;
  previewToken: string;
  outputPackage?: RecipePackageOutputTarget | null;
};

export type PremixMixRequirement = {
  key: "premix" | "nicotine" | "pg" | "vg" | "vpg";
  itemId: string | null;
  name: string;
  manufacturer: string;
  requiredMl: number;
  availableMl: number | null;
  shortfallMl: number;
};

export type PremixMixComponent = {
  key: PremixMixRequirement["key"];
  name: string;
  manufacturer: string;
  percent: number;
  ml: number;
  grams: number;
};

export type PremixMixPreview = {
  previewToken: string;
  recipeId: string;
  recipeName: string;
  flavorPercent: number;
  requiredPremixMl: number;
  requiredPremixGrams: number;
  targetMl: number;
  achievedNicMgMl: number;
  achievedPgPct: number;
  achievedVgPct: number;
  totalGrams: number;
  stockBeforeMl: number;
  stockAfterMl: number;
  components: PremixMixComponent[];
  shortages: PremixMixRequirement[];
  errors: string[];
  canCommit: boolean;
  costMicros: number;
  currency: CurrencyCode;
  costComplete: boolean;
};

export type PremixMixResult = PremixMixPreview & {
  batchId: string;
  mixedAt: string;
};

export type PremixStockMixCommit = {
  recipeId: string;
  deductIngredientStock?: boolean;
  expectedRecipeUpdatedAt: string | null;
  expectedRecipeRevision?: number;
  expectedInventoryProfile: string;
  expectedPremixStockMl: number;
  premixStockMl: number;
  ingredientStockUpdates: IngredientStockUpdate[];
  mixBatch: MixBatchCommit;
  outputPackage?: RecipePackageOutputTarget | null;
};

export type RecipeDetail = {
  recipe: RecipeRow;
  lines: RecipeLineRow[];
} | null;

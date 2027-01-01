import type { ProfileCommand } from "../../shared/application/profile-bridge";
import {
  databaseCardIssueSchema,
  databaseFactorKindSchema
} from "../../shared/application/database-factor-contract";
import { listActionSchema } from "../../shared/application/list-actions-contract";

// Reads used for rendering, polling and draft synchronization should not drown out user actions.
const interactiveReads = new Set<ProfileCommand>([
  "getDatabaseFactorCapabilities",
  "getRecipe",
  "getLiquid",
  "getShoppingDetails",
  "getRecipeRemixContext",
  "getPremixContext",
  "getPackageContext",
  "getRecipeQrPreview"
]);
const background = new Set<ProfileCommand>([
  "reportRendererDiagnostic",
  "checkUpdatesAutomatically",
  "saveCalculatorDraft",
  "searchCatalog",
  "releaseAromaMap",
  "previewPremixMix",
  "previewRecipeRemix",
  "cancelDatabaseFactor",
  "clearDiagnosticLog"
]);
const nullablePickers = new Set<ProfileCommand>([
  "pickDatabaseImport",
  "pickProfileLocation",
  "pickTranslation",
  "pickCategoryIcon",
  "pickRecipeQrImage",
  "pickExchangeFile",
  "pickRecipeImportFolder",
  "prepareRecipeInput",
  "exportExchangeFile",
  "importOpenPgpCertificate"
]);
const booleanPickers = new Set<ProfileCommand>([
  "saveDiagnosticReport",
  "exportStatistics",
  "exportTranslationTemplate",
  "finishRecipeQr",
  "printLabels",
  "saveImportTemplate"
]);

export const diagnosticCardIssues = [
  "keyring-unavailable",
  "no-card",
  ...databaseCardIssueSchema.options
] as const;
export const diagnosticListActions = listActionSchema.options;
export const diagnosticActionEvents = [
  "action:started",
  "action:completed",
  "action:cancelled",
  "action:attention"
] as const;
type ActionEvent = (typeof diagnosticActionEvents)[number];
type ActionRecord = (level: "INFO" | "WARN", event: ActionEvent, detail: object) => void;

const field = (value: unknown, key: string): unknown =>
  value && typeof value === "object" && Object.hasOwn(value, key)
    ? (value as Record<string, unknown>)[key]
    : undefined;

export function diagnosticAction(command: ProfileCommand, request: unknown) {
  if (
    background.has(command) ||
    command.startsWith("list") ||
    (command.startsWith("get") && !interactiveReads.has(command))
  )
    return null;
  const method =
    command === "prepareDatabaseFactor"
      ? databaseFactorKindSchema.safeParse(field(request, "kind")).data
      : command === "importOpenPgpCertificate" || command === "getDatabaseFactorCapabilities"
        ? "openpgp"
        : undefined;
  const action =
    command === "applyListAction" ? listActionSchema.safeParse(field(request, "action")).data : undefined;
  return { channel: "app:" + command, ...(method && { method }), ...(action && { action }) };
}

export function recordActionResult(
  write: ActionRecord,
  command: ProfileCommand,
  detail: NonNullable<ReturnType<typeof diagnosticAction>>,
  result: unknown
) {
  if (command === "stepRecipeImportFolder" && field(result, "phase") === "running") return;
  if (command === "getDatabaseFactorCapabilities") {
    const cards = field(result, "cards");
    const issue = databaseCardIssueSchema.safeParse(field(result, "cardIssue")).data;
    const reason =
      field(result, "openpgp") === false
        ? "keyring-unavailable"
        : issue
          ? issue
          : Array.isArray(cards) && cards.length === 0
            ? "no-card"
            : undefined;
    if (reason) {
      write("WARN", "action:attention", { ...detail, reason });
      return;
    }
  }
  const cancelled =
    (nullablePickers.has(command) && result === null) ||
    (booleanPickers.has(command) && result === false) ||
    (command === "exportDatabaseBackupZip" && field(result, "saved") === false) ||
    field(result, "status") === "cancelled" ||
    field(result, "phase") === "cancelled";
  write("INFO", cancelled ? "action:cancelled" : "action:completed", detail);
}

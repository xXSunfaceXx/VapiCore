import { z } from "zod";
import type { VapiDB } from "../db";
import {
  RECIPE_FOLDER_MAX_FILES,
  recipeFolderStateSchema,
  type RecipeFolderState
} from "../../shared/application/recipe-folder-contract";

const fileState = recipeFolderStateSchema.shape.files.element;
const index = z
  .number()
  .int()
  .min(0)
  .max(RECIPE_FOLDER_MAX_FILES - 1);
const compactReceipt = recipeFolderStateSchema
  .pick({ token: true, phase: true, step: true, imported: true, skipped: true, renamed: true })
  .extend({ version: z.literal(2), file: index, row: fileState });
const manifest = z.strictObject({ version: z.literal(2), state: recipeFolderStateSchema });
const completedFile = z.strictObject({
  version: z.literal(2),
  token: z.uuid(),
  file: index,
  row: fileState
});
const manifestKey = (token: string) => `recipe-folder-manifest:v2:${token}`;
const fileKey = (token: string, file: number) => `recipe-folder-file:v2:${token}:${file}`;
const invalid = () => new Error("Invalid immutable recipe folder receipt.");

function writeImmutable(database: VapiDB, key: string, value: unknown) {
  const bytes = JSON.stringify(value);
  const previous = database.getAppState(key);
  if (previous !== null && previous !== bytes) throw invalid();
  if (previous === null) database.setAppState(key, bytes);
}

/** Called inside the same transaction as the recipes and the operation receipt. */
export function recordRecipeFolderReceipt(
  database: VapiDB,
  before: RecipeFolderState,
  after: RecipeFolderState,
  file: number
) {
  if (before.step === 0) {
    if (before.phase !== "ready") throw invalid();
    writeImmutable(database, manifestKey(before.token), manifest.parse({ version: 2, state: before }));
  }
  const row = after.files[file];
  if (!row || after.token !== before.token || after.step !== before.step + 1) throw invalid();
  if (row.status === "done" || row.status === "failed")
    writeImmutable(
      database,
      fileKey(after.token, file),
      completedFile.parse({ version: 2, token: after.token, file, row })
    );
  return compactReceipt.parse({
    version: 2,
    token: after.token,
    phase: after.phase,
    step: after.step,
    imported: after.imported,
    skipped: after.skipped,
    renamed: after.renamed,
    file,
    row
  });
}

/** Replays historical responses from immutable records, never from the live job or recipes. */
export function restoreRecipeFolderReceipt(database: VapiDB, stored: unknown): RecipeFolderState {
  if (typeof stored !== "object" || stored === null || !("version" in stored))
    return recipeFolderStateSchema.parse(stored);
  const receipt = compactReceipt.parse(stored);
  const initial = manifest.parse(JSON.parse(database.getAppState(manifestKey(receipt.token)) ?? "null"));
  const state = initial.state;
  if (
    state.token !== receipt.token ||
    state.phase !== "ready" ||
    state.step !== 0 ||
    receipt.file >= state.files.length
  )
    throw invalid();
  // Files run sequentially. Earlier files are immutable, later files were still pending at this step.
  for (let file = 0; file < receipt.file; file++) {
    const completed = completedFile.parse(
      JSON.parse(database.getAppState(fileKey(receipt.token, file)) ?? "null")
    );
    if (
      completed.token !== receipt.token ||
      completed.file !== file ||
      completed.row.name !== state.files[file]!.name ||
      (completed.row.status !== "done" && completed.row.status !== "failed")
    )
      throw invalid();
    state.files[file] = completed.row;
  }
  if (receipt.row.name !== state.files[receipt.file]!.name) throw invalid();
  state.files[receipt.file] = receipt.row;
  return recipeFolderStateSchema.parse({
    ...state,
    phase: receipt.phase,
    step: receipt.step,
    imported: receipt.imported,
    skipped: receipt.skipped,
    renamed: receipt.renamed
  });
}

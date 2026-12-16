export const MAX_IMPORT_ROWS = 50_000;
export const MAX_RECIPE_IMPORT_ROWS = 5_000;

const MIB = 1024 * 1024;

export const IMPORT_FILE_LIMIT_BYTES = {
  recipe: {
    ".json": 10 * MIB,
    ".csv": 10 * MIB
  },
  stash: {
    ".json": 10 * MIB,
    ".csv": 5 * MIB
  }
} as const;

export type ImportFileScope = keyof typeof IMPORT_FILE_LIMIT_BYTES;

export const importFileLimitBytes = (scope: ImportFileScope, extensionRaw: string) => {
  const extension = extensionRaw.trim().toLowerCase() as ".json" | ".csv";
  return IMPORT_FILE_LIMIT_BYTES[scope][extension] ?? 0;
};

export const assertImportRowLimit = (rowCount: number, label: string, maxRows = MAX_IMPORT_ROWS) => {
  if (rowCount > maxRows) {
    throw new Error(`${label}: errors.importTooManyRows (maximum ${maxRows} rows).`);
  }
};

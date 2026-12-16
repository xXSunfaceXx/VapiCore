export type ImportEntityKind = "ingredients" | "recipe";

export type ImportKindMismatch = {
  expected: ImportEntityKind;
  detected: ImportEntityKind;
};

export const IMPORT_KIND_MISMATCH_MARKER = "VAPICORE_IMPORT_KIND_MISMATCH:";

export const createImportKindMismatchError = (expected: ImportEntityKind, detected: ImportEntityKind) =>
  new Error(`${IMPORT_KIND_MISMATCH_MARKER}${encodeURIComponent(JSON.stringify({ expected, detected }))}`);

export const parseImportKindMismatch = (value: unknown): ImportKindMismatch | null => {
  const message = value instanceof Error ? value.message : String(value ?? "");
  const markerIndex = message.indexOf(IMPORT_KIND_MISMATCH_MARKER);
  if (markerIndex < 0) return null;
  const encoded = message.slice(markerIndex + IMPORT_KIND_MISMATCH_MARKER.length).split(/\s/, 1)[0] ?? "";
  if (!encoded) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(encoded)) as Partial<ImportKindMismatch>;
    const expected = parsed.expected;
    const detected = parsed.detected;
    if (expected !== "ingredients" && expected !== "recipe") return null;
    if (detected !== "ingredients" && detected !== "recipe") return null;
    return { expected, detected };
  } catch {
    return null;
  }
};

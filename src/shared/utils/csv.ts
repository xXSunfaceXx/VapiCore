import { encodeUserError } from "../user-error";

export const parseDedupCsv = (
  value: string | null | undefined,
  opts: { separator?: string; max?: number; normalize?: (s: string) => string } = {}
): string[] => {
  const separator = opts.separator ?? ",";
  const raw = String(value ?? "")
    .split(separator)
    .map((part) => part.trim())
    .filter(Boolean);
  const max = Number.isFinite(Number(opts.max)) ? Math.max(1, Math.trunc(Number(opts.max))) : Number.POSITIVE_INFINITY;
  const normalize = opts.normalize ?? ((entry: string) => entry);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const token of raw) {
    const normalized = normalize(token);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
    if (out.length >= max) break;
  }
  return out;
};

export const parseCsvTable = (raw: string, delimiter = ",", strict = false, recordOffset = 0): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  let afterQuote = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inQuotes) {
      if (ch === '"') {
        const next = raw[i + 1];
        if (next === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
          afterQuote = true;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      if (strict && (cell.length > 0 || afterQuote))
        throw csvImportError(rows.length + 1 + recordOffset, "unexpected quote.");
      inQuotes = true;
      continue;
    }
    if (strict && afterQuote && ch !== delimiter && ch !== "\n" && ch !== "\r") {
      throw csvImportError(rows.length + 1 + recordOffset, "unexpected text after quoted field.");
    }
    if (ch === delimiter) {
      row.push(cell);
      cell = "";
      afterQuote = false;
      continue;
    }
    if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && raw[i + 1] === "\n") {
        i += 1;
      }
      row.push(cell);
      if (row.some((value) => value.trim().length > 0)) {
        rows.push(row);
      }
      row = [];
      cell = "";
      afterQuote = false;
      continue;
    }
    cell += ch;
  }
  if (strict && inQuotes) throw csvImportError(rows.length + 1 + recordOffset, "unclosed quoted field.");
  row.push(cell);
  if (row.some((value) => value.trim().length > 0)) {
    rows.push(row);
  }
  return rows;
};

export const splitCsvRecords = (raw: string): string[] => {
  const records: string[] = [];
  let start = 0;
  let quoted = false;
  for (let index = 0; index < raw.length; index += 1) {
    const character = raw[index];
    if (character === '"') {
      if (quoted && raw[index + 1] === '"') index += 1;
      else quoted = !quoted;
    } else if (!quoted && (character === "\n" || character === "\r")) {
      const record = raw.slice(start, index);
      if (record.trim()) records.push(record);
      if (character === "\r" && raw[index + 1] === "\n") index += 1;
      start = index + 1;
    }
  }
  if (quoted) throw csvImportError(records.length + 1, "unclosed quoted field.");
  if (raw.slice(start).trim()) records.push(raw.slice(start));
  return records;
};

export const normalizeCsvHeaderKey = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");

export const readCsvCell = (cells: string[], index: number) =>
  index >= 0 && index < cells.length ? (cells[index] ?? "") : "";

const NAMED_HTML_ENTITIES: Readonly<Record<string, string>> = Object.freeze({
  quot: '"',
  apos: "'",
  amp: "&",
  lt: "<",
  gt: ">"
});

const decodeNumericHtmlEntity = (match: string, rawCodePoint: string, radix: number): string => {
  const codePoint = Number.parseInt(rawCodePoint, radix);
  const isSurrogate = codePoint >= 0xd800 && codePoint <= 0xdfff;
  if (!Number.isSafeInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff || isSurrogate) {
    return match;
  }
  return String.fromCodePoint(codePoint);
};

export const decodeHtmlEntities = (value: string) =>
  value.replace(
    /&#x([0-9a-f]+);|&#([0-9]+);|&(quot|apos|amp|lt|gt);/gi,
    (match, hexadecimal: string | undefined, decimal: string | undefined, named: string | undefined) => {
      if (hexadecimal !== undefined) return decodeNumericHtmlEntity(match, hexadecimal, 16);
      if (decimal !== undefined) return decodeNumericHtmlEntity(match, decimal, 10);
      return named === undefined ? match : (NAMED_HTML_ENTITIES[named.toLowerCase()] ?? match);
    }
  );
export const csvImportError = (row: number, reason: string) =>
  new Error(`CSV record ${row}: ${reason} ${encodeUserError({ code: "IMPORT_CSV_INVALID", params: { row } })}`);

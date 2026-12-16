import { decodeHtmlEntities } from "../shared/utils/csv";

export type ElrRecipeCopyFormat = "bbcode" | "html" | "markdown" | "text";

export type ParsedElrRecipeLine = {
  name: string;
  manufacturer: string;
  percent: number;
};

export type ParsedElrRecipe = {
  format: ElrRecipeCopyFormat;
  name: string;
  canonicalUrl: string | null;
  recipeId: string | null;
  lines: ParsedElrRecipeLine[];
};

const ELR_ALLOWED_HOSTS = new Set(["e-liquid-recipes.com", "www.e-liquid-recipes.com"]);
const PERCENT_PATTERN = "(?:\\d+(?:[.,]\\d+)?|[.,]\\d+)";

const normalizeCopiedText = (value: string) =>
  decodeHtmlEntities(String(value ?? "").replace(/&nbsp;/gi, " "))
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();

const stripHtml = (value: string) =>
  normalizeCopiedText(
    String(value ?? "")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  );

const stripBbcode = (value: string) => normalizeCopiedText(String(value ?? "").replace(/\[[^\]]+]/g, " "));

const parsePercent = (value: string) => {
  const normalized = normalizeCopiedText(value).replace(/%$/, "").replace(",", ".");
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 100) {
    throw new Error(`ELR recipe import: invalid ingredient percentage '${value.trim()}'.`);
  }
  return parsed;
};

const parseFlavorLabel = (value: string): Omit<ParsedElrRecipeLine, "percent"> => {
  const normalized = normalizeCopiedText(value);
  const match = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(normalized);
  const name = normalizeCopiedText(match?.[1] ?? "");
  const manufacturer = normalizeCopiedText(match?.[2] ?? "");
  if (!name || !manufacturer) {
    throw new Error(`ELR recipe import: ingredient manufacturer suffix is missing in '${normalized}'.`);
  }
  return { name, manufacturer };
};

const makeLine = (label: string, percentage: string): ParsedElrRecipeLine => ({
  ...parseFlavorLabel(label),
  percent: parsePercent(percentage)
});

const parseBbcodeLines = (raw: string) => {
  const lines: ParsedElrRecipeLine[] = [];
  const rowPattern = /\[TR]\s*\[TD]([\s\S]*?)\[\/TD]\s*\[TD]([\s\S]*?)\[\/TD]\s*\[\/TR]/gi;
  for (const match of raw.matchAll(rowPattern)) {
    lines.push(makeLine(stripBbcode(match[1] ?? ""), stripBbcode(match[2] ?? "")));
  }
  return lines;
};

const parseHtmlLines = (raw: string) => {
  const lines: ParsedElrRecipeLine[] = [];
  for (const row of raw.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = Array.from((row[1] ?? "").matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi));
    if (cells.length < 2) continue;
    lines.push(makeLine(stripHtml(cells[0]?.[1] ?? ""), stripHtml(cells[1]?.[1] ?? "")));
  }
  return lines;
};

const parseMarkdownLines = (raw: string) => {
  const lines: ParsedElrRecipeLine[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^\|/, "").replace(/\|$/, "");
    const separator = line.lastIndexOf("|");
    if (separator < 0) continue;
    const label = line.slice(0, separator).trim();
    const percentage = line.slice(separator + 1).trim();
    if (!new RegExp(`^${PERCENT_PATTERN}%?$`).test(percentage)) continue;
    if (/^ingredient$/i.test(label)) continue;
    lines.push(makeLine(label, percentage));
  }
  return lines;
};

const parseTextLines = (raw: string) => {
  const lines: ParsedElrRecipeLine[] = [];
  const linePattern = new RegExp(`^\\s*(${PERCENT_PATTERN})\\s*%\\s+(.+?)\\s*$`, "i");
  for (const rawLine of raw.split(/\r?\n/)) {
    const match = linePattern.exec(rawLine);
    if (!match) continue;
    lines.push(makeLine(match[2] ?? "", match[1] ?? ""));
  }
  return lines;
};

const extractBbcodeTitle = (raw: string) => {
  const match = /\[url=(?:"[^"]*"|'[^']*'|[^\]]+)]([\s\S]*?)\[\/url]/i.exec(raw);
  return stripBbcode(match?.[1] ?? "");
};

const extractHtmlTitle = (raw: string) => {
  const match = /<h[12]\b[^>]*>([\s\S]*?)<\/h[12]>/i.exec(raw);
  return stripHtml(match?.[1] ?? "");
};

const extractMarkdownTitle = (raw: string) => {
  const match = /\*\*\[([^\]]+)]\(https?:\/\/[^)]+\)\*\*/i.exec(raw) ?? /^\s*#+\s+(.+)$/m.exec(raw);
  return normalizeCopiedText(match?.[1] ?? "")
    .replace(/[*_`]+/g, "")
    .trim();
};

const extractTextTitle = (raw: string) => {
  for (const rawLine of raw.split(/\r?\n/).slice(0, 20)) {
    const match = /^\s*(.+?)\s*:\s*https?:\/\/\S+\s*$/i.exec(rawLine);
    const title = normalizeCopiedText(match?.[1] ?? "");
    if (title) return title;
  }
  return "";
};

const canonicalizeElrUrl = (value: string) => {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (parsed.protocol.toLowerCase() !== "https:") return null;
  if (!ELR_ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) return null;
  if (parsed.port || parsed.username || parsed.password) return null;
  const pathMatch = /^\/recipe\/(\d+)(?:\/[^/?#]*)?\/?$/.exec(parsed.pathname);
  if (!pathMatch) return null;
  const pathname = parsed.pathname.replace(/\/+$/, "");
  return {
    url: `https://e-liquid-recipes.com${pathname}`,
    recipeId: pathMatch[1] ?? null
  };
};

const findCanonicalElrUrl = (raw: string) => {
  const decoded = decodeHtmlEntities(raw.replace(/&nbsp;/gi, " "));
  for (const match of decoded.matchAll(/https:\/\/[^\s<>"'[\]()]+/gi)) {
    const canonical = canonicalizeElrUrl(match[0]);
    if (canonical) return canonical;
  }
  return null;
};

export const parseElrRecipeText = (rawValue: string): ParsedElrRecipe => {
  const raw = String(rawValue ?? "").trim();
  if (!raw) {
    throw new Error("ELR recipe import: copied recipe text is empty.");
  }

  let format: ElrRecipeCopyFormat;
  let name: string;
  let lines: ParsedElrRecipeLine[];
  if (/\[TR]\s*\[TD]/i.test(raw)) {
    format = "bbcode";
    name = extractBbcodeTitle(raw);
    lines = parseBbcodeLines(raw);
  } else if (/<tr\b[^>]*>[\s\S]*?<td\b/i.test(raw)) {
    format = "html";
    name = extractHtmlTitle(raw);
    lines = parseHtmlLines(raw);
  } else if (/^\s*Ingredient\s*\|\s*%\s*$/im.test(raw)) {
    format = "markdown";
    name = extractMarkdownTitle(raw);
    lines = parseMarkdownLines(raw);
  } else {
    format = "text";
    name = extractTextTitle(raw);
    lines = parseTextLines(raw);
  }

  if (!name) {
    throw new Error("ELR recipe import: recipe title could not be detected.");
  }
  if (lines.length === 0) {
    throw new Error("ELR recipe import: no ingredient rows could be detected.");
  }

  const canonical = findCanonicalElrUrl(raw);
  return {
    format,
    name,
    canonicalUrl: canonical?.url ?? null,
    recipeId: canonical?.recipeId ?? null,
    lines
  };
};

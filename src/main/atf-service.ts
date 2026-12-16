import { net } from "electron";
import { z } from "zod";
import type { AtfCatalogRow, AtfFlavorStats } from "../shared/types";
import { formatError } from "../shared/utils/error-format";
import { toFiniteNumber } from "../shared/utils/math";
import { ATF_REQUEST_USER_AGENT } from "./atf-request-identity";
import { parseAtfCatalogResponse, parseAtfCurveResponse } from "./atf-catalog-graphql";
import { atfFlavorStatsSchema, atfUsageSeriesSchema } from "../shared/contracts/atf-stats";
import {
  ATF_HTML_RESPONSE_MAX_BYTES,
  ATF_JSON_RESPONSE_MAX_BYTES,
  AtfRequestError,
  fetchAtfText,
  parseAtfGraphqlResponse,
  throwAtfHttpError,
  type AtfRequestOptions
} from "./atf-http";

type AtfServiceOptions = Omit<AtfRequestOptions, "fetchImpl"> & { fetchImpl?: typeof fetch };

const ATF_ALLOWED_HOSTS = new Set(["alltheflavors.com", "www.alltheflavors.com"]);
const ATF_DEFAULT_GRAPHQL_ENDPOINT = "https://alltheflavors.com/api";
const ATF_REQUEST_TIMEOUT_MS = 15000;
const resolveAtfGraphqlEndpoint = () => {
  const envValue = (process.env.VAPICORE_ATF_API_URL ?? "").trim();
  if (!envValue) return ATF_DEFAULT_GRAPHQL_ENDPOINT;
  try {
    const parsed = new URL(envValue);
    const protocol = parsed.protocol.toLowerCase();
    const host = parsed.hostname.toLowerCase();
    if (protocol !== "https:") return ATF_DEFAULT_GRAPHQL_ENDPOINT;
    if (!ATF_ALLOWED_HOSTS.has(host)) return ATF_DEFAULT_GRAPHQL_ENDPOINT;
    if (parsed.username || parsed.password || parsed.port) return ATF_DEFAULT_GRAPHQL_ENDPOINT;
    return parsed.toString();
  } catch {
    return ATF_DEFAULT_GRAPHQL_ENDPOINT;
  }
};
const ATF_GRAPHQL_ENDPOINT = resolveAtfGraphqlEndpoint();
const getAtfGraphqlHeaders = () => ({
  "content-type": "application/json",
  accept: "application/json",
  "user-agent": ATF_REQUEST_USER_AGENT
});
const ATF_ACCESS_BLOCK_MARKERS = [
  "Access Blocked",
  "blocked due suspicious activity",
  "Contact support@alltheflavors.com"
] as const;
const ATF_HTML_HINT_MARKERS = ["<!DOCTYPE html", "<html", "<body"] as const;

const normalizeAtfUsageSeries = (raw: unknown) => {
  const parsed = atfUsageSeriesSchema.safeParse(raw ?? []);
  if (!parsed.success) throw new AtfRequestError("invalid-response", "ATF stats: invalid usage series.");
  return parsed.data.sort((left, right) => left.percent - right.percent);
};

const buildAtfStatsCandidate = (input: {
  sourceUrl: string;
  fetchedAt: string;
  flavorId: unknown;
  flavorName: unknown;
  flavorSlug: unknown;
  vendorName: unknown;
  vendorAbbr: unknown;
  recipes: unknown;
  averageMillipercent: unknown;
  recMinMillipercent: unknown;
  recMaxMillipercent: unknown;
  flavorUsage: unknown;
}): AtfFlavorStats => {
  const usageRaw = input.flavorUsage as Record<string, unknown> | null | undefined;
  if (!usageRaw || ![usageRaw.total, usageRaw.private, usageRaw.public].every(Array.isArray)) {
    throw new AtfRequestError("invalid-response", "ATF stats: missing usage series.");
  }
  const normalizedVendorName = typeof input.vendorName === "string" ? input.vendorName.trim() || null : null;
  const normalizedVendorAbbr = typeof input.vendorAbbr === "string" ? input.vendorAbbr.trim() || null : null;
  return {
    sourceUrl: input.sourceUrl,
    fetchedAt: input.fetchedAt,
    flavorId: toFiniteNumber(input.flavorId, Number.NaN),
    flavorName: String(input.flavorName ?? "").trim(),
    flavorSlug: String(input.flavorSlug ?? "").trim(),
    vendorName: normalizedVendorName,
    vendorAbbr: normalizedVendorAbbr,
    recipes: toFiniteNumber(input.recipes ?? 0, Number.NaN),
    averagePercent: toFiniteNumber(input.averageMillipercent ?? 0, Number.NaN) / 1000,
    recMinPercent: toFiniteNumber(input.recMinMillipercent ?? 0, Number.NaN) / 1000,
    recMaxPercent: toFiniteNumber(input.recMaxMillipercent ?? 0, Number.NaN) / 1000,
    usage: {
      total: normalizeAtfUsageSeries(usageRaw.total),
      private: normalizeAtfUsageSeries(usageRaw.private),
      public: normalizeAtfUsageSeries(usageRaw.public)
    }
  };
};

const parseAtfStatsFromHtml = (html: string, sourceUrl: string): AtfFlavorStats => {
  const remixContextJson = extractRemixContextJson(html);
  if (!remixContextJson) {
    throw new Error("ATF stats data not found (missing remixContext).");
  }
  let remixContext: unknown;
  try {
    remixContext = JSON.parse(remixContextJson);
  } catch {
    throw new Error("ATF stats data could not be parsed (JSON error).");
  }
  const remix = remixContext as {
    state?: {
      loaderData?: {
        [key: string]: {
          data?: {
            flavor?: Record<string, unknown>;
          };
        };
      };
    };
  };
  const flavor = remix?.state?.loaderData?.["routes/flavor_.$slug"]?.data?.flavor;
  if (!flavor) {
    throw new Error("ATF flavor data missing in page response.");
  }
  const flavorId = Math.max(0, Math.trunc(toFiniteNumber(flavor.id, 0)));
  const flavorName = String(flavor.name ?? "").trim();
  const flavorSlug = String(flavor.slug ?? "").trim();
  if (!flavorName || !flavorSlug) {
    throw new Error("ATF flavor data is incomplete (missing name/slug).");
  }
  const statsCandidate = buildAtfStatsCandidate({
    sourceUrl,
    fetchedAt: new Date().toISOString(),
    flavorId,
    flavorName,
    flavorSlug,
    vendorName: (flavor.Vendor as { name?: unknown } | undefined)?.name ?? null,
    vendorAbbr: (flavor.Vendor as { abbreviation?: unknown } | undefined)?.abbreviation ?? null,
    recipes: flavor.recipes,
    averageMillipercent: flavor.averageMillipercent,
    recMinMillipercent: flavor.recMinMillipercent,
    recMaxMillipercent: flavor.recMaxMillipercent,
    flavorUsage: flavor.flavorUsage
  });
  const parsed = atfFlavorStatsSchema.safeParse(statsCandidate);
  if (!parsed.success) {
    throw new Error("ATF stats data is invalid.");
  }
  return parsed.data;
};

const mergeCookiePair = (currentCookieHeader: string, nextCookiePair: string | null) => {
  if (!nextCookiePair) return currentCookieHeader;
  const trimmed = nextCookiePair.trim();
  if (!trimmed || !trimmed.includes("=")) return currentCookieHeader;
  const cookieName = trimmed.split("=", 1)[0];
  const existing = currentCookieHeader
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !part.startsWith(`${cookieName}=`));
  existing.push(trimmed);
  return existing.join("; ");
};

const readSetCookiePairs = (response: Response) => {
  const getSetCookie = (response.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  if (typeof getSetCookie === "function") {
    return getSetCookie.call(response.headers);
  }
  const header = response.headers.get("set-cookie");
  return header ? [header] : [];
};

const postAtfGraphql = async (
  payload: {
    operationName: string;
    variables: Record<string, unknown>;
    query: string;
  },
  opts: AtfServiceOptions & { requestLabel: string }
) => {
  return await fetchAtfText(
    ATF_GRAPHQL_ENDPOINT,
    { method: "POST", headers: getAtfGraphqlHeaders(), body: JSON.stringify(payload) },
    {
      ...opts,
      label: opts.requestLabel,
      timeoutMs: ATF_REQUEST_TIMEOUT_MS,
      maxBytes: ATF_JSON_RESPONSE_MAX_BYTES,
      fetchImpl: opts.fetchImpl ?? (net.fetch.bind(net) as typeof fetch)
    }
  );
};

const extractRemixContextJson = (html: string) => {
  const marker = "window.__remixContext";
  const markerIdx = html.indexOf(marker);
  if (markerIdx < 0) return "";
  const equalsIdx = html.indexOf("=", markerIdx);
  if (equalsIdx < 0) return "";
  const startIdx = html.indexOf("{", equalsIdx);
  if (startIdx < 0) return "";

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let idx = startIdx; idx < html.length; idx += 1) {
    const ch = html[idx];
    if (inString) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{") {
      depth += 1;
      continue;
    }
    if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return html.slice(startIdx, idx + 1);
      }
    }
  }
  return "";
};

const includesMarker = (haystack: string, markers: readonly string[]) => {
  const text = haystack.toLowerCase();
  return markers.some((marker) => text.includes(marker.toLowerCase()));
};

const isAtfAccessBlockedBody = (bodyText: string) =>
  includesMarker(bodyText, ATF_ACCESS_BLOCK_MARKERS) && includesMarker(bodyText, ATF_HTML_HINT_MARKERS);

const isLikelyHtml = (bodyText: string) => includesMarker(bodyText, ATF_HTML_HINT_MARKERS);

const ensureAtfBodyIsUsable = (bodyText: string, contextLabel: string) => {
  if (isAtfAccessBlockedBody(bodyText)) {
    throw new Error(
      `${contextLabel}: access from the current IP/environment is blocked. Please retry from a local user network or contact support@alltheflavors.com.`
    );
  }
};

export const buildAtfFlavorUrlFromSlug = (slugValue: string) =>
  `https://alltheflavors.com/flavor/${encodeURIComponent(slugValue.trim())}`;

const extractAtfFlavorSlugFromUrl = (sourceUrl: string) => {
  const parsed = new URL(sourceUrl);
  const parts = parsed.pathname.split("/").filter(Boolean);
  if (parts.length >= 2 && parts[0]?.toLowerCase() === "flavor") {
    return decodeURIComponent(parts[1] ?? "").trim();
  }
  return "";
};

const ATF_FLAVOR_STATS_QUERY = `
query AtfFlavorStatsBySlug($slug: String!) {
  flavor(slug: $slug) {
    id
    name
    slug
    recipes
    averageMillipercent
    recMinMillipercent
    recMaxMillipercent
    flavorUsage
    Vendor {
      name
      abbreviation
    }
  }
}
`;

const ATF_CATALOG_QUERY = `
query AtfCatalogPage($limit: Int!, $offset: Int!, $sort: SortMultiple) {
  flavors(limit: $limit, offset: $offset, sort: $sort) {
    totalCount
    count
    nodes {
      id
      name
      slug
      Vendor {
        name
        abbreviation
      }
    }
  }
}
`;

const atfCatalogNodeSchema = z
  .object({
    id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    name: z.string().trim().min(1).max(512),
    slug: z
      .string()
      .trim()
      .min(1)
      .max(512)
      .refine((value) => {
        try {
          encodeURIComponent(value);
          return true;
        } catch {
          return false;
        }
      }),
    recipes: z.unknown().optional(),
    averageMillipercent: z.unknown().optional(),
    recMinMillipercent: z.unknown().optional(),
    recMaxMillipercent: z.unknown().optional(),
    flavorUsage: z.unknown().optional(),
    Vendor: z
      .object({
        name: z.string().max(256).optional().nullable(),
        abbreviation: z.string().max(256).optional().nullable()
      })
      .optional()
      .nullable()
  })
  .strip();

const atfCatalogIdentitySchema = z.object({ id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) });

const atfCatalogNumericStatisticsSchema = z.object({
  recipes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  averageMillipercent: z.number().finite(),
  recMinMillipercent: z.number().finite(),
  recMaxMillipercent: z.number().finite()
});

const atfCatalogPageSchema = z
  .object({
    data: z.object({
      flavors: z
        .object({
          totalCount: z.number().int().nonnegative().max(1_000_000),
          nodes: z.array(z.unknown()).max(200)
        })
        .strip()
    }),
    errors: z.array(z.object({ message: z.string().optional() }).passthrough()).optional()
  })
  .passthrough();

export type AtfCatalogPage = {
  totalCount: number;
  nodes: AtfCatalogRow[];
  entryIds: (number | null)[];
  skippedEntries: number;
  unavailableStatistics: number[];
  missingCurves: number[];
};

const readCatalogStatistics = (node: z.infer<typeof atfCatalogNodeSchema>): AtfFlavorStats | null => {
  const numeric = atfCatalogNumericStatisticsSchema.safeParse(node);
  if (!numeric.success) return null;
  try {
    const candidate = buildAtfStatsCandidate({
      sourceUrl: buildAtfFlavorUrlFromSlug(node.slug),
      fetchedAt: new Date().toISOString(),
      flavorId: node.id,
      flavorName: node.name,
      flavorSlug: node.slug,
      vendorName: node.Vendor?.name,
      vendorAbbr: node.Vendor?.abbreviation,
      ...numeric.data,
      flavorUsage: node.flavorUsage
    });
    const validated = atfFlavorStatsSchema.safeParse(candidate);
    return validated.success && candidate.recMinPercent <= candidate.recMaxPercent ? validated.data : null;
  } catch (error) {
    if (!(error instanceof AtfRequestError) || error.kind !== "invalid-response") throw error;
    return null;
  }
};

const withCatalogStatistics = (row: AtfCatalogRow, stats: AtfFlavorStats): AtfCatalogRow => ({
  ...row,
  recipes: stats.recipes,
  average_percent: stats.averagePercent,
  rec_min_percent: stats.recMinPercent,
  rec_max_percent: stats.recMaxPercent,
  usage_json: JSON.stringify(stats.usage),
  updated_at: stats.fetchedAt
});

export const ATF_CURVE_BATCH_SIZE = 20;

/** The list resolver omits usage. Read real curves by public slug, in bounded alias batches. */
export const fetchAtfCatalogCurves = async (
  rows: readonly AtfCatalogRow[],
  opts: AtfServiceOptions
): Promise<AtfCatalogRow[]> => {
  if (rows.length < 1 || rows.length > ATF_CURVE_BATCH_SIZE) throw new Error("Invalid ATF curve batch size.");
  const aliases = rows.map((_, index) => `flavor${index}`);
  const definitions = rows.map((_, index) => `$slug${index}: String!`).join(", ");
  const query = `query AtfCatalogCurves(${definitions}) {\n${aliases
    .map(
      (alias, index) =>
        `  ${alias}: flavor(slug: $slug${index}) { id name slug recipes averageMillipercent recMinMillipercent recMaxMillipercent flavorUsage Vendor { name abbreviation } }`
    )
    .join("\n")}\n}`;
  const { response, text, retryAfterAt } = await postAtfGraphql(
    {
      operationName: "AtfCatalogCurves",
      variables: Object.fromEntries(rows.map((row, index) => [`slug${index}`, row.slug])),
      query
    },
    { ...opts, requestLabel: "ATF catalog curves" }
  );
  if (!response.ok) throwAtfHttpError(response, "ATF curves", retryAfterAt);
  ensureAtfBodyIsUsable(text, "ATF curves");
  const raw = parseAtfCurveResponse(text, aliases);
  const envelope = z.object({ data: z.record(z.string(), z.unknown()) }).safeParse(raw);
  if (!envelope.success || aliases.some((alias) => !Object.hasOwn(envelope.data.data, alias))) {
    throw new AtfRequestError("invalid-response", "ATF curves: incomplete response.");
  }
  const updated: AtfCatalogRow[] = [];
  for (const [index, row] of rows.entries()) {
    const node = atfCatalogNodeSchema.safeParse(envelope.data.data[aliases[index]!]);
    if (!node.success || node.data.id !== row.flavor_id || node.data.slug !== row.slug) continue;
    const stats = readCatalogStatistics(node.data);
    if (stats) updated.push(withCatalogStatistics(row, stats));
  }
  return updated;
};

export const normalizeAtfFlavorUrl = (rawUrl: string) => {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("ATF URL is invalid.");
  }
  const hostname = parsed.hostname.toLowerCase();
  if (parsed.protocol !== "https:") {
    throw new Error("ATF URL must start with https://.");
  }
  if (!ATF_ALLOWED_HOSTS.has(hostname)) {
    throw new Error("ATF URL must point to alltheflavors.com.");
  }
  if (parsed.username || parsed.password || parsed.port) {
    throw new Error("ATF URL must not include credentials or a custom port.");
  }
  if (!parsed.pathname.startsWith("/flavor/")) {
    throw new Error("ATF URL must point to a flavor page (/flavor/...).");
  }
  return parsed.toString();
};

export const fetchAtfCatalogPage = async (
  offset: number,
  limit: number,
  opts: AtfServiceOptions & { sort?: { field: string; order: string } | null; includeStatistics?: boolean }
): Promise<AtfCatalogPage> => {
  opts.ensureNetworkEnabled("ATF catalog sync");
  const safeOffset = Math.max(0, Math.trunc(offset));
  const safeLimit = Math.max(1, Math.min(200, Math.trunc(limit) || 100));
  const {
    response,
    text: rawText,
    retryAfterAt
  } = await postAtfGraphql(
    {
      operationName: "AtfCatalogPage",
      variables: {
        limit: safeLimit,
        offset: safeOffset,
        sort: opts.sort ?? null
      },
      query: opts.includeStatistics
        ? ATF_CATALOG_QUERY.replace(
            "      Vendor {",
            "      recipes\n      averageMillipercent\n      recMinMillipercent\n      recMaxMillipercent\n      flavorUsage\n      Vendor {"
          )
        : ATF_CATALOG_QUERY
    },
    {
      ...opts,
      requestLabel: "ATF catalog sync"
    }
  );
  if (!response.ok) {
    throwAtfHttpError(response, "ATF catalog", retryAfterAt);
  }
  ensureAtfBodyIsUsable(rawText, "ATF catalog sync");
  if (isLikelyHtml(rawText)) {
    throw new Error("ATF catalog response is HTML instead of GraphQL JSON (check endpoint/blocking).");
  }
  const raw = parseAtfCatalogResponse(rawText, opts.includeStatistics === true);
  const parsed = atfCatalogPageSchema.safeParse(raw);
  if (!parsed.success) {
    throw new AtfRequestError("invalid-response", "ATF catalog response is invalid.");
  }
  if (parsed.data.data.flavors.nodes.length > safeLimit)
    throw new Error("ATF catalog page exceeds requested limit.");
  const totalCount = parsed.data.data.flavors.totalCount;
  const unavailableStatistics: number[] = [];
  const missingCurves: number[] = [];
  const entryIds: (number | null)[] = [];
  let skippedEntries = 0;
  const nodes: AtfCatalogRow[] = [];
  for (const rawNode of parsed.data.data.flavors.nodes) {
    const identity = atfCatalogIdentitySchema.safeParse(rawNode);
    entryIds.push(identity.success ? identity.data.id : null);
    const validatedNode = atfCatalogNodeSchema.safeParse(rawNode);
    if (!validatedNode.success) {
      skippedEntries++;
      continue;
    }
    const node = validatedNode.data;
    const fetchedAt = new Date().toISOString();
    let stats: AtfFlavorStats | null = null;
    if (opts.includeStatistics) {
      stats = readCatalogStatistics(node);
      if (node.flavorUsage === null && atfCatalogNumericStatisticsSchema.safeParse(node).success) {
        missingCurves.push(node.id);
      }
      // Keep valid catalog identities even if ATF supplies unusable statistics for one flavor.
      // The caller preserves its old statistics and reports the incomplete statistics count.
      if (!stats) unavailableStatistics.push(node.id);
    }
    nodes.push({
      flavor_id: node.id,
      name: node.name.trim(),
      slug: node.slug.trim(),
      vendor_name: typeof node.Vendor?.name === "string" ? node.Vendor.name.trim() || null : null,
      vendor_abbr:
        typeof node.Vendor?.abbreviation === "string" ? node.Vendor.abbreviation.trim() || null : null,
      recipes: stats?.recipes ?? 0,
      average_percent: stats?.averagePercent ?? 0,
      rec_min_percent: stats?.recMinPercent ?? 0,
      rec_max_percent: stats?.recMaxPercent ?? 0,
      usage_json: stats ? JSON.stringify(stats.usage) : null,
      updated_at: stats || !opts.includeStatistics ? fetchedAt : ""
    });
  }
  return {
    totalCount,
    nodes,
    entryIds,
    skippedEntries,
    unavailableStatistics,
    missingCurves
  };
};

const fetchAtfFlavorStatsViaApi = async (
  normalizedUrl: string,
  opts: AtfServiceOptions
): Promise<AtfFlavorStats> => {
  const slug = extractAtfFlavorSlugFromUrl(normalizedUrl);
  if (!slug) {
    throw new Error("ATF stats: could not read flavor slug from URL.");
  }
  const {
    response,
    text: rawText,
    retryAfterAt
  } = await postAtfGraphql(
    {
      operationName: "AtfFlavorStatsBySlug",
      variables: { slug },
      query: ATF_FLAVOR_STATS_QUERY
    },
    {
      ...opts,
      requestLabel: "ATF stats API request"
    }
  );
  if (!response.ok) {
    throwAtfHttpError(response, "ATF stats API", retryAfterAt);
  }
  ensureAtfBodyIsUsable(rawText, "ATF stats");
  if (isLikelyHtml(rawText)) {
    throw new Error("ATF stats API returned HTML instead of JSON.");
  }
  const payload: {
    data?: {
      flavor?: {
        id?: unknown;
        name?: unknown;
        slug?: unknown;
        recipes?: unknown;
        averageMillipercent?: unknown;
        recMinMillipercent?: unknown;
        recMaxMillipercent?: unknown;
        flavorUsage?: unknown;
        Vendor?: { name?: unknown; abbreviation?: unknown } | null;
      } | null;
    };
  } = parseAtfGraphqlResponse(rawText, "ATF stats API");
  const flavor = payload.data?.flavor;
  if (!flavor) {
    throw new Error("ATF stats API returned no flavor record.");
  }
  const statsCandidate = buildAtfStatsCandidate({
    sourceUrl: normalizedUrl,
    fetchedAt: new Date().toISOString(),
    flavorId: flavor.id,
    flavorName: flavor.name,
    flavorSlug: flavor.slug,
    vendorName: flavor.Vendor?.name ?? null,
    vendorAbbr: flavor.Vendor?.abbreviation ?? null,
    recipes: flavor.recipes,
    averageMillipercent: flavor.averageMillipercent,
    recMinMillipercent: flavor.recMinMillipercent,
    recMaxMillipercent: flavor.recMaxMillipercent,
    flavorUsage: flavor.flavorUsage
  });
  const parsed = atfFlavorStatsSchema.safeParse(statsCandidate);
  if (!parsed.success) {
    throw new AtfRequestError("invalid-response", "ATF stats API returned invalid data.");
  }
  return parsed.data;
};

const fetchAtfFlavorStatsViaHtml = async (
  normalizedUrl: string,
  opts: AtfServiceOptions
): Promise<AtfFlavorStats> => {
  const maxRedirects = 4;
  const fetchImpl = opts.fetchImpl ?? (net.fetch.bind(net) as typeof fetch);
  let currentUrl = normalizedUrl;
  const cookiesByOrigin = new Map<string, string>();
  for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
    const currentOrigin = new URL(currentUrl).origin;
    const cookieHeader = cookiesByOrigin.get(currentOrigin) ?? "";
    const {
      response,
      text: html,
      retryAfterAt
    } = await fetchAtfText(
      currentUrl,
      {
        method: "GET",
        redirect: "manual",
        headers: {
          accept: "text/html,application/xhtml+xml",
          "user-agent": ATF_REQUEST_USER_AGENT,
          ...(cookieHeader ? { cookie: cookieHeader } : {})
        }
      },
      {
        ...opts,
        label: "ATF stats HTML request",
        timeoutMs: ATF_REQUEST_TIMEOUT_MS,
        maxBytes: ATF_HTML_RESPONSE_MAX_BYTES,
        allowRedirects: true,
        fetchImpl
      }
    );
    let updatedCookieHeader = cookieHeader;
    for (const cookieHeaderValue of readSetCookiePairs(response)) {
      updatedCookieHeader = mergeCookiePair(updatedCookieHeader, cookieHeaderValue.split(";", 1)[0] ?? null);
    }
    if (updatedCookieHeader) {
      cookiesByOrigin.set(currentOrigin, updatedCookieHeader);
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new Error(`ATF redirect without target (HTTP ${response.status}).`);
      }
      let redirectUrl: string;
      try {
        redirectUrl = new URL(location, currentUrl).toString();
      } catch {
        throw new Error("ATF redirect target is invalid.");
      }
      currentUrl = normalizeAtfFlavorUrl(redirectUrl);
      continue;
    }
    if (!response.ok) {
      throwAtfHttpError(response, "ATF stats HTML", retryAfterAt);
    }
    ensureAtfBodyIsUsable(html, "ATF stats");
    return parseAtfStatsFromHtml(html, normalizedUrl);
  }
  throw new Error(
    `ATF stats HTML request failed: too many redirects (>${maxRedirects}). Access blocked or redirect loop.`
  );
};

export const fetchAtfFlavorStats = async (sourceUrl: string, opts: AtfServiceOptions) => {
  opts.ensureNetworkEnabled("ATF stats");
  const normalizedUrl = normalizeAtfFlavorUrl(sourceUrl);
  try {
    return await fetchAtfFlavorStatsViaApi(normalizedUrl, opts);
  } catch (apiErr) {
    const apiMessage = formatError(apiErr);
    if (
      /access .* blocked/i.test(apiMessage) ||
      (apiErr instanceof AtfRequestError &&
        (apiErr.kind !== "http" ||
          [401, 403, 429].includes(apiErr.status ?? 0) ||
          apiErr.retryAfterAt !== undefined))
    ) {
      throw apiErr;
    }
    try {
      return await fetchAtfFlavorStatsViaHtml(normalizedUrl, opts);
    } catch (htmlErr) {
      const htmlMessage = formatError(htmlErr);
      throw new Error(`ATF stats failed. API: ${apiMessage} | HTML: ${htmlMessage}`);
    }
  }
};

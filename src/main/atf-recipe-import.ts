import type { RecipeExportPayload } from "../shared/contracts/recipe-exchange";
import { parseAtfRecipeResponse } from "./recipe-import-parsers";
import { ATF_REQUEST_USER_AGENT } from "./atf-request-identity";
import {
  ATF_JSON_RESPONSE_MAX_BYTES,
  fetchAtfText,
  parseAtfGraphqlResponse,
  throwAtfHttpError,
  type AtfRequestOptions
} from "./atf-http";

type AtfRecipeImportOptions = Omit<AtfRequestOptions, "fetchImpl"> & { fetchImpl?: typeof fetch };

const ATF_ALLOWED_HOSTS = new Set(["alltheflavors.com", "www.alltheflavors.com"]);
const ATF_RECIPE_IMPORT_TIMEOUT_MS = 18_000;
const ATF_RECIPE_GRAPHQL_ENDPOINT = "https://alltheflavors.com/api";
const getAtfRecipeGraphqlHeaders = () => ({
  "content-type": "application/json",
  accept: "application/json",
  "user-agent": ATF_REQUEST_USER_AGENT
});

const normalizeAtfRecipeUrl = (rawUrl: string) => {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("ATF recipe URL is invalid.");
  }
  const protocol = parsed.protocol.toLowerCase();
  const hostname = parsed.hostname.toLowerCase();
  if (protocol !== "https:") {
    throw new Error("ATF recipe URL must start with https://.");
  }
  if (!ATF_ALLOWED_HOSTS.has(hostname)) {
    throw new Error("ATF recipe URL must point to alltheflavors.com.");
  }
  if (parsed.username || parsed.password || parsed.port) {
    throw new Error("ATF recipe URL must not include credentials or a custom port.");
  }
  if (!parsed.pathname.startsWith("/recipe/")) {
    throw new Error("ATF recipe URL must point to a recipe page (/recipe/...).");
  }
  return parsed.toString();
};

const extractAtfRecipeSlugFromUrl = (normalizedUrl: string): string | null => {
  try {
    const parsed = new URL(normalizedUrl);
    const parts = parsed.pathname.split("/").filter(Boolean);
    const rawSlug = parts.length >= 2 ? String(parts[1] ?? "").trim() : "";
    const slug = rawSlug ? decodeURIComponent(rawSlug) : "";
    return slug || null;
  } catch {
    return null;
  }
};

export const importAtfRecipeFromUrl = async (
  rawUrl: string,
  options: AtfRecipeImportOptions
): Promise<RecipeExportPayload> => {
  const normalizedUrl = normalizeAtfRecipeUrl(rawUrl);

  const slug = extractAtfRecipeSlugFromUrl(normalizedUrl);
  if (!slug) {
    throw new Error("ATF recipe import failed: could not extract recipe slug from URL.");
  }

  const query = `query GetRecipe($slug: String) {
    recipe(slug: $slug) {
      id
      name
      description
      steepDays
      RecipeFlavor {
        id
        millipercent
        percent
        Flavor {
          id
          name
          Vendor {
            abbreviation
            name
          }
        }
      }
    }
  }`;

  let fetchImpl = options.fetchImpl;
  if (!fetchImpl) {
    const electron = await import("electron");
    fetchImpl = electron.net.fetch.bind(electron.net) as typeof fetch;
  }
  const { response, text, retryAfterAt } = await fetchAtfText(
    ATF_RECIPE_GRAPHQL_ENDPOINT,
    {
      method: "POST",
      headers: getAtfRecipeGraphqlHeaders(),
      body: JSON.stringify({ operationName: "GetRecipe", variables: { slug }, query })
    },
    {
      ...options,
      label: "ATF recipe import",
      timeoutMs: ATF_RECIPE_IMPORT_TIMEOUT_MS,
      maxBytes: ATF_JSON_RESPONSE_MAX_BYTES,
      fetchImpl
    }
  );
  if (!response.ok) {
    throwAtfHttpError(response, "ATF recipe import", retryAfterAt);
  }
  const body = parseAtfGraphqlResponse(text, "ATF recipe import");

  return parseAtfRecipeResponse(body, slug);
};

import { z } from "zod";
import { updateArtifactSchema, updateVersionSchema } from "../../shared/application/update-contract";

import { updateProviderSchema } from "../../shared/application/update-settings-contract";

export const updateSourceSchema = z.strictObject({
  provider: updateProviderSchema,
  owner: z
    .string()
    .max(100)
    .regex(/^[A-Za-z0-9]/)
    .refine((value) => !/[^A-Za-z0-9_-]/.test(value)),
  repository: z
    .string()
    .max(100)
    .regex(/^[A-Za-z0-9]/)
    .refine((value) => !/[^A-Za-z0-9_.-]/.test(value))
});
export type UpdateSource = Readonly<z.infer<typeof updateSourceSchema>>;
export const UPDATE_MANIFEST_ASSET = "VapiCore-update.json";
export const UPDATE_RELEASE_PAGE_SIZE = 20;
const gitlabProjectApi = (source: UpdateSource) =>
  `https://gitlab.com/api/v4/projects/${encodeURIComponent(source.owner + "/" + source.repository)}`;
const releasePrefix = (source: UpdateSource) =>
  source.provider === "github"
    ? `https://github.com/${source.owner}/${source.repository}/releases/download/v`
    : `https://gitlab.com/${source.owner}/${source.repository}/-/releases/v`;
const packagePrefix = (source: UpdateSource) => `${gitlabProjectApi(source)}/packages/generic/vapicore/`;
const releaseSeparator = (source: UpdateSource) => (source.provider === "github" ? "/" : "/downloads/");

function assetPath(version: string, name: string, separator: string) {
  if (
    !updateVersionSchema.safeParse(version).success ||
    !updateArtifactSchema.shape.name.safeParse(name).success
  )
    return null;
  return encodeURIComponent(version) + separator + encodeURIComponent(name);
}

export const updateAssetUrl = (source: UpdateSource, version: string, name: string) => {
  const path = assetPath(version, name, releaseSeparator(source));
  return path && releasePrefix(source) + path;
};

function matchAsset(address: string, prefix: string, separator: string) {
  if (!address.startsWith(prefix)) return null;
  const path = address.slice(prefix.length);
  const parts = path.split(separator);
  if (parts.length !== 2) return null;
  try {
    const version = decodeURIComponent(parts[0]!);
    const name = decodeURIComponent(parts[1]!);
    return assetPath(version, name, separator) === path ? { version, name } : null;
  } catch {
    return null;
  }
}

export const updateListingUrl = (source: UpdateSource, page: number) => {
  if (!Number.isInteger(page) || page < 1 || page > 5) return null;
  const project =
    source.provider === "github"
      ? `https://api.github.com/repos/${source.owner}/${source.repository}`
      : gitlabProjectApi(source);
  return `${project}/releases?per_page=${UPDATE_RELEASE_PAGE_SIZE}&page=${page}`;
};

const githubDelivery = (url: URL) =>
  url.origin === "https://release-assets.githubusercontent.com" &&
  url.pathname.startsWith("/github-production-release-asset/");

export const updateRedirectUrl = (source: UpdateSource, location: string | null, current: string) => {
  if (!location || location.length > 8192 || /[\s\\]/.test(location)) return null;
  let next: URL;
  try {
    next = new URL(location, current);
  } catch {
    return null;
  }
  if (next.protocol !== "https:" || next.username || next.password || next.port || next.hash) return null;
  if (source.provider === "github") return githubDelivery(next) ? next.href : null;
  const asset = matchAsset(current, releasePrefix(source), releaseSeparator(source));
  if (!asset) return null;
  const expected = packagePrefix(source) + assetPath(asset.version, asset.name, "/");
  return next.href === expected ? expected : null;
};

export function createUpdateRequestPolicy(supplied: readonly UpdateSource[]) {
  const sources = z.array(updateSourceSchema).min(1).max(2).parse(supplied);
  if (new Set(sources.map((source) => source.provider)).size !== sources.length)
    throw new Error("UPDATE_SOURCE_INVALID");
  const listings = new Set(
    sources.flatMap((source) => [1, 2, 3, 4, 5].map((page) => updateListingUrl(source, page)))
  );
  return (address: string, method: string): "listing" | "asset" | null => {
    if (method !== "GET" || typeof address !== "string" || address.length > 8192 || /[\s\\]/.test(address))
      return null;
    try {
      const url = new URL(address);
      if (
        url.href !== address ||
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.port ||
        url.hash
      )
        return null;
      if (listings.has(address)) return "listing";
      for (const source of sources) {
        if (matchAsset(address, releasePrefix(source), releaseSeparator(source))) return "asset";
        if (
          source.provider === "github" ? githubDelivery(url) : matchAsset(address, packagePrefix(source), "/")
        )
          return "asset";
      }
    } catch {
      return null;
    }
    return null;
  };
}

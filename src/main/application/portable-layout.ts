import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  LEGACY_PORTABLE_DATA_DIRECTORY,
  PORTABLE_DATA_DIRECTORY,
  PORTABLE_LAYOUT_MARKER,
  PORTABLE_LAYOUT_VERSION,
  portableDirectoryNames,
  type PortableTarget
} from "../../shared/portable-layout";
import { resolveBrandedDataDirectory } from "./profile-location-contract";

const layoutSchema = z
  .object({
    version: z.literal(PORTABLE_LAYOUT_VERSION),
    target: z.enum(["linux-x64", "linux-arm64", "win32-x64", "win32-arm64"]),
    dataDirectory: z.enum([`../${PORTABLE_DATA_DIRECTORY}`, `../${LEGACY_PORTABLE_DATA_DIRECTORY}`])
  })
  .strict();

export const parsePortableLayout = (value: unknown) => layoutSchema.parse(value);

export const hasNestedPortableData = (program: string) =>
  [PORTABLE_DATA_DIRECTORY, LEGACY_PORTABLE_DATA_DIRECTORY, `${PORTABLE_DATA_DIRECTORY}-Profile`].some(
    (name) => fs.lstatSync(path.join(program, name), { throwIfNoEntry: false })
  );

const readLayout = (program: string) => {
  const filename = path.join(program, PORTABLE_LAYOUT_MARKER);
  const stat = fs.lstatSync(filename, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1024) throw new Error("LOCATION_UNSAFE");
  return parsePortableLayout(JSON.parse(fs.readFileSync(filename, "utf8")));
};

export const resolveSharedPortableDirectory = (
  launchRoot: string,
  platform: NodeJS.Platform,
  arch: string
): string | null => {
  const marker = readLayout(launchRoot);
  if (!marker) return null;
  const target = `${platform}-${arch}` as PortableTarget;
  if (
    marker.target !== target ||
    path.basename(launchRoot) !== portableDirectoryNames[target] ||
    path.dirname(launchRoot) === path.parse(launchRoot).root ||
    hasNestedPortableData(launchRoot)
  )
    throw new Error("LOCATION_UNSAFE");
  const parent = path.dirname(launchRoot);
  const canonical = path.join(parent, PORTABLE_DATA_DIRECTORY);
  const directory = resolveBrandedDataDirectory(canonical, LEGACY_PORTABLE_DATA_DIRECTORY);
  const existing = fs.lstatSync(directory, { throwIfNoEntry: false });
  if (existing && (!existing.isDirectory() || fs.readdirSync(directory).length)) return directory;

  // On a fresh stick, all installed platform versions must be able to find the first profile.
  const legacy = `../${LEGACY_PORTABLE_DATA_DIRECTORY}`;
  const usesOldLayout =
    marker.dataDirectory === legacy ||
    Object.entries(portableDirectoryNames).some(([otherTarget, folder]) => {
      const sibling = path.join(parent, folder);
      if (otherTarget === target || !fs.lstatSync(sibling, { throwIfNoEntry: false })?.isDirectory())
        return false;
      const otherMarker = readLayout(sibling);
      return otherMarker?.target === otherTarget && otherMarker.dataDirectory === legacy;
    });
  return usesOldLayout ? path.join(parent, LEGACY_PORTABLE_DATA_DIRECTORY) : directory;
};

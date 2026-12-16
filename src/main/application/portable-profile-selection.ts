import path from "node:path";
import { z } from "zod";
import { portableDirectoryNames } from "../../shared/portable-layout";
import { ProfileLocationError } from "./profile-location-contract";

export const PORTABLE_SELECTION_FILE = "VapiCore.portable-profile-selection.json";
const locator = z
  .object({
    version: z.literal(1),
    base: z.enum(["package", "drive", "absolute"]),
    platform: z.string().min(1),
    directory: z.string().min(1).max(32768)
  })
  .strict();

const portableSegments = (relative: string) =>
  relative.split("/").every((part) => part && part !== "." && part !== ".." && !/[\\:]/.test(part));

export const encodePortableSelection = (parent: string, directory: string, platform = process.platform) => {
  const paths = platform === "win32" ? path.win32 : path.posix;
  const relative = paths.relative(parent, directory).split(paths.sep).join("/");
  const first = relative.split("/", 1)[0]?.toLowerCase();
  if (!first || Object.values(portableDirectoryNames).some((name) => name.toLowerCase() === first))
    throw new ProfileLocationError("LOCATION_UNSAFE");
  if (portableSegments(relative)) return { version: 1, base: "package", platform, directory: relative };
  if (
    platform === "win32" &&
    paths.parse(parent).root.toLowerCase() === paths.parse(directory).root.toLowerCase()
  ) {
    const onDrive = paths.relative(paths.parse(parent).root, directory).split(paths.sep).join("/");
    if (portableSegments(onDrive)) return { version: 1, base: "drive", platform, directory: onDrive };
  }
  return { version: 1, base: "absolute", platform, directory };
};

export const decodePortableSelection = (data: unknown, parent: string, platform = process.platform) => {
  const saved = locator.parse(data);
  const paths = platform === "win32" ? path.win32 : path.posix;
  if (saved.base === "absolute") return saved.platform === platform ? saved.directory : null;
  if (!portableSegments(saved.directory)) throw new ProfileLocationError("LOCATION_UNSAFE");
  if (saved.base === "drive" && platform !== "win32") return null;
  const anchor = saved.base === "package" ? parent : paths.parse(parent).root;
  return paths.join(anchor, ...saved.directory.split("/"));
};

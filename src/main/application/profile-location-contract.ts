import fs from "node:fs";
import path from "node:path";
import type { LocationFault } from "../../shared/application/location-contract";

export const LOCATION_MARKER = "vapicore.profile.json";
const LEGACY_LOCATION_MARKER = "vapicore2.profile.json";
const entry = (filename: string) => fs.lstatSync(filename, { throwIfNoEntry: false });

// Keep existing names in place so both versions see the same data and instance lock.
export const compatibleProfileFile = (directory: string, name: string, legacyName: string) => {
  const current = path.join(directory, name);
  const legacy = path.join(directory, legacyName);
  if (!entry(legacy)) return current;
  if (entry(current)) throw new ProfileLocationError("LOCATION_UNSAFE");
  return legacy;
};
export const profileMarkerPath = (directory: string) =>
  compatibleProfileFile(directory, LOCATION_MARKER, LEGACY_LOCATION_MARKER);

export const resolveBrandedDataDirectory = (directory: string, legacyName: string) => {
  const previous = path.join(path.dirname(directory), legacyName);
  const separate = directory + "-Profile";
  const existing = [directory, previous, separate].filter((candidate) => {
    if (!entry(candidate)?.isDirectory()) return false;
    if (entry(path.join(candidate, LOCATION_MARKER)) || entry(path.join(candidate, LEGACY_LOCATION_MARKER)))
      return true;
    // The original application kept its setup marker directly in the root.
    return (
      !entry(path.join(candidate, "vapicore.first-run.json")) &&
      Boolean(entry(path.join(candidate, "profile")))
    );
  });
  if (existing.length > 1) throw new AmbiguousProfileDirectoryError("LOCATION_UNSAFE");
  if (existing[0]) return existing[0];
  const previousEntry = entry(previous);
  if (previousEntry && (!previousEntry.isDirectory() || fs.readdirSync(previous).length)) return previous;
  if (entry(directory)?.isDirectory()) {
    const names = fs.readdirSync(directory);
    if (names.includes("vapicore.first-run.json")) return separate;
    // Chromium or another program may already own the product-named directory.
    if (
      !names.includes("runtime") &&
      names.some((name) => !["SingletonCookie", "SingletonLock", "SingletonSocket"].includes(name))
    )
      return separate;
  }
  return directory;
};

export class ProfileLocationError extends Error {
  constructor(readonly code: LocationFault) {
    super(code);
  }
}

export class AmbiguousProfileDirectoryError extends ProfileLocationError {}

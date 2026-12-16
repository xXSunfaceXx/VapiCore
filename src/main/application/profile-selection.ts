import { APP_BUNDLED_LANGUAGE_OPTIONS } from "../../shared/language";
import { readDatabaseFileName } from "./database-file";
import { DatabaseRestoreRecoveryError } from "../database-restore";
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { writePrivateFileAtomic } from "../private-files";
import { UI_THEME_PREFERENCES, type UiThemePreference } from "../../shared/ui-theme";
import { createStartupTheme } from "./startup-theme";
import { DB_VERSION } from "../db";
import { inspectVapiDatabaseFile } from "../db-profile";
import {
  ProfileLocationError,
  inspectProfileLocation,
  prepareProfileLocation,
  resolveProfileRoot
} from "./profile-location";
import {
  AmbiguousProfileDirectoryError,
  compatibleProfileFile,
  profileMarkerPath,
  resolveBrandedDataDirectory
} from "./profile-location-contract";
import type { ProfileLocation, LocationPreview } from "../../shared/application/location-contract";

import {
  PORTABLE_SELECTION_FILE,
  decodePortableSelection,
  encodePortableSelection
} from "./portable-profile-selection";
import { canChooseProfile } from "../../shared/application/location-contract";

export const PROFILE_SELECTION_FILE = "VapiCore.profile-selection.json";
const LEGACY_PROFILE_SELECTION_FILE = "VapiCore2.profile-selection.json";
export const resolveProfileSelectionFile = (appData: string, launch?: ProfileLocation) =>
  launch?.portable
    ? path.join(fs.realpathSync.native(path.dirname(launch.directory)), PORTABLE_SELECTION_FILE)
    : compatibleProfileFile(appData, PROFILE_SELECTION_FILE, LEGACY_PROFILE_SELECTION_FILE);
const selectionSchema = z.object({ version: z.literal(1), directory: z.string().min(1).max(32768) }).strict();
const setupSchema = z
  .object({
    version: z.literal(1),
    completedAt: z.iso.datetime(),
    language: z.enum(APP_BUNDLED_LANGUAGE_OPTIONS),
    theme: z.enum(UI_THEME_PREFERENCES)
  })
  .strict();
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const fail = () => new ProfileLocationError("LOCATION_CHANGED");
const readSelection = (filename: string): Buffer | null => {
  const stat = fs.lstatSync(filename, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 131072)
    throw new ProfileLocationError("LOCATION_UNSAFE");
  return fs.readFileSync(filename);
};
const validatePath = (directory: string) => {
  if (
    !path.isAbsolute(directory) ||
    directory === path.parse(directory).root ||
    [...directory].some((character) => character.charCodeAt(0) < 32)
  )
    throw new ProfileLocationError("LOCATION_UNSAFE");
};
const selectedLocation = (directory: string, portable = false): ProfileLocation => {
  validatePath(directory);
  return {
    directory,
    profileDirectory: path.join(directory, "profile"),
    source: "selected",
    portable
  };
};
const readChosenDirectory = (bytes: Buffer, file: string, portable: boolean) => {
  const data = JSON.parse(bytes.toString("utf8"));
  return portable ? decodePortableSelection(data, path.dirname(file)) : selectionSchema.parse(data).directory;
};
const validateDirectory = (directory: string) => resolveProfileRoot(selectedLocation(directory));
type SelectionOptions = { allowMissingDatabase?: boolean; allowMissingDirectory?: boolean };
type UnavailableSelection = { missingDirectory: ProfileLocation };
export function resolveSelectedProfile(
  initial: ProfileLocation,
  selectionFile: string,
  options?: SelectionOptions & { allowMissingDirectory?: false }
): ProfileLocation;
export function resolveSelectedProfile(
  initial: ProfileLocation,
  selectionFile: string,
  options: SelectionOptions
): ProfileLocation | UnavailableSelection;
export function resolveSelectedProfile(
  initial: ProfileLocation,
  selectionFile: string,
  options: SelectionOptions = {}
): ProfileLocation | UnavailableSelection {
  if (initial.source !== "default" && !initial.portable) return initial;
  try {
    const raw = readSelection(selectionFile);
    if (!raw) {
      if (initial.portable || path.basename(initial.directory) !== "VapiCore") return initial;
      const directory = resolveBrandedDataDirectory(initial.directory, "VapiCore2");
      return { ...initial, directory, profileDirectory: path.join(directory, "profile") };
    }
    const directory = readChosenDirectory(raw, selectionFile, initial.portable);
    if (directory === null) {
      if (options.allowMissingDirectory) return { missingDirectory: { ...initial, source: "selected" } };
      throw new ProfileLocationError("LOCATION_UNAVAILABLE");
    }
    const saved = selectedLocation(directory, initial.portable);
    if (options.allowMissingDirectory && !fs.lstatSync(saved.directory, { throwIfNoEntry: false }))
      return { missingDirectory: saved };
    const info = resolveProfileRoot(saved);
    if (
      options.allowMissingDirectory &&
      !fs.lstatSync(profileMarkerPath(info.directory), { throwIfNoEntry: false })
    )
      return { missingDirectory: saved };
    const inspection = inspectProfileLocation(info, options);
    if (!inspection.markerStat) throw new ProfileLocationError("LOCATION_UNAVAILABLE");
    return info;
  } catch (error) {
    if (options.allowMissingDirectory && error instanceof AmbiguousProfileDirectoryError)
      return { missingDirectory: initial };
    if (error instanceof ProfileLocationError || error instanceof DatabaseRestoreRecoveryError) throw error;
    throw new ProfileLocationError("LOCATION_UNAVAILABLE");
  }
}

const snapshot = (directory: string) => {
  const info = validateDirectory(directory);
  const inspection = inspectProfileLocation(info);
  const rootStat = fs.lstatSync(info.directory);
  const identity: unknown[] = [rootStat.dev, rootStat.ino, inspection.profileCreated];
  if (inspection.markerStat) identity.push(hash(fs.readFileSync(inspection.markerPath)));
  if (inspection.profileCreated) {
    const profile = fs.lstatSync(info.profileDirectory);
    const databasePath = path.join(info.profileDirectory, readDatabaseFileName(info.profileDirectory));
    const database = fs.lstatSync(databasePath);
    if (database.size < 512) throw new ProfileLocationError("LOCATION_UNSAFE");
    const markerPath = path.join(info.profileDirectory, "vapicore.first-run.json");
    if (fs.statSync(markerPath).size > 4096) throw new ProfileLocationError("LOCATION_UNSAFE");
    const marker = fs.readFileSync(markerPath);
    setupSchema.parse(JSON.parse(marker.toString("utf8")));
    inspectVapiDatabaseFile(databasePath, DB_VERSION, { access: "write" });
    identity.push(profile.dev, profile.ino, databasePath, database.dev, database.ino, hash(marker));
  }
  return { info, existing: inspection.profileCreated, revision: hash(JSON.stringify(identity)) };
};

export type ProfileSelectionPorts = {
  pickDirectory: (language: string) => Promise<string | null>;
  pickDatabase?: (language: string) => Promise<string | null>;
  restart: () => void;
};
export const createProfileSelection = (options: {
  active: ProfileLocation;
  selectionFile: string;
  ports: ProfileSelectionPorts;
  allowUnavailableActive?: boolean;
}) => {
  const enabled = canChooseProfile(options.active);
  const parent = path.dirname(options.selectionFile);
  const parentIdentity = enabled ? fs.statSync(parent) : null;
  const brandedSelection =
    enabled &&
    [PROFILE_SELECTION_FILE, LEGACY_PROFILE_SELECTION_FILE].includes(path.basename(options.selectionFile));
  const initial = enabled ? readSelection(options.selectionFile) : null;
  if (enabled && options.active.source !== "selected" && initial) throw fail();
  if (enabled && options.active.source === "selected") {
    if (!initial) throw fail();
    const saved = readChosenDirectory(initial, options.selectionFile, options.active.portable);
    if (saved === null) {
      if (!options.allowUnavailableActive) throw fail();
    } else if (
      (options.allowUnavailableActive ? saved : validateDirectory(saved).directory) !==
      options.active.directory
    ) {
      throw fail();
    }
  }
  let preview: { ownerId: number; result: LocationPreview; revision: string } | null = null;
  let written: Buffer | null = null;
  let selected: ReturnType<typeof prepareProfileLocation> | null = null;
  let requested = false;
  const ensureSelection = (expected: Buffer | null) => {
    if (!parentIdentity) throw fail();
    const currentParent = fs.statSync(parent);
    if (currentParent.dev !== parentIdentity.dev || currentParent.ino !== parentIdentity.ino) throw fail();
    if (brandedSelection && resolveProfileSelectionFile(parent) !== options.selectionFile) throw fail();
    const current = readSelection(options.selectionFile);
    if ((current === null) !== (expected === null) || (current && expected && !current.equals(expected)))
      throw fail();
  };
  const requirePreview = (ownerId: number, token: string) => {
    if (!preview || preview.ownerId !== ownerId || preview.result.token !== token) throw fail();
    return preview;
  };
  return {
    pickDirectory: async (language: string, kind: "directory" | "database" = "directory") => {
      if (!enabled || written) throw fail();
      if (kind === "database") {
        if (!options.ports.pickDatabase) throw fail();
        return options.ports.pickDatabase(language);
      }
      return options.ports.pickDirectory(language);
    },
    preview: (
      ownerId: number,
      chosen: string | null,
      kind: "directory" | "database" = "directory"
    ): LocationPreview | null => {
      if (!enabled || written) throw fail();
      preview = null;
      if (chosen === null) return null;
      let directory = chosen;
      let databaseName: string | undefined;
      if (kind === "database") {
        validatePath(chosen);
        const file = fs.lstatSync(chosen, { throwIfNoEntry: false });
        if (!file?.isFile() || file.nlink !== 1) throw new ProfileLocationError("LOCATION_UNSAFE");
        const parent = path.dirname(chosen);
        if (path.basename(parent) !== "profile" || path.basename(chosen) !== readDatabaseFileName(parent))
          throw new ProfileLocationError("LOCATION_DATABASE_PROFILE");
        directory = path.dirname(parent);
        databaseName = path.basename(chosen);
      }
      ensureSelection(initial);
      const current = snapshot(directory);
      if (
        kind === "database" &&
        (!current.existing ||
          fs.realpathSync(chosen) !==
            fs.realpathSync(
              path.join(current.info.profileDirectory, readDatabaseFileName(current.info.profileDirectory))
            ))
      )
        throw new ProfileLocationError("LOCATION_DATABASE_PROFILE");
      const same = current.info.directory === options.active.directory;
      if (same && !options.allowUnavailableActive) return null;
      const inside = (child: string, parent: string) => {
        const relative = path.relative(parent, child);
        return relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
      };
      if (
        !same &&
        (inside(current.info.directory, options.active.directory) ||
          inside(options.active.directory, current.info.directory))
      )
        throw new ProfileLocationError("LOCATION_UNSAFE");
      const result = {
        token: randomUUID(),
        directory: current.info.directory,
        existing: current.existing,
        ...(databaseName ? { databaseName } : {})
      };
      preview = { ownerId, result, revision: current.revision };
      return result;
    },
    discard: (ownerId: number, token: string) => {
      requirePreview(ownerId, token);
      if (written) throw fail();
      preview = null;
    },
    commit: async (ownerId: number, token: string, setupTheme?: UiThemePreference) => {
      const expected = requirePreview(ownerId, token);
      if (written) throw fail();
      ensureSelection(initial);
      const current = snapshot(expected.result.directory);
      if (current.revision !== expected.revision) throw fail();
      const record = options.active.portable
        ? encodePortableSelection(parent, current.info.directory)
        : { version: 1, directory: current.info.directory };
      selected = prepareProfileLocation(current.info);
      await selected.verify();
      if (setupTheme && !current.existing) {
        await createStartupTheme(selected.runtimePaths.userData).save(setupTheme);
        await selected.verify();
      }
      ensureSelection(initial);
      const bytes = Buffer.from(JSON.stringify(record));
      await writePrivateFileAtomic(options.selectionFile, bytes);
      written = bytes;
    },
    verify: async () => {
      if (!written || !selected) throw fail();
      ensureSelection(written);
      await selected.verify();
    },
    restart: () => {
      if (!written || requested) return;
      options.ports.restart();
      requested = true;
    },
    rollback: async () => {
      if (!written) return;
      ensureSelection(written);
      if (initial) await writePrivateFileAtomic(options.selectionFile, initial);
      else fs.unlinkSync(options.selectionFile);
      written = null;
    },
    reset: () => {
      if (!written) preview = null;
    }
  };
};
export type ProfileSelection = ReturnType<typeof createProfileSelection>;

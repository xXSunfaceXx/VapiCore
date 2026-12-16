import { readDatabaseFileName } from "./database-file";
import {
  DatabaseRestoreRecoveryError,
  hasPendingDatabaseRestore,
  recoverDatabaseRestore
} from "../database-restore";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { readArgValue } from "../cli-args";
import { PRIVATE_DIRECTORY_MODE, writePrivateFileAtomic } from "../private-files";
import { resolveAppLaunchRootDir } from "./launch-root";
import { resolveSharedPortableDirectory } from "./portable-layout";
import { storageAccessFault } from "./storage-access-error";
import {
  profileMarkerPath,
  resolveBrandedDataDirectory,
  ProfileLocationError
} from "./profile-location-contract";
import { createMissingProfile } from "./missing-profile";
import { LEGACY_PORTABLE_DATA_DIRECTORY, PORTABLE_DATA_DIRECTORY } from "../../shared/portable-layout";
import type { ProfileLocation } from "../../shared/application/location-contract";

export { LOCATION_MARKER, ProfileLocationError } from "./profile-location-contract";
export { PORTABLE_DATA_DIRECTORY } from "../../shared/portable-layout";
export const PORTABLE_MARKER = ".vapicore-portable";
const CHROMIUM_PERFORMANCE_DATABASE = "declarative_performance_observer.db";
const markerSchema = z.object({ version: z.literal(1), profileCreated: z.boolean() }).strict();
export type LaunchLocationInput = {
  defaultDirectory: string;
  argv: readonly string[];
  environment: Readonly<Record<string, string | undefined>>;
  platform: NodeJS.Platform;
  arch?: string;
  isPackaged: boolean;
  execPath: string;
  cwd: string;
  portableAllowed: boolean;
};
export const resolveProfileLocation = (input: LaunchLocationInput): ProfileLocation => {
  const argv = [...input.argv];
  const resolve = (raw: string, source: ProfileLocation["source"], portable = false) => {
    if (!raw.trim() || [...raw].some((character) => character.charCodeAt(0) < 32))
      throw new ProfileLocationError("LOCATION_INVALID");
    const directory = path.resolve(input.cwd, raw.trim());
    if (directory === path.parse(directory).root) throw new ProfileLocationError("LOCATION_UNSAFE");
    return { directory, profileDirectory: path.join(directory, "profile"), source, portable };
  };
  const { VAPICORE_APP_PROFILE: currentProfile, VAPICORE2_APP_PROFILE: previousProfile } = input.environment;
  if (currentProfile !== undefined && previousProfile !== undefined && currentProfile !== previousProfile)
    throw new ProfileLocationError("LOCATION_INVALID");
  const isolated = currentProfile ?? previousProfile;
  if (isolated !== undefined) return resolve(isolated, "environment");
  const dataArguments = argv.filter(
    (argument) => argument === "--data-dir" || argument.startsWith("--data-dir=")
  );
  if (dataArguments.length > 1) throw new ProfileLocationError("LOCATION_INVALID");
  if (dataArguments.length) return resolve(readArgValue(argv, "--data-dir"), "argument");
  const configured = input.environment.VAPICORE_DATA_DIR;
  if (configured !== undefined) return resolve(configured, "environment");
  const portableArguments = argv.filter(
    (argument) => argument === "--portable" || argument.startsWith("--portable=")
  );
  if (portableArguments.length > 1 || portableArguments.some((argument) => argument !== "--portable"))
    throw new ProfileLocationError("LOCATION_INVALID");
  const portableFlag = input.environment.VAPICORE_PORTABLE;
  if (portableFlag !== undefined && !["", "0", "1"].includes(portableFlag))
    throw new ProfileLocationError("LOCATION_INVALID");
  const root = resolveAppLaunchRootDir({
    portableExecutableDir: input.environment.PORTABLE_EXECUTABLE_DIR,
    appImagePath: input.environment.APPIMAGE,
    platform: input.platform,
    isPackaged: input.isPackaged,
    execPath: input.execPath,
    cwd: input.cwd
  });
  const packaged = input.platform === "win32" && Boolean(input.environment.PORTABLE_EXECUTABLE_DIR?.trim());
  const forced = portableArguments.length > 0 || portableFlag === "1";
  const marker = input.portableAllowed
    ? fs.lstatSync(path.join(root, PORTABLE_MARKER), { throwIfNoEntry: false })
    : undefined;
  if (marker && (!marker.isFile() || marker.nlink !== 1)) throw new ProfileLocationError("LOCATION_UNSAFE");
  let sharedDirectory: string | null = null;
  try {
    if (input.portableAllowed)
      sharedDirectory = resolveSharedPortableDirectory(root, input.platform, input.arch ?? process.arch);
  } catch {
    throw new ProfileLocationError("LOCATION_UNSAFE");
  }
  if (sharedDirectory && marker) throw new ProfileLocationError("LOCATION_UNSAFE");
  if (packaged || forced || marker || sharedDirectory) {
    if (!input.portableAllowed) throw new ProfileLocationError("LOCATION_UNSAFE");
    const stat = fs.statSync(root, { throwIfNoEntry: false });
    if (!stat?.isDirectory()) throw new ProfileLocationError("LOCATION_UNAVAILABLE");
    return resolve(
      sharedDirectory ??
        resolveBrandedDataDirectory(path.join(root, PORTABLE_DATA_DIRECTORY), LEGACY_PORTABLE_DATA_DIRECTORY),
      packaged ? "portable-package" : forced ? "portable-flag" : "portable-marker",
      true
    );
  }
  return resolve(input.defaultDirectory, "default");
};

const regularFile = (filename: string, required = true) => {
  const stat = fs.lstatSync(filename, { throwIfNoEntry: false });
  if (!stat && !required) return;
  if (!stat?.isFile() || stat.nlink !== 1)
    throw new ProfileLocationError(stat ? "LOCATION_UNSAFE" : "LOCATION_UNAVAILABLE");
  return stat;
};
const directoryStat = (directory: string) => {
  const stat = fs.lstatSync(directory, { throwIfNoEntry: false });
  if (!stat?.isDirectory()) throw new ProfileLocationError(stat ? "LOCATION_UNSAFE" : "LOCATION_UNAVAILABLE");
  return stat;
};
const inspectProfile = (directory: string) => {
  directoryStat(directory);
  const name = readDatabaseFileName(directory);
  regularFile(path.join(directory, name));
  regularFile(path.join(directory, "vapicore.first-run.json"));
  for (const suffix of ["-wal", "-shm"]) regularFile(path.join(directory, name + suffix), false);
};
export const resolveProfileRoot = (requested: ProfileLocation, allowCreateRoot = false): ProfileLocation => {
  try {
    if (!path.isAbsolute(requested.directory) || requested.directory === path.parse(requested.directory).root)
      throw new ProfileLocationError("LOCATION_UNSAFE");
    if (!fs.lstatSync(requested.directory, { throwIfNoEntry: false })) {
      if (!allowCreateRoot && ["argument", "environment", "selected"].includes(requested.source))
        throw new ProfileLocationError("LOCATION_UNAVAILABLE");
      directoryStat(path.dirname(requested.directory));
      fs.mkdirSync(requested.directory, { mode: PRIVATE_DIRECTORY_MODE });
    }
    directoryStat(requested.directory);
    // Windows can spell the same directory using an 8.3 alias or different casing.
    const directory =
      process.platform === "win32"
        ? fs.realpathSync.native(requested.directory)
        : fs.realpathSync(requested.directory);
    return { ...requested, directory, profileDirectory: path.join(directory, "profile") };
  } catch (error) {
    if (error instanceof ProfileLocationError) throw error;
    throw new ProfileLocationError(storageAccessFault(error) ?? "LOCATION_UNAVAILABLE");
  }
};
export const prepareProfileLocation = (
  requested: ProfileLocation,
  options: {
    allowBootstrapRuntimeFiles?: boolean;
    allowMissingDatabase?: boolean;
    platform?: NodeJS.Platform;
    arch?: string;
  } = {}
) => {
  try {
    const info = resolveProfileRoot(requested);
    const directory = info.directory;
    const identity = directoryStat(directory);
    const inspected = inspectProfileLocation(info, options);
    const recovery = inspected.missingDatabase ? createMissingProfile(info) : undefined;
    let recovered = false;
    const { markerPath, markerStat, readMarker } = inspected;
    let profileCreated = inspected.profileCreated;
    let initialized = false;
    let restorePending = inspected.restorePending;
    let profileIdentity = profileCreated && !recovery ? directoryStat(info.profileDirectory) : null;
    const verifyRoot = () => {
      const current = directoryStat(directory);
      if (
        profileMarkerPath(directory) !== markerPath ||
        current.dev !== identity.dev ||
        current.ino !== identity.ino
      )
        throw new ProfileLocationError("LOCATION_UNAVAILABLE");
    };
    const verify = async () => {
      try {
        verifyRoot();
        if (restorePending) {
          const current = directoryStat(info.profileDirectory);
          if (!profileIdentity || current.dev !== profileIdentity.dev || current.ino !== profileIdentity.ino)
            throw new ProfileLocationError("LOCATION_UNAVAILABLE");
          await recoverDatabaseRestore(info.profileDirectory, readDatabaseFileName(info.profileDirectory));
          restorePending = false;
        }
        if (recovery) {
          recovery.verify();
          if (recovery.pending) return;
          if (!recovered) {
            inspectProfile(info.profileDirectory);
            profileIdentity = directoryStat(info.profileDirectory);
            profileCreated = true;
            await writePrivateFileAtomic(markerPath, JSON.stringify({ version: 1, profileCreated: true }));
            verifyRoot();
            recovered = true;
            initialized = true;
          }
        }
        if (initialized || markerStat) {
          const saved = readMarker();
          if (profileCreated && !saved.profileCreated) throw new ProfileLocationError("LOCATION_UNSAFE");
          profileCreated ||= saved.profileCreated;
        }
        const present = Boolean(fs.lstatSync(info.profileDirectory, { throwIfNoEntry: false }));
        if (profileCreated || present) {
          const current = directoryStat(info.profileDirectory);
          if (profileIdentity && (profileIdentity.dev !== current.dev || profileIdentity.ino !== current.ino))
            throw new ProfileLocationError("LOCATION_UNAVAILABLE");
          inspectProfile(info.profileDirectory);
          profileIdentity = current;
        }
        if (!initialized || (present && !profileCreated)) {
          profileCreated ||= present;
          await writePrivateFileAtomic(markerPath, JSON.stringify({ version: 1, profileCreated }));
          verifyRoot();
        }
        initialized = true;
      } catch (error) {
        if (error instanceof ProfileLocationError || error instanceof DatabaseRestoreRecoveryError)
          throw error;
        throw new ProfileLocationError(storageAccessFault(error) ?? "LOCATION_UNAVAILABLE");
      }
    };
    const runtimeNamespace = `${options.platform ?? process.platform}-${options.arch ?? process.arch}`;
    if (!/^[a-z0-9]+-[a-z0-9]+$/.test(runtimeNamespace)) throw new ProfileLocationError("LOCATION_INVALID");
    for (const name of ["session", "logs", "crashdumps"]) {
      const legacy = path.join(directory, name);
      if (fs.lstatSync(legacy, { throwIfNoEntry: false })) directoryStat(legacy);
    }
    const ensureRuntimeDirectory = (location: string) => {
      const stat = fs.lstatSync(location, { throwIfNoEntry: false });
      if (stat) directoryStat(location);
      else fs.mkdirSync(location, { mode: PRIVATE_DIRECTORY_MODE });
      return location;
    };
    const runtimeRoot = ensureRuntimeDirectory(path.join(directory, "runtime"));
    const platformRoot = ensureRuntimeDirectory(path.join(runtimeRoot, runtimeNamespace));
    const runtimePaths = {
      userData: ensureRuntimeDirectory(path.join(platformRoot, "electron")),
      session: ensureRuntimeDirectory(path.join(platformRoot, "session")),
      logs: ensureRuntimeDirectory(path.join(platformRoot, "logs")),
      crashdumps: ensureRuntimeDirectory(path.join(platformRoot, "crashdumps"))
    };
    return { info, verify, runtimePaths, ...(recovery ? { recovery } : {}) };
  } catch (error) {
    if (error instanceof ProfileLocationError || error instanceof DatabaseRestoreRecoveryError) throw error;
    throw new ProfileLocationError(storageAccessFault(error) ?? "LOCATION_UNAVAILABLE");
  }
};
export const inspectProfileLocation = (
  info: ProfileLocation,
  options: { allowBootstrapRuntimeFiles?: boolean; allowMissingDatabase?: boolean } = {}
) => {
  const directory = info.directory;
  const markerPath = profileMarkerPath(directory);
  const markerStat = regularFile(markerPath, false);
  let profileCreated = false;
  let missingDatabase = false;
  let restorePending = false;
  const inspect = () => {
    const profile = fs.lstatSync(info.profileDirectory, { throwIfNoEntry: false });
    if (profile) directoryStat(info.profileDirectory);
    const name = readDatabaseFileName(info.profileDirectory);
    if (hasPendingDatabaseRestore(info.profileDirectory, name)) {
      // Inspection precedes the instance lock. Only verify() after ownership may perform recovery.
      if (!options.allowMissingDatabase) throw new ProfileLocationError("LOCATION_UNAVAILABLE");
      regularFile(path.join(info.profileDirectory, "vapicore.first-run.json"));
      restorePending = true;
      return;
    }
    const database = fs.lstatSync(path.join(info.profileDirectory, name), { throwIfNoEntry: false });
    if (options.allowMissingDatabase && !database) {
      if (!markerStat) regularFile(path.join(info.profileDirectory, "vapicore.first-run.json"));
      missingDatabase = true;
      return;
    }
    inspectProfile(info.profileDirectory);
  };
  const readMarker = () => {
    const stat = regularFile(markerPath);
    if (stat!.size > 1024) throw new ProfileLocationError("LOCATION_UNSAFE");
    return markerSchema.parse(JSON.parse(fs.readFileSync(markerPath, "utf8")));
  };
  if (markerStat) profileCreated = readMarker().profileCreated;
  else {
    const entries = fs.readdirSync(directory);
    const bootstrapFiles = new Set(["SingletonCookie", "SingletonLock", "SingletonSocket"]);
    const onlyBootstrapFiles =
      options.allowBootstrapRuntimeFiles && entries.every((name) => bootstrapFiles.has(name));
    if (entries.length && !onlyBootstrapFiles) {
      if (
        !entries.includes("profile") ||
        entries.some(
          (name) =>
            (/\.(?:db|sqlite|sqlite3)$/i.test(name) && name !== CHROMIUM_PERFORMANCE_DATABASE) ||
            name === "vapicore.first-run.json"
        )
      )
        throw new ProfileLocationError("LOCATION_UNSAFE");
      for (const suffix of ["", "-journal", "-wal", "-shm"])
        regularFile(path.join(directory, CHROMIUM_PERFORMANCE_DATABASE + suffix), false);
      inspect();
      profileCreated = true;
    }
  }
  if (profileCreated || fs.existsSync(info.profileDirectory)) {
    inspect();
    profileCreated = true;
  }
  return {
    markerPath,
    markerStat,
    profileCreated,
    missingDatabase,
    restorePending,
    readMarker,
    bootstrapReady: !markerStat && !profileCreated
  };
};

export type PreparedProfileLocation = ReturnType<typeof prepareProfileLocation>;

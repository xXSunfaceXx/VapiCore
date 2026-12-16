import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { ProfileLocationError, profileMarkerPath } from "./profile-location-contract";
import { readDatabaseFileName, DATABASE_PATH_CONFIG } from "./database-file";
import { PRIVATE_DIRECTORY_MODE } from "../private-files";
import { setPrivateModeSync } from "../private-permissions";
import type { ProfileLocation } from "../../shared/application/location-contract";

const identity = (filename: string) => {
  const stat = fs.lstatSync(filename, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isDirectory()) throw new ProfileLocationError("LOCATION_UNSAFE");
  return `${stat.dev}:${stat.ino}`;
};
const fileStamp = (filename: string) => {
  const stat = fs.lstatSync(filename, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 4096)
    throw new ProfileLocationError("LOCATION_UNSAFE");
  return [stat.dev, stat.ino, createHash("sha256").update(fs.readFileSync(filename)).digest("hex")];
};

export const createMissingProfile = (info: ProfileLocation) => {
  const rootIdentity = identity(info.directory);
  const profileIdentity = identity(info.profileDirectory);
  const snapshot = (directory: string) => {
    const name = readDatabaseFileName(directory);
    if (fs.lstatSync(path.join(directory, name), { throwIfNoEntry: false }))
      throw new ProfileLocationError("LOCATION_CHANGED");
    return JSON.stringify([
      identity(directory),
      fileStamp(path.join(directory, DATABASE_PATH_CONFIG)),
      fileStamp(path.join(directory, "vapicore.first-run.json"))
    ]);
  };
  const expected = snapshot(info.profileDirectory);
  const marker = JSON.stringify(fileStamp(profileMarkerPath(info.directory)));
  let publishedIdentity: string | null = null;
  const verify = () => {
    if (identity(info.directory) !== rootIdentity) throw new ProfileLocationError("LOCATION_CHANGED");
    if (publishedIdentity) {
      if (identity(info.profileDirectory) !== publishedIdentity)
        throw new ProfileLocationError("LOCATION_CHANGED");
      return;
    }
    if (
      snapshot(info.profileDirectory) !== expected ||
      JSON.stringify(fileStamp(profileMarkerPath(info.directory))) !== marker
    )
      throw new ProfileLocationError("LOCATION_CHANGED");
  };
  return {
    get pending() {
      return publishedIdentity === null;
    },
    verify,
    publish: (temporary: string) => {
      verify();
      if (
        publishedIdentity ||
        path.dirname(temporary) !== info.directory ||
        temporary === info.profileDirectory
      )
        throw new ProfileLocationError("LOCATION_CHANGED");
      const stagedIdentity = identity(temporary);
      if (!stagedIdentity) throw new ProfileLocationError("LOCATION_CHANGED");
      let archive: string | null = null;
      let moved = false;
      try {
        if (profileIdentity) {
          archive = fs.mkdtempSync(path.join(info.directory, ".profile-before-setup-"));
          setPrivateModeSync(archive, PRIVATE_DIRECTORY_MODE);
          fs.renameSync(info.profileDirectory, path.join(archive, "profile"));
          moved = true;
          if (snapshot(path.join(archive, "profile")) !== expected)
            throw new ProfileLocationError("LOCATION_CHANGED");
        }
        if (
          identity(info.directory) !== rootIdentity ||
          fs.lstatSync(info.profileDirectory, { throwIfNoEntry: false }) ||
          identity(temporary) !== stagedIdentity ||
          JSON.stringify(fileStamp(profileMarkerPath(info.directory))) !== marker
        )
          throw new ProfileLocationError("LOCATION_CHANGED");
        fs.renameSync(temporary, info.profileDirectory);
        publishedIdentity = stagedIdentity;
      } catch (error) {
        if (
          moved &&
          archive &&
          identity(info.directory) === rootIdentity &&
          !fs.lstatSync(info.profileDirectory, { throwIfNoEntry: false }) &&
          identity(path.join(archive, "profile")) === profileIdentity
        ) {
          fs.renameSync(path.join(archive, "profile"), info.profileDirectory);
          moved = false;
        }
        throw error;
      } finally {
        if (archive && !moved) fs.rmdirSync(archive);
      }
    }
  };
};

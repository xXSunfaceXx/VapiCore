import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { PRIVATE_DIRECTORY_MODE } from "../private-files";

const canonicalInstancePath = (directory: string, allowMissing: boolean) => {
  if (!allowMissing) return fs.realpathSync(directory);
  const paths = process.platform === "win32" ? path.win32 : path.posix;
  let candidate = directory;
  while (!fs.lstatSync(candidate, { throwIfNoEntry: false })) {
    const parent = paths.dirname(candidate);
    if (parent === candidate) {
      // The locator already stores a canonical path. A detached Windows volume has no existing ancestor.
      const windowsVolume = /^(?:[a-z]:|\\\\[\w-][\w.-]*\\[^\\/:*?"<>|]+)\\$/i.test(candidate);
      if (
        process.platform === "win32" &&
        windowsVolume &&
        directory !== candidate &&
        paths.resolve(directory) === directory
      )
        return directory;
      throw new Error("LOCATION_UNSAFE");
    }
    candidate = parent;
  }
  if (!fs.statSync(candidate).isDirectory()) throw new Error("LOCATION_UNSAFE");
  return paths.join(fs.realpathSync(candidate), paths.relative(candidate, directory));
};

export const prepareProfileInstance = (
  profileDirectory: string,
  temporaryDirectory = os.tmpdir(),
  options: { allowMissingDirectory?: boolean } = {}
) => {
  const owner = process.getuid?.();
  const parent = path.join(temporaryDirectory, `vapicore-instances-${owner ?? "user"}`);
  const requireDirectory = (directory: string) => {
    try {
      fs.mkdirSync(directory, { mode: PRIVATE_DIRECTORY_MODE });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    const stat = fs.lstatSync(directory);
    if (!stat.isDirectory() || (owner !== undefined && (stat.uid !== owner || (stat.mode & 0o077) !== 0)))
      throw new Error("LOCATION_UNSAFE");
    return stat;
  };
  requireDirectory(parent);
  const canonical = canonicalInstancePath(profileDirectory, options.allowMissingDirectory === true);
  const identity = process.platform === "win32" ? canonical.toLowerCase() : canonical;
  const directory = path.join(parent, createHash("sha256").update(identity).digest("hex"));
  const original = requireDirectory(directory);
  return {
    directory,
    dispose: () => {
      try {
        const current = fs.lstatSync(directory);
        if (!current.isDirectory() || current.dev !== original.dev || current.ino !== original.ino) return;
        fs.rmdirSync(directory);
      } catch (error) {
        if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes((error as NodeJS.ErrnoException).code ?? ""))
          throw error;
      }
    }
  };
};

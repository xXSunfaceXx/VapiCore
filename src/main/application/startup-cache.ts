import fs from "node:fs";
import path from "node:path";
import type { z } from "zod";
import { readBoundedFile } from "../bounded-file";
import { writePrivateFileAtomic } from "../private-files";

/** Only validated appearance hints may be read before the database is unlocked. */
export function createStartupCache<T>(
  directory: string,
  name: "startup-theme.json" | "window-size.json",
  schema: z.ZodType<T>
) {
  const filename = path.join(directory, name);
  let identity: fs.Stats | undefined;
  const verifyDirectory = () => {
    const current = fs.lstatSync(directory, { throwIfNoEntry: false });
    if (
      !path.isAbsolute(directory) ||
      !identity?.isDirectory() ||
      !current?.isDirectory() ||
      current.isSymbolicLink() ||
      current.dev !== identity.dev ||
      current.ino !== identity.ino ||
      fs.realpathSync(directory) !== directory
    )
      throw new Error("Startup cache directory changed.");
  };
  let saved: T | undefined;
  try {
    identity = fs.lstatSync(directory, { throwIfNoEntry: false });
    verifyDirectory();
    saved = schema.parse(JSON.parse(readBoundedFile(filename, 256, { singleLink: true }).toString("utf8")));
  } catch {
    // An absent or damaged appearance hint must not prevent unlocking a database.
  }
  return {
    get: () => saved,
    save: async (input: T) => {
      const value = schema.parse(input);
      const data = JSON.stringify(value);
      if (data === JSON.stringify(saved)) return;
      verifyDirectory();
      const stat = fs.lstatSync(filename, { throwIfNoEntry: false });
      if (stat && (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1))
        throw new Error("Unsafe startup cache file.");
      await writePrivateFileAtomic(filename, data + "\n");
      saved = value;
    }
  };
}

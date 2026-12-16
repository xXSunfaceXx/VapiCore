import fs from "node:fs";
import path from "node:path";
import { DEFAULT_UI_THEME, type UiThemePreference } from "../../shared/ui-theme";
import { startupThemeFileSchema, startupThemeSchema } from "../../shared/application/startup-theme-contract";
import { writePrivateFileAtomic } from "../private-files";

export const STARTUP_THEME_FILE = "startup-theme.json";

/** Cosmetic cache only. Neither database configuration nor authorization is read from this file. */
export function createStartupTheme(directory: string) {
  const filename = path.join(directory, STARTUP_THEME_FILE);
  const identity = fs.lstatSync(directory, { throwIfNoEntry: false });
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
      throw new Error("Startup theme directory changed.");
  };
  let saved: UiThemePreference | null = null;
  try {
    verifyDirectory();
    const stat = fs.lstatSync(filename, { throwIfNoEntry: false });
    if (stat?.isFile() && !stat.isSymbolicLink() && stat.size <= 256) {
      const fd = fs.openSync(filename, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
      try {
        const opened = fs.fstatSync(fd);
        if (!opened.isFile() || opened.dev !== stat.dev || opened.ino !== stat.ino || opened.size > 256)
          throw new Error("Startup theme file changed.");
        const bytes = Buffer.alloc(257);
        const length = fs.readSync(fd, bytes, 0, bytes.length, 0);
        if (length > 256) throw new Error("Startup theme file too large.");
        saved = startupThemeFileSchema.parse(JSON.parse(bytes.subarray(0, length).toString("utf8"))).theme;
      } finally {
        fs.closeSync(fd);
      }
    }
  } catch {
    // An absent or damaged appearance hint must not prevent unlocking a database.
  }
  return {
    get: (): UiThemePreference => saved ?? DEFAULT_UI_THEME,
    save: async (input: UiThemePreference) => {
      const theme = startupThemeSchema.parse(input);
      if (theme === saved) return;
      verifyDirectory();
      const stat = fs.lstatSync(filename, { throwIfNoEntry: false });
      if (stat && (!stat.isFile() || stat.isSymbolicLink())) throw new Error("Unsafe startup theme file.");
      await writePrivateFileAtomic(filename, JSON.stringify({ version: 1, theme }) + "\n");
      saved = theme;
    }
  };
}

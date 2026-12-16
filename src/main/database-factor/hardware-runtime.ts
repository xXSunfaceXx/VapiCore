import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { z } from "zod";
import { readBoundedFile } from "../bounded-file";

const capability = z.strictObject({
  version: z.literal(2),
  available: z.literal(true),
  platform: z.literal(process.platform),
  arch: z.literal(process.arch),
  files: z.record(z.string().regex(/^[A-Za-z0-9_+-][A-Za-z0-9_.+-]*$/), z.string().regex(/^[a-f0-9]{64}$/))
});

const binary = (name: string) => (process.platform === "win32" ? name + ".exe" : name);

// Capture the packaged inventory once. A later replacement of the marker must not authorize new bytes.
export function fidoRuntimeCheck(directory: string) {
  try {
    const marker = readBoundedFile(path.join(directory, "capability.json"), 65536);
    const { files } = capability.parse(JSON.parse(marker.toString("utf8")));
    const flatpak = process.platform === "linux" && fs.existsSync("/.flatpak-info");
    const dialog = binary("pinentry");
    if (flatpak) delete files[dialog];
    const names = Object.keys(files);
    if (
      !files[binary("vapicore-fido")] ||
      names.length > 128 ||
      !["libfido2", "libcrypto"].every((prefix) => names.some((n) => n.toLowerCase().startsWith(prefix)))
    )
      return () => false;
    return () => {
      try {
        for (const name of fs.readdirSync(directory)) {
          if (
            ((!flatpak && name === dialog) || /\.(?:dll|dylib|so(?:\.\d+)*)$/i.test(name)) &&
            !Object.hasOwn(files, name)
          )
            return false;
        }
        for (const name of names) {
          const bytes = readBoundedFile(path.join(directory, name), 128 * 1024 * 1024);
          if (createHash("sha256").update(bytes).digest("hex") !== files[name]) return false;
        }
        return true;
      } catch {
        return false;
      }
    };
  } catch {
    return () => false;
  }
}

export function systemGpg(candidates: readonly string[]) {
  for (const candidate of candidates) {
    if (!path.isAbsolute(candidate)) continue;
    try {
      // Resolve package-manager symlinks once and launch only this absolute file.
      const filename = fs.realpathSync(candidate);
      const initial = fs.lstatSync(filename);
      if (!initial.isFile() || !initial.size || (process.platform !== "win32" && initial.mode & 0o002))
        continue;
      fs.accessSync(filename, fs.constants.X_OK);
      return {
        filename,
        unchanged: () => {
          try {
            const current = fs.lstatSync(filename);
            return (
              current.isFile() &&
              current.dev === initial.dev &&
              current.ino === initial.ino &&
              current.size === initial.size &&
              current.ctimeMs === initial.ctimeMs &&
              current.mtimeMs === initial.mtimeMs &&
              current.mode === initial.mode
            );
          } catch {
            return false;
          }
        }
      };
    } catch {
      continue;
    }
  }
  return undefined;
}

import fs from "node:fs";
import path from "node:path";
import { setPrivateMode } from "../private-permissions";
import type { PreparedProfileLocation } from "./profile-location";
import { UpdateDownloadError, type UpdateStagingGuard } from "./update-download";
import { UpdateTransportError } from "./update-transport";
import { updateArchitectureSchema, updatePlatformSchema } from "../../shared/application/update-contract";

export function createUpdateStaging(options: {
  location: Pick<PreparedProfileLocation, "info" | "runtimePaths" | "verify">;
  platform: string;
  arch: string;
}): UpdateStagingGuard & Readonly<{ directory: string }> {
  const root = options.location.info.directory;
  const fail = () => new UpdateDownloadError("UPDATE_STAGING_CHANGED");
  if (
    !updatePlatformSchema.safeParse(options.platform).success ||
    !updateArchitectureSchema.safeParse(options.arch).success ||
    !path.isAbsolute(root) ||
    path.parse(root).root === root ||
    path.normalize(root) !== root
  )
    throw fail();
  const runtime = path.join(root, "runtime");
  const platform = path.join(runtime, `${options.platform}-${options.arch}`);
  const directory = path.join(platform, "updates");
  if (options.location.runtimePaths.userData !== path.join(platform, "electron")) throw fail();
  const ancestors = [root, runtime, platform].map((filename) => {
    const stat = fs.lstatSync(filename);
    if (!stat.isDirectory() || fs.realpathSync(filename) !== filename) throw fail();
    return { filename, stat };
  });
  let identity: fs.Stats | undefined;
  let prepared = false;
  let preparing: Promise<void> | undefined;
  const same = (previous: fs.Stats, current: fs.Stats) =>
    current.isDirectory() && previous.dev === current.dev && previous.ino === current.ino;
  const verifyAncestors = async () => {
    for (const ancestor of ancestors) {
      if (
        !same(ancestor.stat, await fs.promises.lstat(ancestor.filename)) ||
        (await fs.promises.realpath(ancestor.filename)) !== ancestor.filename
      )
        throw fail();
    }
  };
  const verify = async () => {
    try {
      await verifyAncestors();
      if (
        !identity ||
        !same(identity, await fs.promises.lstat(directory)) ||
        (await fs.promises.realpath(directory)) !== directory
      )
        throw fail();
    } catch {
      throw fail();
    }
  };
  const checkSignal = (signal: AbortSignal) => {
    if (signal.aborted) throw new UpdateTransportError("UPDATE_CANCELLED");
  };
  const initialize = async (signal: AbortSignal) => {
    checkSignal(signal);
    try {
      await options.location.verify();
      await verifyAncestors();
      checkSignal(signal);
      if (!identity) {
        try {
          await fs.promises.mkdir(directory, { mode: 0o700 });
        } catch (error) {
          if ((error as NodeJS.ErrnoException)?.code !== "EEXIST") throw error;
        }
        const current = await fs.promises.lstat(directory);
        if (!current.isDirectory() || (await fs.promises.realpath(directory)) !== directory) throw fail();
        identity = current;
      }
      await verify();
      checkSignal(signal);
      await setPrivateMode(directory, 0o700);
      await verify();
      await fs.promises.access(directory, fs.constants.R_OK | fs.constants.W_OK | fs.constants.X_OK);
      checkSignal(signal);
      prepared = true;
    } catch (error) {
      if (error instanceof UpdateDownloadError || error instanceof UpdateTransportError) throw error;
      throw new UpdateDownloadError("UPDATE_STORAGE_FAILED");
    }
  };
  return Object.freeze({
    directory,
    verify,
    async prepare(signal) {
      checkSignal(signal);
      if (!prepared) {
        preparing ??= initialize(signal).finally(() => {
          preparing = undefined;
        });
        await preparing;
      }
      checkSignal(signal);
      await verify();
    }
  });
}

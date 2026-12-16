import fs from "node:fs";
import path from "node:path";
import type { UpdateTarget } from "../../shared/application/update-contract";
import {
  PORTABLE_LAYOUT_MARKER,
  portableDirectoryNames,
  type PortableTarget
} from "../../shared/portable-layout";
import { hasNestedPortableData, parsePortableLayout } from "./portable-layout";
import { verifyPortableExecutable } from "./portable-executable";
import { captureUpdatePath, readUpdateJson, readUpdateRelease, type UpdateRelease } from "./update-release";
import { UpdateVerificationError } from "./update-verification";
import { createUpdateStaging } from "./update-staging";
import type { PreparedProfileLocation } from "./profile-location";
import type { UpdateConfiguration } from "./update-service";
import type { UpdateSource } from "./update-source";
import type { createUpdateSession } from "./update-session";

export type UpdateRuntimeInput = {
  isPackaged: boolean;
  defaultApp?: boolean;
  storeBuild?: boolean;
  platform: NodeJS.Platform;
  arch: string;
  version: string;
  executablePath: string;
  applicationPath: string;
  resourcesDirectory: string;
  environment: Readonly<Record<string, string | undefined>>;
  flatpak: boolean;
};
const invalid = () => new UpdateVerificationError("UPDATE_NOT_CONFIGURED");
const inside = (directory: string, filename: string) => {
  const relative = path.relative(directory, filename);
  return (
    Boolean(relative) &&
    relative !== ".." &&
    !relative.startsWith(".." + path.sep) &&
    !path.isAbsolute(relative)
  );
};

export function resolveRuntimeUpdateTarget(
  input: UpdateRuntimeInput,
  release: Pick<UpdateRelease, "build" | "verify">
) {
  if (
    !input.isPackaged ||
    input.defaultApp ||
    input.storeBuild ||
    release.build.platform !== input.platform ||
    release.build.arch !== input.arch ||
    release.build.version !== input.version ||
    input.environment.PORTABLE_EXECUTABLE_DIR?.trim()
  )
    throw invalid();
  const observations: Array<() => void> = [release.verify];
  const watch = (filename: string, kind: "file" | "directory") => {
    const captured = captureUpdatePath(filename, kind);
    observations.push(captured.verify);
    return captured.filename;
  };
  const executable = watch(input.executablePath, "file");
  const resources = watch(input.resourcesDirectory, "directory");
  const application = watch(input.applicationPath, "file");
  if (application !== path.join(resources, "app.asar")) throw invalid();
  let program = watch(path.dirname(executable), "directory");
  const build = release.build;
  const appImage = input.environment.APPIMAGE?.trim();
  const appDir = input.environment.APPDIR?.trim();
  const flatpak = input.flatpak || Boolean(input.environment.FLATPAK_ID?.trim());
  if (input.platform === "linux") {
    if (resources !== path.join(program, "resources")) throw invalid();
    if (build.format === "appimage") {
      if (flatpak || !appImage || !appDir) throw invalid();
      const mount = watch(appDir, "directory");
      const image = watch(appImage, "file");
      if (!inside(mount, executable) || !inside(mount, resources)) throw invalid();
      verifyPortableExecutable(image, `linux-${build.arch}`);
      program = watch(path.dirname(image), "directory");
    } else if (build.format === "flatpak") {
      if (!flatpak || appImage || appDir) throw invalid();
    } else if (build.format !== "tar" || flatpak || appImage || appDir) throw invalid();
  } else if (input.platform === "win32") {
    if (build.format !== "nsis" || flatpak || resources !== path.join(program, "resources")) throw invalid();
    verifyPortableExecutable(executable, `win32-${build.arch}`);
  } else if (input.platform === "darwin") {
    if (build.format !== "dmg" || flatpak || path.basename(program) !== "MacOS") throw invalid();
    const contents = path.dirname(program);
    if (
      path.basename(contents) !== "Contents" ||
      !path.basename(path.dirname(contents)).endsWith(".app") ||
      resources !== path.join(contents, "Resources")
    )
      throw invalid();
    program = watch(path.dirname(contents), "directory");
  } else throw invalid();

  const markerFile = path.join(program, PORTABLE_LAYOUT_MARKER);
  const markerExists = Boolean(fs.lstatSync(markerFile, { throwIfNoEntry: false }));
  let format: UpdateTarget["format"] = build.format;
  if (markerExists) {
    if (!((input.platform === "linux" && build.format === "appimage") || input.platform === "win32"))
      throw invalid();
    const file = readUpdateJson(markerFile, 1024);
    if (fs.lstatSync(markerFile).nlink !== 1) throw invalid();
    const marker = parsePortableLayout(file.value);
    const target = `${input.platform}-${input.arch}` as PortableTarget;
    if (
      marker.target !== target ||
      path.basename(program) !== portableDirectoryNames[target] ||
      path.dirname(program) === path.parse(program).root ||
      hasNestedPortableData(program) ||
      fs.lstatSync(path.join(program, ".vapicore-portable"), { throwIfNoEntry: false })
    )
      throw invalid();
    observations.push(file.verify);
    observations.push(() => {
      if (
        fs.lstatSync(markerFile).nlink !== 1 ||
        hasNestedPortableData(program) ||
        fs.lstatSync(path.join(program, ".vapicore-portable"), { throwIfNoEntry: false })
      )
        throw invalid();
    });
    format = "portable-zip";
  } else
    observations.push(() => {
      if (fs.lstatSync(markerFile, { throwIfNoEntry: false })) throw invalid();
    });
  const verify = () => {
    try {
      for (const observe of observations) observe();
    } catch {
      throw invalid();
    }
  };
  verify();
  return Object.freeze({
    target: Object.freeze({
      currentVersion: build.version,
      channel: build.channel,
      platform: build.platform,
      arch: build.arch,
      format
    }),
    verify
  });
}

export function prepareUpdateRuntime(options: {
  input: UpdateRuntimeInput;
  location: Pick<PreparedProfileLocation, "info" | "runtimePaths" | "verify">;
  createSession: (sources: readonly UpdateSource[]) => ReturnType<typeof createUpdateSession>;
}): Readonly<{
  status: "unconfigured" | "invalid" | "configured";
  configuration?: UpdateConfiguration;
  dispose: () => Promise<void>;
}> {
  const inactive = (status: "unconfigured" | "invalid") => Object.freeze({ status, dispose: async () => {} });
  if (!options.input.isPackaged || options.input.defaultApp || options.input.storeBuild)
    return inactive("unconfigured");
  try {
    const release = readUpdateRelease(options.input.resourcesDirectory);
    if (!release) return inactive("unconfigured");
    const runtime = resolveRuntimeUpdateTarget(options.input, release);
    const staging = createUpdateStaging({
      location: options.location,
      platform: runtime.target.platform,
      arch: runtime.target.arch
    });
    const session = options.createSession([release.primary, ...(release.mirror ? [release.mirror] : [])]);
    const configuration: UpdateConfiguration = Object.freeze({
      primary: release.primary,
      mirror: release.mirror,
      keys: release.keys,
      target: runtime.target,
      stagingDirectory: staging.directory,
      stagingGuard: staging,
      verifyRuntime: runtime.verify,
      fetchImpl: session.fetchImpl,
      dispose: session.dispose
    });
    return Object.freeze({ status: "configured", configuration, dispose: session.dispose });
  } catch {
    return inactive("invalid");
  }
}

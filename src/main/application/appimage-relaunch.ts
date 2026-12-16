import { spawn } from "node:child_process";
import fs from "node:fs";
import { captureUpdatePath, readLocalLinuxBuild, readUpdateRelease } from "./update-release";
import { resolveRuntimeUpdateTarget, type UpdateRuntimeInput } from "./update-runtime";

function launchImage(filename: string, args: readonly string[]) {
  // Electron's Linux relaunch helper sets no_new_privs. FUSE needs the normal desktop launch context.
  const child = spawn(filename, args, { detached: true, stdio: "ignore", shell: false });
  return new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}

export function createAppImageRelaunch(
  input: UpdateRuntimeInput,
  args: readonly string[],
  launch = launchImage
) {
  const image = input.environment.APPIMAGE;
  if (
    input.platform !== "linux" ||
    !input.isPackaged ||
    input.defaultApp ||
    input.storeBuild ||
    input.flatpak ||
    input.environment.FLATPAK_ID ||
    !image
  )
    return undefined;
  const capture = () => {
    const release =
      readUpdateRelease(input.resourcesDirectory) ??
      readLocalLinuxBuild(input.resourcesDirectory, "appimage");
    if (release?.build.format !== "appimage") throw new Error("Missing AppImage identity");
    const runtime = resolveRuntimeUpdateTarget(input, release);
    const file = captureUpdatePath(image, "file");
    fs.accessSync(file.filename, fs.constants.X_OK);
    return { file, runtime };
  };
  const launchArgs = [...args];
  let original: ReturnType<typeof capture> | undefined;
  try {
    original = capture();
  } catch {
    // An unrecognized installation can still open its profile. Only a relaunch needs this identity.
  }
  return (replacement?: string) => {
    if (!original || (replacement !== undefined && replacement !== original.file.filename))
      throw new Error("Invalid AppImage relaunch target");
    const { file, runtime } = replacement === undefined ? original : capture();
    if (file.filename !== original.file.filename) throw new Error("AppImage path changed");
    const verify = () => {
      runtime.verify();
      file.verify();
    };
    verify();
    return async () => {
      verify();
      await launch(file.filename, launchArgs);
    };
  };
}

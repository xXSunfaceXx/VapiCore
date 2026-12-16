import path from "node:path";

type LaunchPathInput = {
  portableExecutableDir?: string;
  appImagePath?: string;
  platform?: NodeJS.Platform;
  isPackaged: boolean;
  execPath: string;
  cwd: string;
};

export const resolveAppLaunchRootDir = (input: LaunchPathInput) => {
  const platform = input.platform ?? process.platform;
  const paths = platform === "win32" ? path.win32 : path.posix;
  const portableExecutableDir = input.portableExecutableDir?.trim();
  if (platform === "win32" && portableExecutableDir) {
    return paths.resolve(input.cwd, portableExecutableDir);
  }
  const appImagePath = input.appImagePath?.trim();
  if (platform === "linux" && appImagePath) {
    return paths.dirname(paths.resolve(input.cwd, appImagePath));
  }
  if (!input.isPackaged) return paths.resolve(input.cwd);
  const executable = paths.resolve(input.cwd, input.execPath);
  if (platform === "darwin") {
    const bundle = executable.match(/^(.*\.app)\/Contents\/MacOS\/[^/]+$/i)?.[1];
    if (bundle) return paths.dirname(bundle);
  }
  return paths.dirname(executable);
};

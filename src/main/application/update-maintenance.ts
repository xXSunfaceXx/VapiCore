import type { UpdateInstallerPort } from "./update-installation";
import type { UpdateRuntimeInput } from "./update-runtime";
import type { UpdateStagingGuard } from "./update-download";

export type UpdateMaintenanceOptions = {
  input: UpdateRuntimeInput;
  downloads: { directory: string; stagingGuard?: UpdateStagingGuard };
  canShutdown: UpdateInstallerPort["canShutdown"];
  isReady: () => Promise<boolean>;
  handoff: () => Promise<void>;
  restart: (filename: string) => Promise<void>;
  args: string[];
};

export type UpdateMaintenance = {
  pending: () => Promise<boolean>;
  recover: () => Promise<unknown>;
  install: <Result>(operation: (installer: UpdateInstallerPort) => Promise<Result>) => Promise<Result>;
};

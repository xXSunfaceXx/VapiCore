import { owner, parseInput, type ProfileCommandContext } from "./profile-command-context";
import { type createNetworkService, readNetworkPermission } from "./network-service";
import type { createExchangeService } from "./exchange-service";
import { atfUsageRequestSchema, atfUsageCancelSchema } from "../../shared/application/atf-usage-contract";
import { type createUpdateService, UpdateServiceError, type UpdateConfiguration } from "./update-service";
import { updateDownloadRequestSchema, updateRunning } from "../../shared/application/update-state-contract";
import { updateSettingsChangeSchema } from "../../shared/application/update-settings-contract";
import {
  readUpdatePreferences,
  changeUpdatePreferences,
  recordUpdateAttempt,
  automaticUpdateDue
} from "./update-preferences";
import {
  networkPermissionSchema,
  catalogUpdateRequestSchema,
  catalogCancelRequestSchema
} from "../../shared/application/network-contract";
import { hydrateCatalogSeed } from "./catalog-seed";

type NetworkContext = ProfileCommandContext & {
  network: ReturnType<typeof createNetworkService>;
  updates: ReturnType<typeof createUpdateService>;
  exchange: Pick<ReturnType<typeof createExchangeService>, "stopInput" | "stopNetworkInput">;
  options: { updates?: UpdateConfiguration; catalogSeedPath?: string };
};

export function createNetworkCommands({
  run,
  requireDatabase,
  network,
  updates,
  exchange,
  options
}: NetworkContext) {
  let automaticCheck = false;
  const updateSettings = () => {
    const preferences = readUpdatePreferences(requireDatabase());
    return {
      configured: updates.getState().phase !== "unconfigured",
      automaticChecks: preferences.automaticChecks,
      interval: preferences.interval,
      source: preferences.source,
      availableSources:
        updates.getState().phase === "unconfigured"
          ? []
          : [options.updates?.primary, options.updates?.mirror].flatMap((source) =>
              source ? [source.provider] : []
            ),
      revision: preferences.revision
    };
  };
  const startUpdates = (automatic: boolean) =>
    run(() => {
      const active = requireDatabase();
      const previous = updates.getState();
      if (
        automatic &&
        (!readNetworkPermission(active).enabled ||
          previous.phase === "unconfigured" ||
          updateRunning(previous) ||
          previous.phase === "downloaded" ||
          !automaticUpdateDue(active))
      )
        return previous;
      const next = updates.startCheck(readUpdatePreferences(active).source);
      automaticCheck = automatic;
      if (next.phase === "checking" && previous.phase !== "checking") {
        try {
          recordUpdateAttempt(active);
        } catch (error) {
          updates.cancel();
          throw error;
        }
      }
      return next;
    });
  const stopNetworkServices = () => {
    network.stop();
    automaticCheck = false;
    updates.reset();
  };

  const commands = {
    releaseAtfUsageOwner: (ownerId: number) => network.stopUsage(owner(ownerId)),
    stopNetworkRequests: () => {
      exchange.stopInput();
      stopNetworkServices();
    },
    getUpdateState: () =>
      run(() => {
        requireDatabase();
        return updates.getState();
      }),
    getUpdateSettings: () => run(updateSettings),
    changeUpdateSettings: (input: unknown) =>
      run(() => {
        const command = parseInput(updateSettingsChangeSchema, input);
        if (command.automaticChecks && !updateSettings().configured)
          throw new UpdateServiceError("UPDATE_NOT_CONFIGURED");
        const current = updateSettings();
        const sourceChanged = command.source !== undefined && command.source !== current.source;
        if (command.source && command.source !== "auto" && !current.availableSources.includes(command.source))
          throw new UpdateServiceError("UPDATE_NOT_CONFIGURED");
        if (sourceChanged) {
          const state = updates.getState();
          if (updateRunning(state) || state.phase === "downloaded")
            throw new UpdateServiceError("UPDATE_BUSY");
        }
        changeUpdatePreferences(requireDatabase(), command);
        if (sourceChanged) updates.reset();
        if (!command.automaticChecks && automaticCheck && updates.getState().phase === "checking")
          updates.cancel();
        if (!command.automaticChecks) automaticCheck = false;
        return updateSettings();
      }),
    startUpdateCheck: () => startUpdates(false),
    checkUpdatesAutomatically: () => startUpdates(true),
    startUpdateDownload: (input: unknown) =>
      run(() => {
        requireDatabase();
        automaticCheck = false;
        return updates.startDownload(parseInput(updateDownloadRequestSchema, input).offerId);
      }),
    cancelUpdate: () =>
      run(() => {
        requireDatabase();
        return updates.cancel();
      }),
    loadAtfUsage: (ownerId: number, input: unknown) =>
      network.loadUsage(owner(ownerId), parseInput(atfUsageRequestSchema, input)),
    cancelAtfUsage: async (ownerId: number, input: unknown) =>
      network.cancelUsage(owner(ownerId), parseInput(atfUsageCancelSchema, input).requestId),
    getNetworkState: () =>
      run(() => {
        const active = requireDatabase();
        return network.state(active);
      }),
    saveNetworkPermission: (input: unknown) =>
      run(() => {
        const command = parseInput(networkPermissionSchema, input);
        const saved = network.permission(requireDatabase(), command);
        automaticCheck = false;
        updates.reset(command.enabled ? "idle" : "disabled");
        if (!command.enabled) exchange.stopNetworkInput();
        return saved;
      }),
    startCatalogUpdate: (input: unknown) =>
      run(() => {
        const command = parseInput(catalogUpdateRequestSchema, input);
        const active = requireDatabase();
        hydrateCatalogSeed(active, options.catalogSeedPath);
        return network.start(active, command);
      }),
    cancelCatalogUpdate: (input: unknown) =>
      run(() => network.cancel(requireDatabase(), parseInput(catalogCancelRequestSchema, input).jobId))
  };
  return { commands, stopNetworkServices };
}

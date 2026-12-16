import { createSignal, onCleanup } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { ProfileStatus } from "../../../shared/application/profile-contract";
import type { LocationPreview, LocationCommit } from "../../../shared/application/location-contract";
import { isUncertainErrorCode, ApplicationError, createOperation, unwrap } from "../operation";
export function createLocationStore(
  bridge: Pick<ProfileBridge, "pickProfileLocation" | "commitProfileLocation" | "discardProfileLocation">,
  blocked: () => boolean,
  onStatus: (status: ProfileStatus) => void,
  setupTheme?: () => NonNullable<LocationCommit["setupTheme"]>
) {
  const operation = createOperation();
  const [preview, setPreview] = createSignal<LocationPreview | null>(null);
  const [pending, setPending] = createSignal<LocationCommit | null>(null);
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const active = () => operation.busy() || preview() !== null || pending() !== null;
  const execute = async (command: LocationCommit) => {
    setPending(command);
    try {
      const status = await unwrap(bridge.commitProfileLocation(command));
      if (!disposed) {
        setPending(null);
        setPreview(null);
        onStatus(status);
      }
    } catch (error) {
      if (!disposed && error instanceof ApplicationError && !isUncertainErrorCode(error.code)) {
        setPending(null);
        setPreview(null);
      }
      throw error;
    }
  };
  return {
    preview,
    pending,
    active,
    blocked,
    busy: operation.busy,
    error: operation.error,
    pick: async (language: string, kind: "directory" | "database" = "directory") => {
      if (active() || blocked() || disposed) return;
      await operation.runAction(async () => {
        const result = await unwrap(
          bridge.pickProfileLocation({ language, ...(kind === "database" ? { kind } : {}) })
        );
        if (!disposed) setPreview(result);
      });
    },
    cancel: async () => {
      const current = preview();
      if (!current || pending() || operation.busy() || disposed) return;
      await operation.runAction(async () => {
        try {
          await unwrap(bridge.discardProfileLocation({ token: current.token }));
        } finally {
          if (!disposed) setPreview(null);
        }
      });
    },
    confirm: async () => {
      const current = preview();
      if (!current || pending() || operation.busy() || blocked() || disposed) return;
      await operation.runAction(() =>
        execute({
          token: current.token,
          operationId: crypto.randomUUID(),
          confirmed: true,
          ...(setupTheme && !current.existing ? { setupTheme: setupTheme() } : {})
        })
      );
    },
    retry: async () => {
      const command = pending();
      if (command) await operation.runAction(() => execute(command));
      else operation.clearError();
    }
  };
}
export type LocationStore = ReturnType<typeof createLocationStore>;

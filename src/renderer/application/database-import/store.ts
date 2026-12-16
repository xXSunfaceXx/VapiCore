import { type BundledLanguage } from "../../../shared/language";
import type { UiThemePreference } from "../../../shared/ui-theme";
import { createSignal, onCleanup } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { ProfileStatus } from "../../../shared/application/profile-contract";
import type {
  DatabaseImportPreview,
  DatabaseImportCommand
} from "../../../shared/application/database-import-contract";
import { isUncertainErrorCode, ApplicationError, createOperation, unwrap } from "../operation";

export function createDatabaseImportStore(
  bridge: Pick<ProfileBridge, "pickDatabaseImport" | "discardDatabaseImport" | "commitDatabaseImport">,
  blocked: () => boolean,
  onReady: (status: ProfileStatus) => void
) {
  const operation = createOperation();
  const [preview, setPreview] = createSignal<DatabaseImportPreview | null>(null);
  const [pending, setPending] = createSignal<DatabaseImportCommand | null>(null);
  const [password, setPassword] = createSignal("");
  const [factorToken, setFactorToken] = createSignal<string | null>(null);
  const [confirming, setConfirming] = createSignal(false);
  let disposed = false;
  onCleanup(() => {
    disposed = true;
    setPassword("");
    setPending(null);
  });
  const active = () => operation.busy() || Boolean(preview()) || Boolean(pending());
  const execute = async (command: DatabaseImportCommand) => {
    setPending(command);
    setConfirming(false);
    try {
      const result = await unwrap(bridge.commitDatabaseImport(command));
      if (disposed) return;
      setPending(null);
      setPassword("");
      setFactorToken(null);
      setPreview(null);
      onReady(result);
    } catch (error) {
      if (!disposed && error instanceof ApplicationError && !isUncertainErrorCode(error.code)) {
        setPending(null);
        setPassword("");
        if (error.code === "DB_FACTOR_CHANGED" || error.code === "DB_FACTOR_REQUIRED") setFactorToken(null);
      }
      throw error;
    }
  };
  return {
    preview,
    pending,
    password,
    factorToken,
    confirming,
    active,
    blocked,
    busy: operation.busy,
    error: operation.error,
    setPassword: (value: string) => {
      if (!operation.busy() && !pending() && !confirming()) setPassword(value);
    },
    setFactorToken,
    pick: async (language: BundledLanguage) => {
      if (active() || blocked() || disposed) return;
      await operation.runAction(async () => {
        const result = await unwrap(bridge.pickDatabaseImport({ language }));
        if (!disposed) setPreview(result);
      });
    },
    requestConfirmation: () => {
      if (
        disposed ||
        operation.busy() ||
        blocked() ||
        pending() ||
        !preview() ||
        (preview()!.encrypted && !password()) ||
        (preview()?.factor && !factorToken())
      )
        return;
      operation.clearError();
      setConfirming(true);
    },
    dismissConfirmation: () => {
      if (!operation.busy() && !pending()) setConfirming(false);
    },
    confirm: async (language: BundledLanguage, theme: UiThemePreference) => {
      const current = preview();
      if (!current || !confirming() || operation.busy() || blocked() || pending() || disposed) return;
      await operation.runAction(() =>
        execute({
          token: current.token,
          operationId: crypto.randomUUID(),
          confirmed: true,
          language,
          theme,
          ...(current.encrypted ? { password: password() } : {}),
          ...(factorToken() ? { factorToken: factorToken()! } : {})
        })
      );
    },
    cancel: async () => {
      const current = preview();
      if (!current || operation.busy() || pending() || disposed) return;
      await operation.runAction(async () => {
        try {
          await unwrap(bridge.discardDatabaseImport({ token: current.token }));
        } finally {
          if (!disposed) {
            setPreview(null);
            setPassword("");
            setFactorToken(null);
            setConfirming(false);
          }
        }
      });
    },
    retry: async () => {
      const command = pending();
      if (command) await operation.runAction(() => execute(command));
      else operation.clearError();
    }
  };
}

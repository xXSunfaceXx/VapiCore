import { createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type {
  DiagnosticsState,
  DiagnosticsReport,
  DiagnosticsChange,
  DiagnosticsSave
} from "../../../shared/application/diagnostics-contract";
import { isUncertainErrorCode, ApplicationError, createOperation, unwrap } from "../operation";
import { createVisibilityAwarePoller } from "../../utils/visibility-aware-poller";
import { installDiagnosticProbe } from "./runtime";
import type { IssueTracker } from "../../../shared/application/settings-contract";

type Pending =
  | { kind: "mode"; command: DiagnosticsChange }
  | { kind: "clear"; command: { operationId: string } }
  | { kind: "save" | "copy"; command: DiagnosticsSave };
export function createDiagnosticsStore(
  bridge: Pick<
    ProfileBridge,
    | "getDiagnostics"
    | "changeDiagnostics"
    | "getDiagnosticLog"
    | "clearDiagnosticLog"
    | "createDiagnosticReport"
    | "saveDiagnosticReport"
    | "copyDiagnosticReport"
    | "copyDiagnosticLogPath"
    | "reportRendererDiagnostic"
    | "openApplicationLink"
  >,
  options: { active: () => boolean; blocked: () => boolean }
) {
  const operation = createOperation();
  const metadata = createOperation();
  const [data, setData] = createSignal<DiagnosticsState | null>(null);
  const [log, setLog] = createSignal("");
  const [report, setReport] = createSignal<DiagnosticsReport | null>(null);
  const [pending, setPending] = createSignal<Pending | null>(null);
  const [confirmation, setConfirmation] = createSignal(false);
  const live = createMemo(() => data()?.recording === true && data()?.fileStatus !== "failed");
  const [message, setMessage] = createSignal<
    "loaded" | "modeSaved" | "cleared" | "copied" | "pathCopied" | "generated" | "saved" | "cancelled" | null
  >(null);
  let disposed = false;
  let epoch = 0;
  let reading = false;
  const busy = () => operation.busy() || metadata.busy();
  const active = () => operation.busy() || pending() !== null || confirmation();
  const readState = async () => {
    const value = await unwrap(bridge.getDiagnostics());
    if (!disposed) setData(value);
  };
  const readLog = async () => {
    const captured = epoch;
    const value = await unwrap(bridge.getDiagnosticLog());
    if (!disposed && epoch === captured) {
      setData(value.state);
      setLog(value.content);
    }
  };
  const execute = async (action: Pending, onCopied?: () => void) => {
    epoch += 1;
    setPending(action);
    try {
      if (action.kind === "mode") {
        const value = await unwrap(bridge.changeDiagnostics(action.command));
        if (!disposed) {
          setData(value);
          setMessage("modeSaved");
        }
      } else if (action.kind === "clear") {
        const value = await unwrap(bridge.clearDiagnosticLog(action.command));
        if (!disposed) {
          setData(value);
          setLog("");
          setMessage("cleared");
        }
      } else {
        const saved = await unwrap(
          action.kind === "copy"
            ? bridge.copyDiagnosticReport(action.command)
            : bridge.saveDiagnosticReport(action.command)
        );
        if (!disposed) {
          setMessage(saved ? (action.kind === "copy" ? "copied" : "saved") : "cancelled");
          if (saved && action.kind === "copy") onCopied?.();
        }
      }
      if (!disposed) {
        setPending(null);
        setConfirmation(false);
      }
    } catch (error) {
      if (!disposed && error instanceof ApplicationError && !isUncertainErrorCode(error.code)) {
        setPending(null);
        setConfirmation(false);
        if (error.code === "DIAGNOSTICS_EXPIRED") setReport(null);
      }
      throw error;
    }
  };
  createEffect(() => {
    if (!options.active() || !live() || busy() || active() || operation.error() || metadata.error()) return;
    const poll = createVisibilityAwarePoller({
      intervalMs: 2000,
      run: async () => {
        if (disposed || reading || busy() || active() || operation.error() || metadata.error()) return;
        reading = true;
        const captured = epoch;
        try {
          await readLog();
        } catch (error) {
          if (!disposed && captured === epoch) {
            void operation.runAction(async () => {
              throw error;
            });
          }
        } finally {
          reading = false;
        }
      }
    });
    onCleanup(poll.stop);
  });
  const recording = createMemo(() => data()?.recording === true && data()?.fileStatus !== "failed");
  createEffect(() => {
    if (recording())
      onCleanup(untrack(() => installDiagnosticProbe((event) => bridge.reportRendererDiagnostic(event))));
  });
  onCleanup(() => {
    disposed = true;
    epoch += 1;
  });
  const load = () => (busy() || active() ? Promise.resolve() : metadata.runAction(readState));
  const runAction = (work: () => Promise<void>) => {
    if (busy() || active() || options.blocked()) return Promise.resolve();
    metadata.clearError();
    setMessage(null);
    return operation.runAction(work);
  };
  return {
    data,
    log,
    report,
    pending,
    confirmation,
    live,
    message,
    active,
    busy,
    error: () => operation.error() ?? metadata.error(),
    blocked: options.blocked,
    load,
    read: () =>
      runAction(async () => {
        await readLog();
        if (!disposed) setMessage("loaded");
      }),
    change: (enabled: boolean) =>
      runAction(async () => {
        const current = data();
        if (!current || current.envEnabled) return;
        await execute({
          kind: "mode",
          command: { enabled, expectedRevision: current.revision, operationId: crypto.randomUUID() }
        });
      }),
    askClear: () => {
      if (!busy() && !active() && !options.blocked()) {
        setMessage(null);
        setConfirmation(true);
      }
    },
    cancel: () => {
      if (!busy() && !pending()) setConfirmation(false);
    },
    clear: () =>
      busy()
        ? Promise.resolve()
        : operation.runAction(async () => {
            if (confirmation() && !options.blocked())
              await execute({ kind: "clear", command: { operationId: crypto.randomUUID() } });
          }),
    generate: () =>
      runAction(async () => {
        const value = await unwrap(bridge.createDiagnosticReport());
        if (!disposed) {
          setReport(value);
          setMessage("generated");
        }
      }),
    finish: (kind: "save" | "copy", onCopied?: () => void) =>
      runAction(async () => {
        const current = report();
        if (current)
          await execute(
            { kind, command: { token: current.token, operationId: crypto.randomUUID() } },
            onCopied
          );
      }),
    copyPath: (onCopied?: () => void) =>
      runAction(async () => {
        await unwrap(bridge.copyDiagnosticLogPath());
        if (!disposed) {
          setMessage("pathCopied");
          onCopied?.();
        }
      }),
    openIssue: (link: IssueTracker) =>
      runAction(async () => {
        await unwrap(bridge.openApplicationLink({ link }));
      }),
    retry: () => {
      if (busy()) return Promise.resolve();
      if (pending()) return operation.runAction(() => execute(pending()!));
      operation.clearError();
      return load();
    }
  };
}
export type DiagnosticsStore = ReturnType<typeof createDiagnosticsStore>;

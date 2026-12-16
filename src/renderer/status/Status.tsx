import {
  For,
  Show,
  children,
  createContext,
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  on,
  onCleanup,
  onMount,
  untrack,
  useContext,
  type JSX
} from "solid-js";
import type { LabelKey } from "../labels";
import { Icon } from "../components/Icon";
import { createStatusState, type StatusEntry, type StatusLevel } from "./state";
import { footerMetrics, observeFooterMetrics } from "./metrics";
import type { NotificationPolicy } from "../../shared/application/notification-policy";

const StatusContext = createContext<ReturnType<typeof createStatusState>>();
export function StatusProvider(props: { children: JSX.Element }) {
  return <StatusContext.Provider value={createStatusState()}>{props.children}</StatusContext.Provider>;
}
function useStatus() {
  const status = useContext(StatusContext);
  if (!status) throw new Error("StatusProvider is missing.");
  return status;
}

export function StatusMessage(props: Omit<StatusEntry, "message"> & { children: JSX.Element }) {
  const status = useStatus();
  const id = createUniqueId();
  const content = children(() => props.children);
  const opener = untrack(() =>
    props.decision && document.activeElement instanceof HTMLElement ? document.activeElement : null
  );
  createEffect(() =>
    status.publish(id, {
      message: content
        .toArray()
        .map((part) =>
          typeof part === "string" || typeof part === "number"
            ? String(part)
            : part instanceof Node
              ? (part.textContent ?? "")
              : ""
        )
        .join(""),
      level: props.level,
      actions: props.actions,
      decision: props.decision,
      active: props.active,
      transient: props.transient,
      progress: props.progress,
      source: props.source
    })
  );
  onCleanup(() => {
    status.remove(id);
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  });
  return null;
}

const levelLabels: Record<StatusLevel, LabelKey> = {
  error: "statusError",
  warning: "statusWarning",
  success: "statusSuccess",
  info: "statusInfo"
};
function StatusProgressMeter(props: { value: StatusEntry["progress"]; label: string }) {
  const progress = createMemo(() => {
    const value = props.value;
    if (!value || !Number.isFinite(value.total) || value.total <= 0) return null;
    const completed = Number.isFinite(value.completed)
      ? Math.max(0, Math.min(value.total, value.completed))
      : 0;
    return { ...value, completed, percent: (completed / value.total) * 100 };
  });
  return (
    <div
      class="status-progress"
      role="progressbar"
      aria-label={props.label}
      aria-valuemin={0}
      aria-valuemax={progress()?.total}
      aria-valuenow={progress()?.completed}
      data-indeterminate={!progress()}
    >
      <span class="status-progress-track" aria-hidden="true">
        <span style={{ width: progress() ? `${progress()!.percent}%` : "35%" }} />
      </span>
      <Show when={progress()}>
        {(value) => <span aria-hidden="true">{Math.floor(value().percent)}%</span>}
      </Show>
    </div>
  );
}

export function StatusBar(props: {
  text: (key: LabelKey) => string;
  networkEnabled?: boolean;
  policy?: NotificationPolicy;
  idle?: string;
  actionsDisabled?: boolean;
  trailingActions?: JSX.Element;
  children?: JSX.Element;
}) {
  const status = useStatus();
  const trailingActions = children(() => props.trailingActions);
  const progressEntry = createMemo(() =>
    status.current()?.progress !== undefined
      ? status.current()
      : status.messages().find((entry) => entry.progress !== undefined)
  );
  let footer!: HTMLElement;
  const [metrics, setMetrics] = createSignal(footerMetrics(window.innerWidth, 1));
  const [systemOnline, setSystemOnline] = createSignal(navigator.onLine);
  const online = () => props.networkEnabled === true && systemOnline();
  const networkHint = () =>
    props.networkEnabled === undefined
      ? "statusNetworkLoading"
      : !props.networkEnabled
        ? "statusNetworkDisabled"
        : systemOnline()
          ? "statusNetworkEnabled"
          : "statusSystemOffline";
  createEffect(() => status.configure(props.policy));
  onMount(() => {
    const cleanup = observeFooterMetrics(footer.closest<HTMLElement>(".app-shell") ?? footer, setMetrics);
    const connection = () => setSystemOnline(navigator.onLine);
    window.addEventListener("online", connection);
    window.addEventListener("offline", connection);
    onCleanup(() => {
      cleanup();
      window.removeEventListener("online", connection);
      window.removeEventListener("offline", connection);
      status.configure();
    });
  });
  createEffect(
    on(
      () => status.current()?.id,
      (id) => {
        if (!id || !status.current()?.decision) return;
        queueMicrotask(() => {
          if (status.current()?.id === id)
            footer
              .querySelector<HTMLButtonElement>(".status-actions button:not(:disabled)")
              ?.focus({ preventScroll: true });
        });
      }
    )
  );
  return (
    <footer
      ref={footer}
      class="status-bar"
      classList={{ "status-bar--with-trailing": Boolean(trailingActions()) }}
      data-level={status.current()?.level ?? "idle"}
      data-online={online()}
      data-status-source={status.current()?.source}
      data-compact={metrics().compact}
      data-zoom-factor={metrics().zoom}
      aria-label={props.text("statusBar")}
    >
      <div class="status-connection" data-online={online()} title={props.text(networkHint())}>
        <span class="status-connection-dot" aria-hidden="true" />
        <span>{props.text(online() ? "statusOnline" : "statusOffline")}</span>
      </div>
      <div
        class="status-message"
        role={status.current()?.level === "error" ? "alert" : "status"}
        aria-live={status.current()?.level === "error" || status.current()?.decision ? "assertive" : "polite"}
        aria-atomic="true"
      >
        <Show when={status.current()} fallback={<span>{props.idle ?? props.text("statusZoomHint")}</span>}>
          {(entry) => (
            <>
              <strong class="status-level">
                {props.text(levelLabels[entry().level])}
                {entry().level === "success" ? "" : ":"}
              </strong>
              <span class="status-text" tabIndex={0} title={entry().message}>
                {entry().message}
              </span>
            </>
          )}
        </Show>
      </div>
      <div class="status-controls">
        <Show when={progressEntry()}>
          {(entry) => <StatusProgressMeter value={entry().progress} label={entry().message} />}
        </Show>
        <Show when={status.messages().length > 1}>
          <div class="status-paging" aria-label={props.text("statusMessages")}>
            <button
              type="button"
              class="icon-button"
              title={props.text("statusPrevious")}
              aria-label={props.text("statusPrevious")}
              disabled={status.current()?.decision}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => status.move(-1)}
            >
              <Icon name="collapse" />
            </button>
            <span>
              {status.index() + 1}/{status.messages().length}
            </span>
            <button
              type="button"
              class="icon-button"
              title={props.text("statusNext")}
              aria-label={props.text("statusNext")}
              disabled={status.current()?.decision}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => status.move(1)}
            >
              <Icon name="expand" />
            </button>
          </div>
        </Show>
        <div class="status-actions">
          <For each={status.current()?.actions}>
            {(action) => (
              <button
                type="button"
                data-status-action={action.id}
                classList={{ danger: action.danger }}
                title={action.label}
                disabled={props.actionsDisabled || action.disabled}
                onClick={() => action.run()}
              >
                {action.label}
              </button>
            )}
          </For>
        </div>
        {props.children}
      </div>
      <Show when={trailingActions()}>
        <div class="status-trailing-actions">{trailingActions()}</div>
      </Show>
    </footer>
  );
}

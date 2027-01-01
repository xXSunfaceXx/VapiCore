import { ActionFeedbackProvider } from "../components/PointerFeedback";
import type { DesktopLockBridge } from "../../shared/application/desktop-lock-contract";
import { normalizeBundledLanguage } from "../../shared/language";
import type {
  WorkspaceWindowBridge,
  WorkspacePage
} from "../../shared/application/workspace-window-contract";
import { DEFAULT_UI_THEME, type UiThemePreference } from "../../shared/ui-theme";
import { LocationRestart } from "./location/LocationRestart";
import { RestoreWorkspace } from "./backups/RestoreWorkspace";
import { backupText } from "./backups/text";
import {
  Match,
  Show,
  Switch,
  batch,
  createEffect,
  createSignal,
  onCleanup,
  onMount,
  untrack
} from "solid-js";
import type { ProfileBridge } from "../../shared/application/profile-bridge";
import type { ProfileStatus } from "../../shared/application/profile-contract";
import { type BundledLanguage, type Language } from "../labels";
import { StatusMessage, StatusProvider } from "../status/Status";
import { createOperation, unwrap } from "./operation";
import { workflowText, errorText } from "./text";
import { AccessShell } from "./AccessShell";
import { Setup } from "./Setup";
import { Unlock } from "./Unlock";
import { UpdateRequired } from "./updates/UpdateRequired";
import { deferredComponent } from "../components/DeferredView";
import { ViewLoadShell, ViewLoadStatus } from "./ViewLoadStatus";
import type {
  DesktopUpdateBridge,
  MaintenanceHandler
} from "../../shared/application/update-maintenance-contract";

const SecurityPanel = deferredComponent(() =>
  import("./SecurityPanel").then((module) => module.SecurityPanel)
);
const Workspace = deferredComponent(() => import("./Workspace").then((module) => module.Workspace));

declare global {
  interface Window {
    vapiCore?: ProfileBridge;
    vapiDesktop?: {
      labelPrintUsesPdf?: boolean;
      startupTheme?: UiThemePreference;
      onPrepareHide: (handler: () => boolean) => () => void;
    } & Partial<DesktopLockBridge> &
      Partial<DesktopUpdateBridge> &
      Partial<WorkspaceWindowBridge>;
  }
}

export function Application(props: { bridge?: ProfileBridge }) {
  return (
    <StatusProvider>
      <ApplicationContent bridge={props.bridge} />
    </StatusProvider>
  );
}

function ApplicationContent(props: { bridge?: ProfileBridge }) {
  const operation = createOperation();
  const [detachedPage, setDetachedPage] = createSignal<WorkspacePage | null>(null);
  const [remoteTransition, setRemoteTransition] = createSignal(false);
  let profileRefresh = 0;
  const [status, setStatus] = createSignal<ProfileStatus | null>(null);
  const [language, setLanguage] = createSignal<BundledLanguage>(normalizeBundledLanguage(navigator.language));
  const [theme, setTheme] = createSignal<UiThemePreference>(
    window.vapiDesktop?.startupTheme ?? DEFAULT_UI_THEME
  );
  const [critical, setCritical] = createSignal(false);
  const [dirty, setDirty] = createSignal(false);
  const [restoredNotice, setRestoredNotice] = createSignal<boolean | null>(null);
  const [closeBlocked, setCloseBlocked] = createSignal(false);
  const [workspaceLanguage, setWorkspaceLanguage] = createSignal<Language | null>(null);
  const [maintenanceHeld, setMaintenanceHeld] = createSignal(false);
  const [maintenanceClosing, setMaintenanceClosing] = createSignal(false);
  let maintenanceHandler: MaintenanceHandler | null = null;
  const text = workflowText;
  const translate = () => text(language());
  let disposed = false;
  const refresh = () =>
    operation.runAction(async () => {
      if (!props.bridge) return;
      const [context, next] = await Promise.all([
        window.vapiDesktop?.getWindowContext?.(),
        unwrap(props.bridge.getStatus())
      ]);
      if (!disposed)
        batch(() => {
          setDetachedPage(context?.page ?? null);
          setStatus(next);
        });
    });
  createEffect(() => {
    document.documentElement.lang = language();
  });
  createEffect(() => {
    if (!critical() && !dirty()) setCloseBlocked(false);
  });
  const preventClose = (event: BeforeUnloadEvent) => {
    if (maintenanceClosing() || (!maintenanceHeld() && !critical() && !dirty())) return;
    event.preventDefault();
    event.returnValue = "";
    setCloseBlocked(true);
  };
  onMount(() => {
    window.addEventListener("beforeunload", preventClose);
    const detach = window.vapiDesktop?.onPrepareHide(() =>
      untrack(() => {
        if (maintenanceHeld() || critical() || operation.busy()) {
          setCloseBlocked(true);
          return false;
        }
        setCloseBlocked(false);
        return true;
      })
    );
    onCleanup(() => detach?.());
    const detachMaintenance = window.vapiDesktop?.onMaintenance?.(
      async (request) => (await maintenanceHandler?.(request)) === true
    );
    onCleanup(() => detachMaintenance?.());
    const detachWorkspace = window.vapiDesktop?.onWorkspaceChanged?.((change) => {
      const bridge = untrack(() => props.bridge);
      if (change.kind !== "profile" || !bridge) return;
      const current = ++profileRefresh;
      void unwrap(bridge.getStatus())
        .then((next) => {
          if (current !== profileRefresh) return;
          setRemoteTransition(next.phase === "restore-pending" || next.phase === "location-switch-pending");
          setStatus(next);
        })
        .catch(() => void refresh());
    });
    onCleanup(() => {
      profileRefresh++;
      detachWorkspace?.();
    });
    void refresh();
  });
  onCleanup(() => {
    disposed = true;
    window.removeEventListener("beforeunload", preventClose);
  });
  const ready = () => {
    const current = status();
    return current?.phase === "ready" ? current : null;
  };
  return (
    <div class="application-root">
      <Show when={restoredNotice() !== null}>
        <StatusMessage source="backup-restored" level={restoredNotice() ? "warning" : "success"}>
          {backupText(language())(restoredNotice() ? "cleanup" : "restored")}
        </StatusMessage>
      </Show>
      <Show when={closeBlocked()}>
        <StatusMessage level="warning" source="app-close">
          {text(workspaceLanguage() ?? language())("closeBlocked")}
        </StatusMessage>
      </Show>
      <Show
        when={ready() && !ready()!.totpSetupPending}
        fallback={
          <AccessShell
            bridge={props.bridge}
            language={language()}
            theme={theme()}
            text={translate()}
            onLanguage={setLanguage}
            onTheme={setTheme}
            ready={status() !== null}
          >
            {(scale) => (
              <Switch>
                <Match when={!props.bridge}>
                  <StatusMessage level="error" active source="application-disconnected">
                    {translate()("disconnected")}
                  </StatusMessage>
                </Match>
                <Match when={operation.error()}>
                  <StatusMessage
                    level="error"
                    active
                    source="application-profile-error"
                    actions={[
                      {
                        id: "retry",
                        label: translate()("ui.common.retry"),
                        run: () => void refresh(),
                        disabled: operation.busy()
                      }
                    ]}
                  >
                    {errorText(operation.error()!, translate())}
                  </StatusMessage>
                </Match>
                <Match when={remoteTransition()}>
                  <StatusMessage level="info" active>
                    {translate()("ui.common.loading")}
                  </StatusMessage>
                </Match>
                <Match when={status()?.phase === "location-switch-pending"}>
                  <LocationRestart
                    bridge={props.bridge!}
                    operationId={
                      (status() as Extract<ProfileStatus, { phase: "location-switch-pending" }>).operationId
                    }
                    language={language()}
                  />
                </Match>
                <Match when={status()?.phase === "restore-pending"}>
                  <RestoreWorkspace
                    bridge={props.bridge!}
                    state={status() as Extract<ProfileStatus, { phase: "restore-pending" }>}
                    text={backupText(language())}
                    onStatus={setStatus}
                    onCritical={setCritical}
                    onRestored={setRestoredNotice}
                  />
                </Match>
                <Match when={status()?.phase === "update-required"}>
                  <UpdateRequired
                    bridge={props.bridge!}
                    language={language()}
                    status={status() as Extract<ProfileStatus, { phase: "update-required" }>}
                  />
                </Match>
                <Match when={status()?.phase === "setup-required"}>
                  <Setup
                    bridge={props.bridge!}
                    recovery={(status() as Extract<ProfileStatus, { phase: "setup-required" }>).recovery}
                    text={translate()}
                    language={language()}
                    theme={theme()}
                    uiScale={scale()}
                    onReady={setStatus}
                    onBusy={setCritical}
                  />
                </Match>
                <Match when={status()?.phase === "locked"}>
                  <Unlock
                    bridge={props.bridge!}
                    text={translate()}
                    onReady={setStatus}
                    language={language()}
                    status={status() as Extract<ProfileStatus, { phase: "locked" }>}
                  />
                </Match>
                <Match when={ready()}>
                  <div class="access-content">
                    <SecurityPanel
                      loadFallback={(state) => (
                        <ViewLoadStatus
                          state={{
                            failed: state.failed,
                            retry: () => {
                              const retry = window.vapiDesktop?.retryTotpSetupView;
                              if (retry) void retry().catch(() => {});
                              else state.retry();
                            }
                          }}
                          text={translate()}
                          source="security-setup-load"
                          blocking
                        />
                      )}
                      bridge={props.bridge!}
                      status={ready()!}
                      language={language()}
                      text={translate()}
                      onStatus={setStatus}
                      onCritical={setCritical}
                      onDirty={setDirty}
                      setup
                    />
                  </div>
                </Match>
                <Match when={true}>
                  <div class="access-content" data-startup-loading aria-busy="true">
                    <img class="setup-logo" src={`${import.meta.env.BASE_URL}vapicore.svg`} alt="VapiCore" />
                  </div>
                </Match>
              </Switch>
            )}
          </AccessShell>
        }
      >
        <ActionFeedbackProvider>
          <Workspace
            loadFallback={(state) => <ViewLoadShell state={state} language={language()} theme={theme()} />}
            bridge={props.bridge!}
            detachedPage={detachedPage() ?? undefined}
            status={ready()!}
            onStatus={setStatus}
            onCritical={setCritical}
            onDirty={setDirty}
            onLanguage={setWorkspaceLanguage}
            initialTheme={theme()}
            onTheme={setTheme}
            onMaintenance={(handler) => {
              maintenanceHandler = handler;
            }}
            onMaintenanceState={(held, closing) => {
              setMaintenanceHeld(held);
              setMaintenanceClosing(closing);
            }}
          />
        </ActionFeedbackProvider>
      </Show>
    </div>
  );
}

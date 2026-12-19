import { Show, createEffect, createSignal, createUniqueId, on, onCleanup } from "solid-js";
import { Icon } from "../../components/Icon";
import { formatDate } from "../../format-date";
import { StatusMessage } from "../../status/Status";
import { updateCancellable, type UpdateStore } from "./store";
import { updateErrorText, type UpdateText } from "./text";
import "./updates.css";

export function UpdateStatus(props: { store: UpdateStore; text: UpdateText; language: string }) {
  const phase = () => props.store.data()?.phase;
  const failureText = () => {
    const state = props.store.data();
    if (state?.error !== "rateLimited" || !state.retryAt) return props.text(state?.error ?? "internal");
    const minute = Math.ceil(Date.parse(state.retryAt) / 60_000) * 60_000;
    return props.text("rateLimited", {
      source: state.source === "gitlab" ? "GitLab" : "GitHub",
      date: formatDate(new Date(minute).toISOString(), props.language, true)
    });
  };
  const progressText = () => {
    const current = phase();
    return current === "checking" || current === "verifying" || current === "savingArchive"
      ? current
      : "downloading";
  };
  return (
    <>
      <Show when={props.store.error()}>
        {(error) => (
          <StatusMessage
            source="update-error"
            level="error"
            actions={[
              {
                id: "reload",
                label: props.text("reload"),
                disabled: props.store.busy(),
                run: () => void props.store.load()
              }
            ]}
          >
            {props.text(updateErrorText(error()))}
          </StatusMessage>
        )}
      </Show>
      <Show when={!props.store.error()}>
        <Show when={updateCancellable(props.store.data())}>
          <StatusMessage
            source="update-progress"
            active
            level="info"
            actions={[
              {
                id: "cancel",
                label: props.text("cancel"),
                disabled: props.store.busy(),
                run: () => void props.store.cancel()
              }
            ]}
          >
            {props.text(progressText())}
          </StatusMessage>
        </Show>
        <Show when={phase() === "openingBrowser"}>
          <StatusMessage source="update-browser-opening" active level="info">
            {props.text("openingBrowser")}
          </StatusMessage>
        </Show>
        <Show when={phase() === "browserOpened"}>
          <StatusMessage source="update-browser-opened" level="info" transient>
            {props.text("browserOpened")}
          </StatusMessage>
        </Show>
        <Show when={phase() === "failed"}>
          <StatusMessage source="update-failed" level="error">
            {failureText()}
          </StatusMessage>
        </Show>
        <Show when={phase() === "current"}>
          <StatusMessage source="update-current" level="success" transient>
            {props.text("current")}
          </StatusMessage>
        </Show>
        <Show when={phase() === "cancelled"}>
          <StatusMessage source="update-cancelled" level="info" transient>
            {props.text("cancelled")}
          </StatusMessage>
        </Show>
        <Show when={phase() === "archiveSaved"}>
          <StatusMessage source="update-archive-saved" level="success" transient>
            {props.text("archiveSaved")}
          </StatusMessage>
        </Show>
        <Show when={phase() === "downloaded"}>
          <StatusMessage source="update-downloaded" level="success">
            {props.text("downloaded")}
          </StatusMessage>
        </Show>
        <Show when={props.store.saved()}>
          <StatusMessage source="update-saved" level="success" transient>
            {props.text("saved")}
          </StatusMessage>
        </Show>
      </Show>
    </>
  );
}

export function UpdateIndicator(props: { store: UpdateStore; text: UpdateText; disabled?: boolean }) {
  const [open, setOpen] = createSignal(false);
  const action = () => {
    switch (props.store.data()?.manualDownload) {
      case "tar":
        return { hint: "tarHint", button: "tarDownload" } as const;
      case "flatpak":
        return { hint: "flatpakHint", button: "flatpakDownload" } as const;
      default:
        return { hint: "downloadHint", button: "update" } as const;
    }
  };
  const id = createUniqueId();
  let root!: HTMLDivElement;
  let trigger: HTMLButtonElement | undefined;
  let menu: HTMLDivElement | undefined;
  const close = (focus = false) => {
    setOpen(false);
    if (focus && trigger?.isConnected) trigger.focus({ preventScroll: true });
  };
  const outside = (event: Event) => {
    if (event.target instanceof Node && !root.contains(event.target)) close();
  };
  const keyboard = (event: KeyboardEvent) => {
    if (open() && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
  };
  const blur = () => close();
  document.addEventListener("pointerdown", outside);
  document.addEventListener("focusin", outside);
  document.addEventListener("keydown", keyboard);
  window.addEventListener("blur", blur);
  window.addEventListener("resize", blur);
  onCleanup(() => {
    document.removeEventListener("pointerdown", outside);
    document.removeEventListener("focusin", outside);
    document.removeEventListener("keydown", keyboard);
    window.removeEventListener("blur", blur);
    window.removeEventListener("resize", blur);
  });
  createEffect(
    on(
      () => [props.store.data()?.offerId, props.store.enabled(), props.disabled, props.store.error()],
      () => close()
    )
  );
  const percent = () =>
    Math.min(
      100,
      Math.floor((100 * (props.store.data()?.receivedBytes ?? 0)) / (props.store.data()?.totalBytes || 1))
    );
  return (
    <div ref={root} class="update-footer">
      <Show when={props.store.enabled() && !props.store.error() && props.store.data()?.phase === "available"}>
        <button
          ref={trigger}
          type="button"
          class="update-bell icon-button"
          aria-label={props.text("bell")}
          title={props.text("available", { version: props.store.data()?.version ?? "" })}
          aria-haspopup="dialog"
          aria-expanded={open()}
          aria-controls={open() ? id : undefined}
          disabled={props.disabled || props.store.busy()}
          onClick={() => {
            setOpen(!open());
            if (open())
              queueMicrotask(() =>
                menu?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true })
              );
          }}
        >
          <Icon name="updateBell" />
        </button>
        <Show when={open()}>
          <div
            ref={menu}
            id={id}
            class="update-popover"
            role="dialog"
            aria-modal="false"
            aria-label={props.text("bell")}
          >
            <strong>{props.text("available", { version: props.store.data()?.version ?? "" })}</strong>
            <p>{props.text(action().hint)}</p>
            <button
              type="button"
              disabled={props.disabled || props.store.busy()}
              onClick={() => {
                const offer = props.store.data()?.offerId;
                if (offer) {
                  close(true);
                  void props.store.download(offer);
                }
              }}
            >
              {props.text(action().button)}
            </button>
            <button type="button" onClick={() => close(true)}>
              {props.text("close")}
            </button>
          </div>
        </Show>
      </Show>
      <Show
        when={!props.store.error() && ["downloading", "verifying"].includes(props.store.data()?.phase ?? "")}
      >
        <div
          class="update-meter"
          role="progressbar"
          aria-label={props.text(props.store.data()?.phase === "verifying" ? "verifying" : "downloading")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent()}
          title={props.text(props.store.data()?.phase === "verifying" ? "verifying" : "downloading")}
        >
          <span class="update-meter-track" aria-hidden="true">
            <span style={{ width: `${percent()}%` }} />
          </span>
          <span aria-hidden="true">{percent()}%</span>
        </div>
      </Show>
    </div>
  );
}

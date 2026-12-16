import { createEffect, createMemo, createSignal, onCleanup, onMount, untrack } from "solid-js";
import {
  clampZoom,
  recommendedZoom,
  type ScalePreferences,
  type ZoomCommand,
  type ZoomRequest
} from "../../../shared/application/scale-contract";
import type { ProfileBridge, ProfileErrorCode } from "../../../shared/application/profile-bridge";
import type { createPreferences } from "../preferences";
import { ApplicationError, unwrap } from "../operation";

export function createScaleStore(
  bridge: Pick<ProfileBridge, "setUiZoom">,
  preferences: Pick<ReturnType<typeof createPreferences>, "value" | "loaded" | "error" | "update">,
  viewport: Window = window,
  options: { resetOnDispose?: boolean } = {}
) {
  const configuration = createMemo(
    () => preferences.value().uiScale ?? { auto: true, factor: 1 },
    undefined,
    { equals: (first, second) => first.auto === second.auto && first.factor === second.factor }
  );
  const [actual, setActual] = createSignal(1);
  const [error, setError] = createSignal<ProfileErrorCode | null>(null);
  const [notice, setNotice] = createSignal<number | null>(null);
  let initial = true;
  let disposed = false;
  let revision = 0;
  let frame = 0;
  let active = false;
  let wheelAt = -Infinity;
  let queued: { request: ZoomRequest; revision: number } | undefined;
  let failed: ZoomRequest | undefined;
  const zoom = () => viewport.vapiViewport?.getZoomFactor() ?? untrack(actual);
  const recommended = () => recommendedZoom(viewport.innerWidth * zoom(), viewport.innerHeight * zoom());
  const pump = async () => {
    frame = 0;
    if (active || disposed || !queued) return;
    const next = queued;
    queued = undefined;
    active = true;
    try {
      const applied = await unwrap(bridge.setUiZoom(next.request));
      if (!disposed && next.revision === revision) {
        setActual(applied);
        setError(null);
        failed = undefined;
      }
    } catch (caught) {
      if (!disposed && next.revision === revision) {
        failed = next.request;
        setError(caught instanceof ApplicationError ? caught.code : "PROFILE_OPERATION_FAILED");
      }
    } finally {
      active = false;
      if (!disposed && queued && !frame) frame = viewport.requestAnimationFrame(() => void pump());
    }
  };
  const request = (value: ZoomRequest) => {
    if (disposed) return;
    queued = { request: value, revision: ++revision };
    failed = undefined;
    setError(null);
    if (!frame) frame = viewport.requestAnimationFrame(() => void pump());
  };
  const disabled = () => !preferences.loaded() || Boolean(preferences.error());
  const update = (value: ScalePreferences) => {
    if (disabled() || disposed) return;
    if (configuration().auto === value.auto && configuration().factor === value.factor) {
      if (Math.abs(zoom() - value.factor) > 0.001) request({ factor: value.factor, resizeWindow: false });
      return;
    }
    preferences.update({ ...preferences.value(), uiScale: value });
  };
  const command = (value: ZoomCommand) => {
    if (disabled() || disposed) return;
    const current = configuration().auto ? zoom() : configuration().factor;
    const factor = value === "reset" ? 1 : clampZoom(current + (value === "increase" ? 0.1 : -0.1));
    update({ auto: false, factor });
    setNotice(factor);
  };
  createEffect(() => {
    if (!preferences.loaded()) return;
    const config = configuration();
    untrack(() => {
      request({
        factor: config.auto ? recommended() : config.factor,
        resizeWindow: !initial && !config.auto
      });
      initial = false;
    });
  });
  const resized = () => {
    setActual(zoom());
    if (!preferences.loaded() || !configuration().auto || error()) return;
    const factor = recommended();
    if (Math.abs(factor - zoom()) > 0.001) request({ factor, resizeWindow: false });
  };
  const wheel = (event: WheelEvent) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    if (!Number.isFinite(event.deltaY) || event.deltaY === 0) return;
    const now = viewport.performance.now();
    if (now - wheelAt < 75) return;
    wheelAt = now;
    command(event.deltaY < 0 ? "increase" : "decrease");
  };
  onMount(() => {
    viewport.addEventListener("resize", resized);
    viewport.addEventListener("wheel", wheel, { passive: false });
    const unsubscribe = viewport.vapiViewport?.onCommand?.(command);
    onCleanup(() => {
      disposed = true;
      revision += 1;
      queued = undefined;
      if (frame) viewport.cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", resized);
      viewport.removeEventListener("wheel", wheel);
      unsubscribe?.();
      if (options.resetOnDispose !== false && Math.abs(zoom() - 1) > 0.001)
        void bridge.setUiZoom({ factor: 1, resizeWindow: false }).catch(() => undefined);
    });
  });
  return {
    configuration,
    actual,
    error,
    notice,
    disabled,
    auto: (enabled: boolean) => update({ auto: enabled, factor: clampZoom(zoom()) }),
    manual: (factor: number) => update({ auto: false, factor: clampZoom(factor) }),
    reset: () => command("reset"),
    retry: () => {
      if (failed) request(failed);
    }
  };
}
export type ScaleStore = ReturnType<typeof createScaleStore>;

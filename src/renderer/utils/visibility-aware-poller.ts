type VisibilityAwarePollerOptions = {
  intervalMs: number;
  run: () => void | Promise<void>;
  runImmediately?: boolean;
  isHidden?: () => boolean;
  subscribeVisibility?: (listener: () => void) => () => void;
  onError?: (error: unknown) => void;
};

export type VisibilityAwarePoller = {
  requestRefresh: () => void;
  stop: () => void;
};

const defaultIsHidden = () => typeof document !== "undefined" && document.hidden;

const defaultSubscribeVisibility = (listener: () => void) => {
  if (typeof document === "undefined") return () => undefined;
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
};

export const createVisibilityAwarePoller = (options: VisibilityAwarePollerOptions): VisibilityAwarePoller => {
  const isHidden = options.isHidden ?? defaultIsHidden;
  const subscribeVisibility = options.subscribeVisibility ?? defaultSubscribeVisibility;
  const intervalMs = Math.max(1, Math.trunc(Number(options.intervalMs) || 1));
  let stopped = false;
  let inFlight = false;
  let rerunRequested = false;
  let refreshWhenVisible = false;
  let wasHidden = isHidden();

  const requestRefresh = () => {
    if (stopped) return;
    if (isHidden()) {
      refreshWhenVisible = true;
      return;
    }
    if (inFlight) {
      rerunRequested = true;
      return;
    }
    inFlight = true;
    void Promise.resolve()
      .then(() => options.run())
      .catch((error) => options.onError?.(error))
      .finally(() => {
        inFlight = false;
        if (stopped || !rerunRequested) return;
        rerunRequested = false;
        requestRefresh();
      });
  };

  const handleVisibility = () => {
    const hidden = isHidden();
    if (hidden) {
      wasHidden = true;
      return;
    }
    if (!wasHidden && !refreshWhenVisible) return;
    wasHidden = false;
    refreshWhenVisible = false;
    requestRefresh();
  };

  const unsubscribeVisibility = subscribeVisibility(handleVisibility);
  const timer = window.setInterval(() => {
    if (isHidden()) return;
    requestRefresh();
  }, intervalMs);

  if (options.runImmediately !== false) {
    requestRefresh();
  }

  return {
    requestRefresh,
    stop: () => {
      if (stopped) return;
      stopped = true;
      rerunRequested = false;
      refreshWhenVisible = false;
      window.clearInterval(timer);
      unsubscribeVisibility();
    }
  };
};

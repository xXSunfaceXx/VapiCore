// Only genuine application windows are attached. A focused detached page keeps
// the same profile active, even while its main window is hidden in the tray.
function createDesktopAutoLock({ requestLock, isReady, quitting, now = () => Date.now() }) {
  const windows = new Map();
  let duration = null;
  let backgroundSince = null;
  let observedAt = null;
  let requested = false;
  let generation = 0;
  let timer = null;
  let disposed = false;

  const clearTimer = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const reset = () => {
    clearTimer();
    backgroundSince = null;
    observedAt = null;
    requested = false;
    generation += 1;
  };
  const foreground = () => {
    for (const window of windows.keys()) {
      if (!window.isDestroyed() && window.isVisible() && !window.isMinimized() && window.isFocused())
        return true;
    }
    return false;
  };
  const canLock = () => {
    if (
      disposed ||
      duration === null ||
      backgroundSince === null ||
      quitting() ||
      windows.size === 0 ||
      foreground()
    )
      return false;
    const current = now();
    return (
      Number.isFinite(current) &&
      (observedAt === null || current >= observedAt) &&
      current - backgroundSince >= duration
    );
  };
  const refresh = () => {
    clearTimer();
    if (disposed || duration === null || quitting() || windows.size === 0 || foreground()) {
      reset();
      return;
    }
    const current = now();
    if (!Number.isFinite(current)) {
      reset();
      return;
    }
    // A backwards clock change must not turn an existing deadline into an
    // immediate lock. Resume refresh still counts elapsed suspension time.
    if (backgroundSince === null || (observedAt !== null && current < observedAt)) {
      backgroundSince = current;
      requested = false;
      generation += 1;
    }
    observedAt = current;
    const remaining = duration - (current - backgroundSince);
    const ready = isReady();
    if (remaining > 0) {
      timer = setTimeout(refresh, remaining);
      timer.unref?.();
      return;
    }
    // A busy renderer leaves the deadline due until its next readiness event.
    // Once dispatched, lease changes must not trigger a second attempt.
    if (!ready || requested) return;
    requested = true;
    const expectedGeneration = generation;
    requestLock(() => expectedGeneration === generation && canLock());
  };

  return {
    sync: (configuration) => {
      if (disposed) return;
      const minutes = configuration?.autoLockMinutes ?? 5;
      const next =
        configuration?.autoLockEnabled === true &&
        configuration.lockEnabled === true &&
        configuration.locked === false &&
        Number.isInteger(minutes) &&
        minutes >= 1 &&
        minutes <= 60
          ? minutes * 60_000
          : null;
      if (duration !== next) reset();
      duration = next;
      refresh();
    },
    attach: (window) => {
      if (disposed || window.isDestroyed() || windows.has(window)) return;
      const events = ["focus", "blur", "show", "hide", "minimize", "restore"];
      const detach = () => {
        for (const event of events) window.off(event, refresh);
        window.off("closed", closed);
        windows.delete(window);
      };
      const closed = () => {
        detach();
        refresh();
      };
      windows.set(window, detach);
      for (const event of events) window.on(event, refresh);
      window.on("closed", closed);
      refresh();
    },
    refresh,
    canLock,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      reset();
      for (const detach of [...windows.values()]) detach();
    }
  };
}

module.exports = { createDesktopAutoLock };

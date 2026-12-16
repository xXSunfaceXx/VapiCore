import type { RendererDiagnostic } from "../../../shared/application/diagnostics-contract";

export function installDiagnosticProbe(send: (event: RendererDiagnostic) => Promise<unknown>) {
  let active = true;
  let rateStart = performance.now();
  let rateCount = 0;
  let lastTick = rateStart;
  let consecutive = 0;
  let cooldown = 0;
  let frame: number | null = null;
  const recent = new Map<string, number>();
  const visible = () => document.visibilityState === "visible" && document.hasFocus();
  const report = (event: RendererDiagnostic) => {
    if (!active) return;
    const timestamp = performance.now();
    if (timestamp - rateStart >= 60000) {
      rateStart = timestamp;
      rateCount = 0;
    }
    if (rateCount >= 120) return;
    const key = JSON.stringify(event);
    const previous = recent.get(key);
    if (previous !== undefined && timestamp - previous < 2500) return;
    recent.set(key, timestamp);
    while (recent.size > 120) recent.delete(recent.keys().next().value!);
    rateCount += 1;
    void send(event).catch(() => undefined);
  };
  const signal = (source: "ui-long-task" | "ui-input-latency" | "ui-event-loop-lag", duration: number) =>
    report({ source, durationMs: Math.min(3600000, Math.max(0, Math.round(duration / 10) * 10)) });
  const error = (
    source: "console-error" | "window-error" | "unhandled-rejection",
    value: unknown,
    line: number | null = null,
    col: number | null = null
  ) => {
    const message =
      value instanceof Error ? value.message : typeof value === "string" ? value : "Non-Error exception";
    const coordinate = (number: number | null) =>
      number !== null && Number.isSafeInteger(number) && number >= 0 && number <= 10000000 ? number : null;
    report({
      source,
      message: message.slice(0, 4000),
      stack: value instanceof Error ? (value.stack?.slice(0, 20000) ?? null) : null,
      line: coordinate(line),
      col: coordinate(col)
    });
  };
  const loop = window.setInterval(() => {
    const timestamp = performance.now();
    const elapsed = timestamp - lastTick;
    lastTick = timestamp;
    const lag = elapsed - 1000;
    if (!visible() || elapsed >= 10000 || lag < 300) {
      consecutive = 0;
      return;
    }
    if (timestamp < cooldown) return;
    consecutive += 1;
    if (lag < 800 && consecutive < 2) return;
    signal("ui-event-loop-lag", lag);
    cooldown = timestamp + 10000;
    consecutive = 0;
  }, 1000);
  let observer: PerformanceObserver | null = null;
  try {
    if (
      typeof PerformanceObserver === "function" &&
      PerformanceObserver.supportedEntryTypes.includes("longtask")
    ) {
      observer = new PerformanceObserver((list) => {
        if (!visible()) return;
        for (const entry of list.getEntries())
          if (entry.duration >= 150 && entry.duration < 10000) signal("ui-long-task", entry.duration);
      });
      observer.observe({ type: "longtask", buffered: false });
    }
  } catch {
    observer?.disconnect();
    observer = null;
  }
  const input = (event: Event) => {
    if (!visible() || frame !== null) return;
    if (event instanceof KeyboardEvent && ["Shift", "Control", "Alt", "Meta"].includes(event.key)) return;
    const started = performance.now();
    frame = requestAnimationFrame(() => {
      frame = null;
      const duration = performance.now() - started;
      if (visible() && duration >= 150 && duration < 10000) signal("ui-input-latency", duration);
    });
  };
  const reset = () => {
    lastTick = performance.now();
    consecutive = 0;
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  };
  const windowError = (event: ErrorEvent) =>
    error("window-error", event.error ?? event.message, event.lineno, event.colno);
  const rejection = (event: PromiseRejectionEvent) => error("unhandled-rejection", event.reason);
  const originalConsole = console.error;
  const wrappedConsole: typeof console.error = (...args: unknown[]) => {
    originalConsole.apply(console, args);
    error("console-error", args.find((argument) => argument instanceof Error) ?? args[0]);
  };
  console.error = wrappedConsole;
  window.addEventListener("error", windowError);
  window.addEventListener("unhandledrejection", rejection);
  window.addEventListener("pointerdown", input, true);
  window.addEventListener("keydown", input, true);
  window.addEventListener("blur", reset);
  window.addEventListener("focus", reset);
  document.addEventListener("visibilitychange", reset);
  return () => {
    active = false;
    window.clearInterval(loop);
    observer?.disconnect();
    reset();
    recent.clear();
    window.removeEventListener("error", windowError);
    window.removeEventListener("unhandledrejection", rejection);
    window.removeEventListener("pointerdown", input, true);
    window.removeEventListener("keydown", input, true);
    window.removeEventListener("blur", reset);
    window.removeEventListener("focus", reset);
    document.removeEventListener("visibilitychange", reset);
    if (console.error === wrappedConsole) console.error = originalConsole;
  };
}

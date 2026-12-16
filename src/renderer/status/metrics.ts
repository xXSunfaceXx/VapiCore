declare global {
  interface Window {
    vapiViewport?: {
      getZoomFactor: () => number;
      onCommand?: (
        receive: (command: import("../../shared/application/scale-contract").ZoomCommand) => void
      ) => () => void;
    };
  }
}

export function footerMetrics(width: number, zoom: number) {
  const factor = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const physicalScale = Math.min(1.12, Math.max(0.95, 1 + (factor - 1) * 0.12));
  const unit = physicalScale / factor;
  const compact = width * factor < 600 * physicalScale;
  return { unit, compact, height: (compact ? 52 : 32) * unit, zoom: factor };
}

export function observeFooterMetrics(
  shell: HTMLElement,
  update: (metrics: ReturnType<typeof footerMetrics>) => void,
  viewport: Window = window
) {
  let frame = 0;
  let previous = "";
  const names = ["--status-unit", "--status-height"];
  const original = names.map((name) => shell.style.getPropertyValue(name));
  const measure = () => {
    frame = 0;
    let zoom = 1;
    try {
      zoom = viewport.vapiViewport?.getZoomFactor() ?? 1;
    } catch {
      zoom = 1;
    }
    const metrics = footerMetrics(viewport.innerWidth, zoom);
    const signature = JSON.stringify(metrics);
    if (signature === previous) return;
    previous = signature;
    shell.style.setProperty("--status-unit", metrics.unit + "px");
    shell.style.setProperty("--status-height", metrics.height + "px");
    update(metrics);
  };
  const resized = () => {
    if (!frame) frame = viewport.requestAnimationFrame(measure);
  };
  measure();
  viewport.addEventListener("resize", resized);
  return () => {
    viewport.removeEventListener("resize", resized);
    if (frame) viewport.cancelAnimationFrame(frame);
    names.forEach((name, index) => {
      if (original[index]) shell.style.setProperty(name, original[index]);
      else shell.style.removeProperty(name);
    });
  };
}

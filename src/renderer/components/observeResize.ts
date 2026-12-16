export function observeResize(
  targets: readonly Element[],
  update: (entries: readonly ResizeObserverEntry[]) => void
) {
  let active = true;
  let frame: number | undefined;
  const pending = new Map<Element, ResizeObserverEntry>();
  const observer = new ResizeObserver((entries) => {
    if (!active) return;
    for (const entry of entries) pending.set(entry.target, entry);
    if (frame !== undefined) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      if (!active) return;
      const current = [...pending.values()];
      pending.clear();
      update(current);
    });
  });
  for (const target of targets) observer.observe(target);
  return () => {
    active = false;
    observer.disconnect();
    if (frame !== undefined) cancelAnimationFrame(frame);
    pending.clear();
  };
}

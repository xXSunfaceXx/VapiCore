import { createSignal } from "solid-js";

export const manualFontSizes = [90, 100, 110, 125, 150, 175, 200] as const;
export function createManualReadingState() {
  const [chapter, setChapter] = createSignal("basics");
  const [section, setSection] = createSignal("");
  const [fontSize, setFontSize] = createSignal<number>(110);
  const [scrollTop, setScrollTop] = createSignal(0);
  const [expanded, setExpanded] = createSignal<ReadonlySet<string>>(new Set(["basics"]));
  return {
    chapter,
    setChapter,
    section,
    setSection,
    fontSize,
    scrollTop,
    setScrollTop,
    expanded,
    resize: (direction: -1 | 0 | 1) => {
      const current = manualFontSizes.indexOf(fontSize() as (typeof manualFontSizes)[number]);
      setFontSize(
        direction === 0
          ? 100
          : manualFontSizes[Math.max(0, Math.min(manualFontSizes.length - 1, current + direction))]!
      );
    },
    expand: (id: string, value: boolean) =>
      setExpanded((previous) => {
        const next = new Set(previous);
        if (value) next.add(id);
        else next.delete(id);
        return next;
      })
  };
}
export type ManualReadingState = ReturnType<typeof createManualReadingState>;

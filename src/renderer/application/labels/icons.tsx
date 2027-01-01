// Paths from the VapiCore label workbench.
const glyphs = {
  download: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  empty: "M13 3H5a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V10L13 3v7h7M12 13v5m-2.5-2.5h5",
  blocks: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM17.5 14v7M14 17.5h7",
  text: "M3 6V3h16v3M11 3v18M8 21h6m5-10v7m-3.5-3.5h7",
  qr: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM6.5 6.5v.1m11-.1v.1m-11 11v.1M14 14h3v3h-3v4M21 14v3m-3 4h3",
  symbol: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M9 10v.6m6-.6v.6M8 14q4 5 8 0",
  size: "M3 19 9 5l6 14M5 15h8M20 5v14m-2.5-11L20 5l2.5 3m-5 8L20 19l2.5-3",
  bold: "M6 4h7a4 4 0 0 1 0 8H6zM6 12h8a4 4 0 0 1 0 8H6z",
  italic: "M11 4h8M5 20h8M15 4 9 20",
  ink: "M5 17 12 3l7 14M8 12h8M3 21h18",
  fill: "M2 12 12 2l8 8-10 10-8-8Zm3-9 7 7M3 12h14M21 15q-4 5 0 6 4-1 0-6",
  accent: "M4 3h16v18H4zM8 3v18M6 4v16",
  printMode: "M12 2a10 10 0 1 1 0 20 10 10 0 1 1 0-20ZM12 2v20",
  copies: "M9 9h12v12H9zM15 6V3H3v12h3",
  zoom: "M16 16l5 5M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M6 10h8m-4-4v8",
  arrow: "M6 9l6 6 6-6",
  minus: "M5 12h14",
  plus: "M5 12h14M12 5v14",
  close: "M6 6l12 12M6 18L18 6",
  label: "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1M7 8v8m4-6h6m-6 4h3",
  fit: "M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5",
  printer: "M6 8V3h12v5M6 17H4q-2 0-2-2v-5q0-2 2-2h16q2 0 2 2v5q0 2-2 2h-2M6 14h12v7H6zM17.5 11h.5",

  undo: "M9 4 3 10l6 6M3 10h11a6 6 0 0 1 6 6v3",
  redo: "M15 4l6 6-6 6M21 10H10a6 6 0 0 0-6 6v3",
  check: "M5 12l5 5L20 6"
};
export type GlyphName = keyof typeof glyphs;
export function Glyph(props: { name: GlyphName }) {
  return (
    <svg
      class="label-glyph"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.85"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d={glyphs[props.name]} />
    </svg>
  );
}

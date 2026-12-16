import { createContext, createSignal } from "solid-js";

// Window-session UI state only: no profile data or persisted pixel widths.
export const [drawerWidths, setDrawerWidths] = createSignal<Readonly<Record<string, number>>>({});
export const DrawerTableSizing = createContext<(table: HTMLTableElement, width: number | null) => void>();

export function tableHeaderWidth(
  table: HTMLTableElement,
  shares: readonly number[],
  selection: boolean,
  compactWidth = 0
) {
  const cells = [...table.querySelectorAll<HTMLTableCellElement>("thead th[data-column-id]")];
  let required = 0;
  for (const [index, cell] of cells.entries()) {
    const label = cell.querySelector<HTMLElement>(".column-label");
    const text = label?.firstElementChild as HTMLElement | null;
    if (!label || !text || !shares[index]) continue;
    const cellStyle = getComputedStyle(cell);
    const labelStyle = getComputedStyle(label);
    const padding = [
      cellStyle.paddingLeft,
      cellStyle.paddingRight,
      labelStyle.paddingLeft,
      labelStyle.paddingRight
    ].reduce((sum, value) => sum + (parseFloat(value) || 0), 0);
    // Reserve the sort marker, independent of the current sort or available width.
    required = Math.max(required, (text.scrollWidth + padding + 18) / shares[index]!);
  }
  return Math.ceil(required + compactWidth + (selection ? 28 : 0));
}

export function drawerRequiredWidth(table: HTMLTableElement, width: number) {
  let chrome = 2;
  for (let element = table.parentElement; element; element = element.parentElement) {
    const style = getComputedStyle(element);
    chrome += element.offsetWidth - element.clientWidth;
    chrome += (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    if (element.classList.contains("drawer")) break;
  }
  return Math.ceil(width + chrome);
}

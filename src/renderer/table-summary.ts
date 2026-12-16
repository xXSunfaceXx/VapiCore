export function tableSummary(
  columns: readonly { id: string }[],
  values: Readonly<Record<string, string>> = {},
  label?: string
) {
  const cells: { id: string; text: string; span: number; label: boolean }[] = [];
  let usedLabel = false;
  for (let index = 0; index < columns.length; index++) {
    const column = columns[index]!;
    const cell = { id: column.id, text: values[column.id] ?? "", span: 1, label: false };
    if (label && !usedLabel && !cell.text) {
      usedLabel = true;
      cell.label = true;
      cell.text = label;
      while (index + 1 < columns.length && !values[columns[index + 1]!.id]) {
        cell.span++;
        index++;
      }
    }
    cells.push(cell);
  }
  return cells;
}

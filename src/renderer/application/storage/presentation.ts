import type { StorageContainerRow } from "../../../shared/types";
import { resolveStorageLocations } from "../../../shared/storage-location";

const hexColor = /^#[0-9a-f]{6}$/i;

export function storageBadgeColors(raw: string | undefined, textColor?: string | null) {
  if (!raw || !hexColor.test(raw)) return undefined;
  if (textColor && hexColor.test(textColor)) return { background: raw, color: textColor };
  const channels = [1, 3, 5].map((offset) => Number.parseInt(raw.slice(offset, offset + 2), 16) / 255);
  const [red, green, blue] = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  );
  const luminance = red! * 0.2126 + green! * 0.7152 + blue! * 0.0722;
  return { background: raw, color: luminance > 0.179 ? "#000000" : "#ffffff" };
}

export function describeStorage(
  row: Parameters<typeof resolveStorageLocations>[0],
  containers: ReadonlyMap<string, StorageContainerRow>
) {
  const locations = resolveStorageLocations(row);
  const labels = new Set<string>();
  const titles = new Set<string>();
  const additional = new Map<
    string,
    { count: number; name: string; colors: ReturnType<typeof storageBadgeColors> }
  >();
  let primary = "—";
  let colors: ReturnType<typeof storageBadgeColors>;
  for (const [index, assignment] of locations.entries()) {
    const id = assignment.storage_container_id;
    const container = containers.get(id);
    const text = [container?.code || container?.name || id, assignment.storage_position]
      .filter(Boolean)
      .join("-");
    labels.add(text);
    titles.add(container ? `${container.name}: ${text}` : text);
    if (index === 0) {
      primary = text;
      colors = storageBadgeColors(container?.color, container?.text_color);
    } else {
      const group = additional.get(id);
      if (group) group.count++;
      else
        additional.set(id, {
          count: 1,
          name: container?.name || id,
          colors: storageBadgeColors(container?.color, container?.text_color)
        });
    }
  }
  return {
    text: [...labels].join(", "),
    primary,
    title: [...titles].join("\n") || "—",
    colors,
    additional: [...additional.values()]
  };
}
export type StorageDescription = ReturnType<typeof describeStorage>;

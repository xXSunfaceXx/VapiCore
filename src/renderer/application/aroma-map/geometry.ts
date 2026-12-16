import { aromaMapFocusIds, type AromaMapData } from "../../../shared/application/aroma-map-contract";
export type Point = { x: number; y: number };
export type Point3D = Point & { z: number };
export type LayoutInput = {
  mode?: "sphere" | "circle";
  center: string | null;
  centers?: string[];
  nodes: { id: string; diameter: number }[];
  edges: { source: string; target: string; recipes: number }[];
};

export function connectionCounts(data: Pick<AromaMapData, "nodes" | "edges">) {
  const neighbors = new Map(
    data.nodes.filter((n) => n.connections === undefined).map((n) => [n.id, new Set<string>()])
  );
  if (neighbors.size) {
    const ids = new Set(data.nodes.map((n) => n.id));
    for (const e of data.edges) {
      if (e.source === e.target || !ids.has(e.source) || !ids.has(e.target)) continue;
      neighbors.get(e.source)?.add(e.target);
      neighbors.get(e.target)?.add(e.source);
    }
  }
  return new Map(data.nodes.map((node) => [node.id, node.connections ?? neighbors.get(node.id)!.size]));
}
export function nodeDiameter(connections: number, reference: number) {
  return 56 + 204 * Math.sqrt(Math.max(0, connections) / Math.max(1, reference, connections));
}
export function aromaVisualScale(data: Pick<AromaMapData, "nodes" | "edges" | "selection">) {
  const centers = new Set(aromaMapFocusIds(data.selection));
  const values = centers.size
    ? new Map(data.nodes.filter((node) => !centers.has(node.id)).map((node) => [node.id, node.recipes]))
    : connectionCounts(data);
  let maximum = 1;
  for (const value of values.values()) maximum = Math.max(maximum, value);
  // Selected ingredients identify the combination. Only its partners determine
  // the shared-recipe scale, regardless of how many centers are selected.
  for (const node of data.nodes) if (centers.has(node.id)) values.set(node.id, maximum);
  return { values, maximum };
}
export function layoutInput(
  data: AromaMapData,
  center: string | null,
  mode: NonNullable<LayoutInput["mode"]> = "sphere"
): LayoutInput {
  const { values: counts, maximum } = aromaVisualScale(data);
  const identities = new Set(data.nodes.map((node) => node.id));
  const centers = data.selection.combinationIds.filter((id) => identities.has(id));
  return {
    mode,
    center: centers[0] ?? (identities.has(center ?? "") ? center : null),
    ...(data.selection.combinationIds.length ? { centers } : {}),
    nodes: data.nodes
      .map((n) => ({ id: n.id, diameter: nodeDiameter(counts.get(n.id) ?? 0, maximum) }))
      .sort((a, b) => b.diameter - a.diameter || a.id.localeCompare(b.id)),
    edges:
      mode === "circle" ? [] : data.edges.map(({ source, target, recipes }) => ({ source, target, recipes }))
  };
}
function placeRings(
  nodes: LayoutInput["nodes"],
  result: Map<string, Point3D>,
  outerRadius: number,
  gap = 48
) {
  let offset = 0;
  let ring = 0;
  while (offset < nodes.length) {
    // Descending sizes let one maximum protect an entire ring. The chord
    // distance and disjoint radial bands keep all circles separated.
    const diameter = nodes[offset]!.diameter;
    const radius = outerRadius + diameter / 2 + gap;
    const separation = 2 * Math.asin(Math.min(1, (diameter + gap) / (2 * radius)));
    const capacity = Math.max(2, Math.floor((2 * Math.PI) / separation));
    const count = Math.min(capacity, nodes.length - offset);
    const start = -Math.PI / 2 + (ring % 2 ? Math.PI / count : 0);
    for (let index = 0; index < count; index++) {
      const node = nodes[offset + index]!;
      const angle = start + (index * 2 * Math.PI) / count;
      result.set(node.id, { x: radius * Math.cos(angle), y: radius * Math.sin(angle), z: 0 });
    }
    offset += count;
    outerRadius = radius + diameter / 2;
    ring++;
  }
  return outerRadius;
}
function centralGroup(nodes: LayoutInput["nodes"], result: Map<string, Point3D>) {
  const ordered = [...nodes].sort((a, b) => b.diameter - a.diameter || a.id.localeCompare(b.id));
  const first = ordered[0];
  if (!first) return 0;
  if (ordered.length === 1) {
    result.set(first.id, { x: 0, y: 0, z: 0 });
    return first.diameter / 2;
  }
  if (ordered.length <= 6) {
    const radius = (first.diameter + 48) / (2 * Math.sin(Math.PI / ordered.length));
    const start = ordered.length === 2 ? 0 : -Math.PI / 2;
    ordered.forEach((node, index) => {
      const angle = start + (index * 2 * Math.PI) / ordered.length;
      result.set(node.id, { x: radius * Math.cos(angle), y: radius * Math.sin(angle), z: 0 });
    });
    return radius + first.diameter / 2;
  }
  result.set(first.id, { x: 0, y: 0, z: 0 });
  return placeRings(ordered.slice(1), result, first.diameter / 2);
}
export function circlePositions(input: LayoutInput): Map<string, Point3D> {
  const ordered = [...input.nodes].sort((a, b) => b.diameter - a.diameter || a.id.localeCompare(b.id));
  const selected = new Set(input.centers?.length ? input.centers : input.center ? [input.center] : []);
  const centers = ordered.filter((node) => selected.has(node.id));
  if (!centers.length && ordered[0]) centers.push(ordered[0]);
  const result = new Map<string, Point3D>();
  const radius = centralGroup(centers, result);
  placeRings(
    ordered.filter((node) => !result.has(node.id)),
    result,
    radius
  );
  return result;
}
function groupOrbitPositions(input: LayoutInput): Map<string, Point3D> {
  const selected = new Set(input.centers);
  const ordered = [...input.nodes].sort((a, b) => b.diameter - a.diameter || a.id.localeCompare(b.id));
  const centers = ordered.filter((node) => selected.has(node.id));
  const result = new Map<string, Point3D>();
  const centralRadius = centralGroup(centers, result);
  const partners = ordered.filter((node) => !selected.has(node.id));
  const largestPartner = partners.reduce((largest, node) => Math.max(largest, node.diameter), 0);
  const radius = Math.max(520, centralRadius + largestPartner / 2 + 120, Math.sqrt(partners.length) * 150);
  partners.forEach((node, index) => {
    const y = 1 - (2 * (index + 0.5)) / partners.length;
    const ring = Math.sqrt(1 - y * y);
    const angle = index * Math.PI * (3 - Math.sqrt(5));
    result.set(node.id, {
      x: radius * ring * Math.cos(angle),
      y: radius * y,
      z: radius * ring * Math.sin(angle)
    });
  });
  // Keep the small central group face-on initially. Only the surrounding sphere
  // is preoriented, subsequent mouse rotations still rotate every point.
  return bestView(result, [...centers, ...partners], radius, selected);
}
export function orbitPositions(input: LayoutInput): Map<string, Point3D> {
  if (input.centers && input.centers.length > 1) return groupOrbitPositions(input);
  const { nodes, center, edges } = input;
  const result = new Map<string, Point3D>();
  const focused = nodes.find((n) => n.id === center) ?? nodes[0];
  if (!focused) return result;
  result.set(focused.id, { x: 0, y: 0, z: 0 });
  const partners = new Set<string>();
  for (const edge of edges) {
    if (edge.source === center) partners.add(edge.target);
    if (edge.target === center) partners.add(edge.source);
  }
  const rest = nodes.filter((n) => n.id !== focused.id);
  const inner = center ? rest.filter((n) => partners.has(n.id)) : rest;
  const outer = center ? rest.filter((n) => !partners.has(n.id)) : [];
  const radius = Math.max(520, focused.diameter * 2.2, Math.sqrt(inner.length) * 150);
  const place = (items: typeof nodes, distance: number) => {
    items.forEach((node, index) => {
      const y = 1 - (2 * (index + 0.5)) / items.length;
      const ring = Math.sqrt(1 - y * y),
        angle = index * Math.PI * (3 - Math.sqrt(5));
      result.set(node.id, {
        x: distance * ring * Math.cos(angle),
        y: distance * y,
        z: distance * ring * Math.sin(angle)
      });
    });
  };
  place(inner, radius);
  place(outer, radius * 2.3);
  return bestView(result, [focused, ...inner], radius);
}
// Choose a deterministic starting camera with fewer projected overlaps. All
// points are rotated together, so partners stay on the same true sphere.
function bestView(
  points: Map<string, Point3D>,
  nodes: LayoutInput["nodes"],
  radius: number,
  fixed = new Set<string>()
) {
  const measured = nodes.slice(0, 120);
  const oriented = (id: string, point: Point3D, yaw: number, pitch: number) =>
    fixed.has(id) ? point : rotatePoint3D(point, yaw, pitch);
  let best = Infinity,
    yaw = 0,
    pitch = 0;
  for (let step = 0; step < 32; step++) {
    const a = step * 2.399963229728653,
      b = Math.asin(-0.85 + (step / 31) * 1.7);
    const projected = measured.map((n) => ({
      ...projectPoint3D(oriented(n.id, points.get(n.id)!, a, b), radius),
      diameter: n.diameter
    }));
    let score = 0;
    for (let i = 0; i < projected.length; i++)
      for (let j = i + 1; j < projected.length; j++) {
        const p = projected[i]!,
          q = projected[j]!;
        const gap = (p.diameter * p.scale + q.diameter * q.scale) / 2 + 22;
        const overlap = gap - Math.hypot(p.x - q.x, p.y - q.y);
        if (overlap > 0) score += overlap * overlap;
      }
    if (score < best) {
      best = score;
      yaw = a;
      pitch = b;
    }
  }
  return new Map([...points].map(([id, p]) => [id, oriented(id, p, yaw, pitch)]));
}

export function calculateLayout(input: LayoutInput): Map<string, Point3D> {
  return input.mode === "circle" ? circlePositions(input) : orbitPositions(input);
}
export function rotatePoint3D(point: Point3D, yaw: number, pitch: number): Point3D {
  const x = point.x * Math.cos(yaw) + point.z * Math.sin(yaw);
  const z = -point.x * Math.sin(yaw) + point.z * Math.cos(yaw);
  return {
    x,
    y: point.y * Math.cos(pitch) - z * Math.sin(pitch),
    z: point.y * Math.sin(pitch) + z * Math.cos(pitch)
  };
}
export function projectPoint3D(point: Point3D, radius: number) {
  const distance = Math.max(1, radius) * 3.4;
  const scale = distance / Math.max(distance * 0.2, distance - point.z);
  return {
    x: point.x * scale,
    y: point.y * scale,
    scale,
    depth: Math.max(0, Math.min(1, (point.z / Math.max(1, radius) + 1) / 2))
  };
}

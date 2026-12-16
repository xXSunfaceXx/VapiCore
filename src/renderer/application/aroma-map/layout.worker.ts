import { calculateLayout, type LayoutInput, type Point3D } from "./geometry";
const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<LayoutInput>) => void) | null;
  postMessage: (value: { positions: [string, Point3D][] } | { error: true }) => void;
};
scope.onmessage = ({ data }) => {
  try {
    if (
      !data ||
      typeof data !== "object" ||
      Object.keys(data).some((key) => !["mode", "center", "centers", "nodes", "edges"].includes(key)) ||
      !Array.isArray(data.nodes) ||
      !Array.isArray(data.edges) ||
      (data.mode !== undefined && data.mode !== "sphere" && data.mode !== "circle")
    )
      throw new Error();
    const ids = new Set(data.nodes.map((n) => n.id));
    if (
      ids.size !== data.nodes.length ||
      (data.center !== null && (typeof data.center !== "string" || !ids.has(data.center))) ||
      (data.centers !== undefined &&
        (!Array.isArray(data.centers) ||
          new Set(data.centers).size !== data.centers.length ||
          data.centers.some((id) => typeof id !== "string" || !ids.has(id)) ||
          (data.centers.length > 0 && (data.center === null || !data.centers.includes(data.center))))) ||
      data.nodes.some(
        (n) =>
          typeof n.id !== "string" ||
          n.id.length === 0 ||
          n.id.length > 260 ||
          !Number.isFinite(n.diameter) ||
          n.diameter < 0 ||
          n.diameter > 1000
      ) ||
      data.edges.some(
        (e) => !ids.has(e.source) || !ids.has(e.target) || !Number.isFinite(e.recipes) || e.recipes < 0
      )
    )
      throw new Error();
    const positions = [...calculateLayout(data)];
    if (
      positions.some(
        ([, point]) =>
          ![point.x, point.y, point.z].every(
            (value) => Number.isFinite(value) && Math.abs(value) < 1_000_000
          ) ||
          (data.mode === "circle" && point.z !== 0)
      )
    )
      throw new Error();
    scope.postMessage({ positions });
  } catch {
    scope.postMessage({ error: true });
  }
};

import type { LayoutInput, Point3D } from "./geometry";

export function runLayout(
  input: LayoutInput,
  signal: AbortSignal,
  createWorker = () => new Worker(new URL("./layout.worker.ts", import.meta.url), { type: "module" })
) {
  return new Promise<Map<string, Point3D> | null>((resolve, reject) => {
    if (signal.aborted) return resolve(null);
    let worker: Worker;
    try {
      worker = createWorker();
    } catch {
      reject(new Error("Layout unavailable"));
      return;
    }
    let settled = false;
    const finish = (result: Map<string, Point3D> | null, error = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      worker.terminate();
      if (error) reject(new Error("Layout failed"));
      else resolve(result);
    };
    const cancel = () => finish(null);
    const timer = setTimeout(() => finish(null, true), 15_000);
    signal.addEventListener("abort", cancel, { once: true });
    worker.onmessage = ({ data }) => {
      const rows: unknown = data?.positions;
      const ids = new Set(input.nodes.map((n) => n.id));
      if (
        !Array.isArray(rows) ||
        rows.length !== ids.size ||
        rows.some(
          (row) =>
            !Array.isArray(row) ||
            row.length !== 2 ||
            !ids.delete(row[0]) ||
            !row[1] ||
            ![row[1].x, row[1].y, row[1].z].every(
              (v) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1_000_000
            ) ||
            (input.mode === "circle" && row[1].z !== 0)
        )
      )
        return finish(null, true);
      finish(new Map(rows as [string, Point3D][]));
    };
    worker.onerror = (event) => {
      event.preventDefault();
      finish(null, true);
    };
    worker.onmessageerror = () => finish(null, true);
    try {
      worker.postMessage(input);
    } catch {
      finish(null, true);
    }
  });
}

import { createSignal } from "solid-js";
import type { MaintenanceHandler } from "../../../shared/application/update-maintenance-contract";

export function createRendererMaintenance(options: {
  ready: () => boolean;
  blocked: (preserveDrafts: boolean) => boolean;
  flush: () => Promise<void>;
  settled: () => boolean;
  canDiscard?: () => boolean;
}) {
  const [lease, setLease] = createSignal<string | null>(null);
  const [closing, setClosing] = createSignal(false);
  let generation = 0;
  let disposed = false;
  let preparing = false;
  let purpose: "prepare" | "prepare-auto-lock" | "prepare-in-place" = "prepare";
  const permitted = (action = purpose) =>
    action === "prepare-auto-lock"
      ? options.canDiscard?.() === true
      : !options.blocked(action === "prepare-in-place");
  const safe = () => !disposed && options.ready() && permitted() && options.settled();
  const handle: MaintenanceHandler = async (request) => {
    if (disposed) return false;
    if (
      request.action === "prepare" ||
      request.action === "prepare-auto-lock" ||
      request.action === "prepare-in-place"
    ) {
      if (lease()) return false;
      if (
        !options.ready() ||
        !permitted(request.action) ||
        (request.action === "prepare-auto-lock" && !options.settled())
      )
        return false;
      purpose = request.action;
      const current = ++generation;
      preparing = true;
      setLease(request.leaseId);
      let allowed = false;
      try {
        await options.flush();
        allowed = current === generation && lease() === request.leaseId && safe();
      } catch {
        allowed = false;
      } finally {
        if (current === generation) {
          preparing = false;
          if (!allowed) {
            purpose = "prepare";
            setLease(null);
          }
        }
      }
      return allowed;
    }
    if (lease() !== request.leaseId) return false;
    if (purpose === "prepare-in-place" && (request.action === "seal" || request.action === "commit"))
      return false;
    if (request.action === "seal") {
      if (preparing) return false;
      setClosing(true);
      return true;
    }
    if (request.action === "release") {
      if (closing()) return false;
      generation++;
      preparing = false;
      purpose = "prepare";
      setLease(null);
      return true;
    }
    if (request.action === "verify") return !preparing && !closing() && safe();
    if (request.action !== "commit" || preparing || closing() || !safe()) return false;
    setClosing(true);
    return true;
  };
  return {
    held: () => lease() !== null,
    closing,
    handle,
    dispose: () => {
      disposed = true;
      generation++;
      purpose = "prepare";
      setLease(null);
    }
  };
}

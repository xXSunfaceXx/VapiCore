import { createSignal } from "solid-js";
import type { MaintenanceHandler } from "../../../shared/application/update-maintenance-contract";

export function createRendererMaintenance(options: {
  ready: () => boolean;
  blocked: () => boolean;
  flush: () => Promise<void>;
  settled: () => boolean;
  canDiscard?: () => boolean;
}) {
  const [lease, setLease] = createSignal<string | null>(null);
  const [closing, setClosing] = createSignal(false);
  let generation = 0;
  let disposed = false;
  let preparing = false;
  let automaticLock = false;
  const permitted = () => (automaticLock ? options.canDiscard?.() === true : !options.blocked());
  const safe = () => !disposed && options.ready() && permitted() && options.settled();
  const handle: MaintenanceHandler = async (request) => {
    if (disposed) return false;
    if (request.action === "prepare" || request.action === "prepare-auto-lock") {
      if (lease()) return false;
      const automatic = request.action === "prepare-auto-lock";
      if (
        !options.ready() ||
        (automatic ? options.canDiscard?.() !== true || !options.settled() : options.blocked())
      )
        return false;
      automaticLock = automatic;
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
            automaticLock = false;
            setLease(null);
          }
        }
      }
      return allowed;
    }
    if (lease() !== request.leaseId) return false;
    if (request.action === "seal") {
      if (preparing) return false;
      setClosing(true);
      return true;
    }
    if (request.action === "release") {
      if (closing()) return false;
      generation++;
      preparing = false;
      automaticLock = false;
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
      automaticLock = false;
      setLease(null);
    }
  };
}

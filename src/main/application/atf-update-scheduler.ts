import { ATF_MAX_AUTOMATIC_WAIT_MS, AtfRequestError } from "../atf-http";

export const checkAtfSignal = (signal: AbortSignal) => {
  if (signal.aborted) throw new AtfRequestError("cancelled", "ATF update cancelled.");
};
export const waitAtfDelay = (milliseconds: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    checkAtfSignal(signal);
    const abort = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      reject(new AtfRequestError("cancelled", "ATF update cancelled."));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, milliseconds);
    signal.addEventListener("abort", abort, { once: true });
  });
export function createAtfUpdateScheduler() {
  let lastRequestAt = 0;
  let deferredUntil = 0;
  let queue: Promise<void> = Promise.resolve();
  return {
    defer: (timestamp: number) => {
      if (Number.isFinite(timestamp)) deferredUntil = Math.max(deferredUntil, timestamp);
    },
    wait: (signal: AbortSignal, ensureAllowed: () => void) => {
      const slot = queue.then(async () => {
        while (true) {
          checkAtfSignal(signal);
          ensureAllowed();
          const delay = Math.max(lastRequestAt + 2000, deferredUntil) - Date.now();
          if (delay > ATF_MAX_AUTOMATIC_WAIT_MS)
            throw new AtfRequestError("http", "ATF rate limit requires a later retry.", 429, deferredUntil);
          if (delay <= 0) break;
          await waitAtfDelay(delay, signal);
        }
        checkAtfSignal(signal);
        ensureAllowed();
        lastRequestAt = Date.now();
      });
      queue = slot.catch(() => undefined);
      return slot;
    }
  };
}

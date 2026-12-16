// Actual application exit never depends on renderer responses or unsaved drafts.
// Give the profile service a bounded opportunity to finish its current transaction.
function createShutdown({ closeWindows, cleanup, releaseRuntime, exit, report, timeoutMs = 3000 }) {
  let active = false;
  let finished = false;
  let expired = false;
  let timer;
  let exiting = false;
  const diagnostic = (event) => {
    try {
      report(event);
    } catch {
      // A failed diagnostic must not prevent owned cleanup or process exit.
    }
  };
  const finish = (code) => {
    if (exiting) return;
    exiting = true;
    clearTimeout(timer);
    try {
      releaseRuntime();
    } catch {
      code = 1;
      diagnostic("app:shutdown-failed");
    } finally {
      // app.exit bypasses will-quit, so owned runtime cleanup must happen here.
      exit(code);
    }
  };
  const start = () => {
    if (active) return;
    active = true;
    timer = setTimeout(() => {
      expired = true;
      diagnostic("app:shutdown-timeout");
      finish(1);
    }, timeoutMs);
    try {
      closeWindows();
    } catch {
      expired = true;
      diagnostic("app:shutdown-failed");
      finish(1);
      return;
    }
    void Promise.resolve()
      .then(cleanup)
      .then(
        () => {
          if (expired) return;
          finished = true;
          // app.exit also bypasses any remaining beforeunload / will-quit veto.
          finish(0);
        },
        () => {
          if (expired) return;
          expired = true;
          diagnostic("app:shutdown-failed");
          finish(1);
        }
      );
  };
  return {
    start,
    active: () => active,
    finished: () => finished
  };
}
module.exports = { createShutdown };

import type { UpdateState } from "./update-state-contract";

// Keep the renderer's polling predicate independent of the manifest parser.
export const updateRunning = (state: UpdateState | null) =>
  Boolean(
    state && ["checking", "openingBrowser", "downloading", "verifying", "savingArchive"].includes(state.phase)
  );

import { createSignal, onCleanup } from "solid-js";
import type { ProfileBridge, ProfileErrorCode } from "../../../shared/application/profile-bridge";
import {
  calculatorDraftRecordSchema,
  type CalculatorDraftRecord
} from "../../../shared/application/calculator-state-contract";
import type { CalculatorDraft } from "./model";
import { ApplicationError, unwrap } from "../operation";

export const draftRecord = (draft: CalculatorDraft, dirty: boolean): CalculatorDraftRecord =>
  calculatorDraftRecordSchema.parse({
    version: 1,
    dirty,
    draft: {
      ...draft,
      steepDays: Number.isNaN(draft.steepDays) ? null : draft.steepDays,
      startSteeping: false,
      input: {
        ...Object.fromEntries(
          Object.entries(draft.input).map(([key, value]) => [key, Number.isNaN(value) ? null : value])
        ),
        addToPremixStock: false
      },
      lines: draft.lines.map((line) => ({
        ...line,
        percent: Number.isNaN(line.percent) ? null : line.percent
      }))
    }
  });

export function createDraftPersistence(
  bridge: Pick<ProfileBridge, "getCalculatorDraft" | "saveCalculatorDraft">
) {
  const [ready, setReady] = createSignal(false);
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal<ProfileErrorCode | null>(null);
  let queued: CalculatorDraftRecord | null = null;
  let running: Promise<void> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  let invalid = false;

  const flush = (): Promise<void> => {
    clearTimeout(timer);
    if (running) return running;
    if (disposed || !ready() || invalid) return Promise.resolve();
    setError(null);
    running = (async () => {
      while (queued && !disposed) {
        const current = queued;
        try {
          await unwrap(bridge.saveCalculatorDraft(current));
        } catch (caught) {
          if (!disposed)
            setError(caught instanceof ApplicationError ? caught.code : "PROFILE_OPERATION_FAILED");
          return;
        }
        if (queued === current) queued = null;
      }
      if (!disposed && !invalid) setPending(false);
    })().finally(() => {
      running = null;
    });
    return running;
  };

  onCleanup(() => {
    disposed = true;
    clearTimeout(timer);
  });

  return {
    ready,
    pending,
    error,
    flush,
    load: async () => {
      const record = await unwrap(bridge.getCalculatorDraft());
      if (!disposed) setReady(true);
      return record;
    },
    update: (draft: CalculatorDraft, dirty: boolean) => {
      if (!ready() || disposed) return;
      clearTimeout(timer);
      setPending(true);
      try {
        queued = draftRecord(draft, dirty);
        invalid = false;
        setError(null);
        timer = setTimeout(() => void flush(), 200);
      } catch {
        queued = null;
        invalid = true;
        setError("INVALID_INPUT");
      }
    }
  };
}

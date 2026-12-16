import { createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import type { ProfileBridge, ProfileErrorCode } from "../../../shared/application/profile-bridge";
import type { PremixCommit, PremixContext } from "../../../shared/application/premix-contract";
import type { PremixMixCommand, PremixMixPreview } from "../../../shared/types";
import { isUncertainErrorCode, ApplicationError, unwrap } from "../operation";
import { unavailablePremixSources } from "../../../shared/application/premix-sources";
import { editPremixDraft, newPremixDraft, packageTarget, premixCommand, type PremixDraft } from "./model";

const codeOf = (error: unknown): ProfileErrorCode =>
  error instanceof ApplicationError ? error.code : "PROFILE_OPERATION_FAILED";

export function createPremixMixStore(bridge: ProfileBridge, recipeId: string) {
  const [context, setContext] = createSignal<PremixContext | null>(null);
  const [draft, setDraft] = createSignal<PremixDraft | null>(null);
  const [baseline, setBaseline] = createSignal("");
  const [loading, setLoading] = createSignal(false);
  const [mixing, setMixing] = createSignal(false);
  const [previewing, setPreviewing] = createSignal(false);
  const [preview, setPreview] = createSignal<{ signature: string; value: PremixMixPreview } | null>(null);
  const [lastPreview, setLastPreview] = createSignal<PremixMixPreview | null>(null);
  const [error, setError] = createSignal<ProfileErrorCode | null>(null);
  const [needsRefresh, setNeedsRefresh] = createSignal(false);
  const [committed, setCommitted] = createSignal(false);
  const [retry, setRetry] = createSignal<PremixCommit | null>(null);
  let generation = 0;
  let disposed = false;
  const command = createMemo(
    () => (draft() && context() ? premixCommand(draft()!, context()!) : null),
    undefined,
    { equals: (previous, next) => JSON.stringify(previous) === JSON.stringify(next) }
  );
  const output = createMemo(() => (draft() && context() ? packageTarget(draft()!, context()!) : null));
  const unavailableSources = createMemo(() =>
    command() && context()
      ? unavailablePremixSources(command()!, Object.values(context()!.setup.options).flat())
      : []
  );
  const busy = () => loading() || mixing();
  const signature = () => JSON.stringify(command());
  const canMix = () =>
    !busy() &&
    !committed() &&
    (!!retry() ||
      (!needsRefresh() &&
        !context()?.stockIssue &&
        unavailableSources().length === 0 &&
        !previewing() &&
        !!command() &&
        preview()?.signature === signature() &&
        preview()?.value.canCommit === true &&
        (!context()?.packageManagementEnabled || !!output())));
  const dirty = () => !committed() && (!!retry() || (!!draft() && JSON.stringify(draft()) !== baseline()));

  const loadContext = async () => {
    const next = await unwrap(bridge.getPremixContext({ id: recipeId }));
    if (disposed) return;
    setContext(next);
    if (!draft()) {
      const initial = newPremixDraft(next, `liquid-pkg:${crypto.randomUUID()}`);
      setDraft(initial);
      setBaseline(JSON.stringify(initial));
    }
  };
  const refresh = async () => {
    if (busy() || committed() || retry() || disposed) return;
    setLoading(true);
    setError(null);
    try {
      await loadContext();
      if (!disposed) setNeedsRefresh(false);
    } catch (caught) {
      if (!disposed) {
        setError(codeOf(caught));
        setNeedsRefresh(true);
      }
    } finally {
      if (!disposed) setLoading(false);
    }
  };
  const requestPreview = async (next: PremixMixCommand, current: number) => {
    try {
      const value = await unwrap(bridge.previewPremixMix(next));
      if (!disposed && generation === current) {
        setLastPreview(value);
        setPreview({ signature: JSON.stringify(next), value });
      }
    } catch (caught) {
      if (!disposed && generation === current) {
        setError(codeOf(caught));
        setPreview(null);
      }
    } finally {
      if (!disposed && generation === current) setPreviewing(false);
    }
  };
  createEffect(() => {
    const next = command();
    const stockIssue = context()?.stockIssue;
    const paused = busy() || committed() || needsRefresh() || !!retry() || !!stockIssue;
    const current = ++generation;
    setPreviewing(false);
    if (stockIssue) setPreview(null);
    if (paused || !next) return;
    setPreviewing(true);
    const timer = setTimeout(() => void requestPreview(next, current), 160);
    onCleanup(() => clearTimeout(timer));
  });
  onCleanup(() => {
    disposed = true;
    generation++;
  });

  return {
    context,
    stockIssue: () => context()?.stockIssue ?? null,
    draft,
    command,
    output,
    busy,
    loading,
    mixing,
    previewing,
    error,
    canMix,
    unavailableSources,
    dirty,
    retryPending: () => !!retry(),
    preview: () => (command() && preview()?.signature === signature() ? preview()!.value : null),
    displayPreview: () =>
      command() && !context()?.stockIssue
        ? preview()?.signature === signature()
          ? preview()!.value
          : busy() || previewing()
            ? lastPreview()
            : null
        : null,
    refresh,
    update: (patch: Partial<PremixDraft>) => {
      if (busy() || committed() || retry() || !draft()) return;
      setDraft(editPremixDraft(draft()!, patch));
      if (!needsRefresh()) setError(null);
    },
    mix: async () => {
      if (!canMix() || disposed) return;
      const attempt: PremixCommit = retry() ?? {
        ...command()!,
        operationId: crypto.randomUUID(),
        previewToken: preview()!.value.previewToken,
        outputPackage: output()
      };
      setMixing(true);
      setError(null);
      try {
        const result = await unwrap(bridge.commitPremixMix(attempt));
        if (disposed) return;
        setCommitted(true);
        setRetry(null);
        return result;
      } catch (caught) {
        if (disposed) return;
        const code = codeOf(caught);
        setError(code);
        if (isUncertainErrorCode(code)) setRetry(attempt);
        else {
          setRetry(null);
          setNeedsRefresh(true);
        }
      } finally {
        if (!disposed) setMixing(false);
      }
    }
  };
}
export type PremixMixStore = ReturnType<typeof createPremixMixStore>;

import { createMemo, createSignal, onCleanup } from "solid-js";
import type { ProfileBridge, ProfileErrorCode } from "../../../shared/application/profile-bridge";
import {
  recipeRemixCommandSchema,
  recipeRemixPreviewInputSchema,
  type RecipeRemixCommand,
  type RecipeRemixPreview
} from "../../../shared/application/recipe-remix-contract";
import type { OutputPackageContext } from "../../../shared/application/output-package-contract";
import type { PremixMixSetup } from "../../../shared/types";
import { isUncertainErrorCode, ApplicationError, unwrap } from "../operation";
import { inputNumber, newOutputDraft, outputTarget } from "./output-model";
import { editMixDraft, mixDraftSources, newMixDraft, type MixDraft } from "./mix-draft";

export type ProductionSource = { kind: "recipe"; id: string };
type Context = {
  name: string;
  revision: number;
  automation: boolean;
  options: PremixMixSetup["options"];
  output: OutputPackageContext;
};
type Draft = MixDraft & { fromStock: boolean; startSteeping: boolean };
const codeOf = (error: unknown): ProfileErrorCode =>
  error instanceof ApplicationError ? error.code : "PROFILE_OPERATION_FAILED";

export function createProductionStore(bridge: ProfileBridge, source: ProductionSource) {
  const [context, setContext] = createSignal<Context | null>(null);
  const [draft, setDraft] = createSignal<Draft | null>(null);
  const [baseline, setBaseline] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<ProfileErrorCode | null>(null);
  const [completed, setCompleted] = createSignal(false);
  const [needsRefresh, setNeedsRefresh] = createSignal(false);
  const [retry, setRetry] = createSignal<RecipeRemixCommand | null>(null);
  const [preview, setPreview] = createSignal<RecipeRemixPreview | null>(null);
  const [previewing, setPreviewing] = createSignal(false);
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  onCleanup(() => {
    disposed = true;
    ++generation;
    clearTimeout(timer);
  });
  const amount = () => Number(inputNumber(draft()?.targetMl ?? "").toFixed(3));
  const output = createMemo(() =>
    context() && draft() ? outputTarget(draft()!.output, context()!.output, amount()) : null
  );
  const calculation = createMemo(
    () => {
      const active = context();
      const values = draft();
      if (!active || !values) return null;
      const parsed = recipeRemixPreviewInputSchema.safeParse({
        recipeId: source.id,
        expectedRevision: active.revision,
        amountMl: amount(),
        fromStock: active.automation || values.fromStock,
        sources: mixDraftSources(values)
      });
      return parsed.success ? parsed.data : null;
    },
    undefined,
    { equals: (previous, next) => JSON.stringify(previous) === JSON.stringify(next) }
  );
  const currentPreview = () => (previewing() ? null : preview());
  const valid = () => Boolean(currentPreview()?.canCommit && (!context()?.output.enabled || output()));
  const buildRequest = (operationId: string): RecipeRemixCommand | null => {
    const plan = calculation();
    const values = draft();
    if (!plan || !values || !valid()) return null;
    const parsed = recipeRemixCommandSchema.safeParse({
      ...plan,
      operationId,
      startSteeping: plan.fromStock || values.startSteeping,
      outputPackage: output(),
      previewToken: currentPreview()!.previewToken
    });
    return parsed.success ? parsed.data : null;
  };

  const updatePreview = async (debounce = false) => {
    const request = calculation();
    const current = ++generation;
    clearTimeout(timer);
    setPreviewing(Boolean(request));
    if (!request) {
      setPreview(null);
      return;
    }
    const read = async () => {
      try {
        const result = await unwrap(bridge.previewRecipeRemix(request));
        if (generation === current) setPreview(result);
      } catch (caught) {
        if (generation === current) {
          setPreview(null);
          const code = codeOf(caught);
          setError(code);
          setNeedsRefresh(code === "RECIPE_REMIX_CHANGED");
        }
      } finally {
        if (generation === current) setPreviewing(false);
      }
    };
    if (debounce) timer = setTimeout(() => void read(), 160);
    else await read();
  };
  const loadContext = async () => {
    const value = await unwrap(bridge.getRecipeRemixContext({ id: source.id }));
    if (disposed) return;
    const recipe = value.detail.recipe;
    setContext({
      name: recipe.name,
      revision: recipe.row_revision ?? 0,
      automation: value.inventoryAutomationEnabled,
      options: value.options,
      output: value.output
    });
    if (!draft()) {
      const initial = {
        ...newMixDraft(
          recipe.target_ml,
          value.sources,
          newOutputDraft(recipe.target_ml, crypto.randomUUID(), recipe.name)
        ),
        fromStock: value.inventoryAutomationEnabled,
        startSteeping: true
      };
      setDraft(initial);
      setBaseline(JSON.stringify(initial));
    }
    setNeedsRefresh(false);
    await updatePreview();
  };
  const refresh = async () => {
    if (disposed || busy() || completed() || retry()) return;
    ++generation;
    clearTimeout(timer);
    setPreviewing(false);
    setBusy(true);
    setError(null);
    try {
      await loadContext();
    } catch (cause) {
      if (!disposed) {
        setError(codeOf(cause));
        setNeedsRefresh(true);
      }
    } finally {
      if (!disposed) setBusy(false);
    }
  };
  const canSubmit = () => !busy() && !completed() && (!!retry() || (!needsRefresh() && valid()));
  const submit = async () => {
    if (disposed || !canSubmit()) return;
    const request = retry() ?? buildRequest(crypto.randomUUID());
    if (!request) return;
    setBusy(true);
    setError(null);
    setRetry(request);
    try {
      const result = await unwrap(bridge.commitRecipeRemix(request));
      if (disposed) return;
      setCompleted(true);
      setRetry(null);
      return result;
    } catch (cause) {
      if (disposed) return;
      const code = codeOf(cause);
      setError(code);
      if (!isUncertainErrorCode(code)) {
        setRetry(null);
        setNeedsRefresh(true);
      }
    } finally {
      if (!disposed) setBusy(false);
    }
  };
  return {
    context,
    draft,
    amount,
    output,
    calculation,
    preview: currentPreview,
    displayPreview: preview,
    previewing,
    busy,
    error,
    completed,
    needsRefresh,
    retryPending: () => !!retry(),
    locked: () => busy() || !!retry(),
    dirty: () => !completed() && (!!retry() || (!!draft() && JSON.stringify(draft()) !== baseline())),
    canSubmit,
    update: (patch: Partial<Draft>) => {
      if (disposed || busy() || completed() || retry() || !draft()) return;
      const previous = calculation();
      setDraft(editMixDraft(draft()!, patch));
      if (!needsRefresh() && calculation() !== previous) {
        setError(null);
        void updatePreview(true);
      }
    },
    refresh,
    submit
  };
}

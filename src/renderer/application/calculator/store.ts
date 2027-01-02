import { createLibraryList } from "./library-list";
import { createCatalogStore } from "../catalog/store";
import { catalogEntryId, type CatalogRow } from "../../../shared/application/catalog-contract";
import { ownedPlannedFlavor, type PlannedFlavor } from "../../../shared/application/planned-flavor";
import { createRecipeCostIndex } from "./recipe-cost-index";
import { ingredientKindsFor } from "./ingredient-selection";
import { calculationFromDraft } from "./command";
import { baseSelectionKeys, calculatorIssues, calculatorTablePreview, rowTarget } from "./feedback";
import { calculationCost } from "./cost";
import { createDraftPersistence } from "./persistence";
import {
  defaultCalculatorDefaults,
  type CalculatorDefaults
} from "../../../shared/application/calculator-state-contract";
import { batch, createMemo, createSignal, onCleanup, untrack } from "solid-js";
import type { IngredientRow, RecipeDetail } from "../../../shared/types";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type {
  CalculationSave,
  CalculationSaved,
  CalculatorContext
} from "../../../shared/application/calculator-contract";
import { calculationSaveSchema } from "../../../shared/application/calculator-contract";
import { ApplicationError, createOperation, isUncertainErrorCode, unwrap } from "../operation";
import { newOutputDraft, outputTarget } from "../production/output-model";
import {
  calculationFor,
  calculationRows,
  calculationShortages,
  draftFromRecipe,
  newCalculatorDraft,
  type CalculatorDraft,
  type CalculationRow
} from "./model";

type LibraryPage = "recipes" | "premixes" | "liquids";

export function createCalculatorStore(
  bridge: ProfileBridge,
  ingredients: () => readonly IngredientRow[],
  refreshIngredients: () => Promise<unknown>,
  refreshShopping: () => Promise<void> = async () => {}
) {
  const catalog = createCatalogStore(bridge, refreshShopping);
  const persistence = createDraftPersistence(bridge);
  const [defaults, setDefaults] = createSignal(defaultCalculatorDefaults());
  const [defaultsReady, setDefaultsReady] = createSignal(false);
  const [draft, setDraft] = createSignal(newCalculatorDraft());
  const [baseline, setBaseline] = createSignal(untrack(() => JSON.stringify(draft())));
  const [context, setContext] = createSignal<CalculatorContext | null>(null);
  const recipeList = createLibraryList(() => unwrap(bridge.listRecipes()));
  const liquidList = createLibraryList(() => unwrap(bridge.listLiquids()));
  const { rows: recipes, setRows: setRecipes } = recipeList;
  const { rows: liquids, setRows: setLiquids } = liquidList;
  const listFor = (page?: LibraryPage) => (page === "liquids" ? liquidList : recipeList);
  let disposed = false;
  let contextGeneration = 0;
  let defaultsGeneration = 0;
  onCleanup(() => {
    disposed = true;
  });
  const updateRecipeCosts = createRecipeCostIndex();
  const recipeCosts = createMemo(
    () => updateRecipeCosts(recipes(), Object.fromEntries(ingredients().map((row) => [row.id, row]))),
    undefined,
    { equals: false }
  );
  const [outputLocation, setOutputLocation] = createSignal({ containerId: "", position: "" });
  const [retryPending, setRetryPending] = createSignal(false);
  const [attempted, setAttempted] = createSignal(false);
  const [nameValidationDismissed, setNameValidationDismissed] = createSignal(false);
  const [saved, setSaved] = createSignal(false);
  const [compositionChanged, setCompositionChanged] = createSignal(false);
  const [confirmReplace, setConfirmReplace] = createSignal<RecipeDetail | "reset" | null>(null);
  const operation = createOperation();
  const result = createMemo(() => calculationFor(draft(), ingredients()));
  const rows = createMemo(() => calculationRows(draft(), ingredients(), result()));
  const issues = createMemo(() => calculatorIssues(draft(), rows(), ingredients(), result(), attempted()));
  const visibleIssues = createMemo(() =>
    nameValidationDismissed() ? issues().filter((issue) => issue.id !== "name") : issues()
  );
  const preview = createMemo(() =>
    calculatorTablePreview(draft(), ingredients(), result(), rows(), issues())
  );
  const cost = createMemo(() => {
    const table = preview();
    const priced = table.omitted.size
      ? table.rows.filter((row) => !table.omitted.has(rowTarget(row)))
      : table.rows;
    const estimate = calculationCost(priced, ingredients());
    return table.omitted.size || table.result.status !== "valid"
      ? { ...estimate, complete: false }
      : estimate;
  });
  const shortages = createMemo(() =>
    draft().input.addToPremixStock ? calculationShortages(draft(), ingredients(), rows()) : []
  );
  let retry: { signature: string; command: CalculationSave } | null = null;
  const editingLocked = () => !persistence.ready() || operation.busy() || retryPending() || catalog.blocked();
  const planning = createMemo(() => draft().lines.some((line) => line.planned));
  const producing = () =>
    Boolean(
      draft().input.addToPremixStock ||
      (!context()?.inventoryAutomationEnabled && !draft().input.isPreMix && draft().startSteeping)
    );
  const dirty = () =>
    retryPending() || JSON.stringify(draft()) !== baseline() || !!outputLocation().containerId;
  const setCleanDraft = (next: CalculatorDraft) => {
    setDraft(next);
    setBaseline(JSON.stringify(next));
  };
  const applyDefaults = (next: CalculatorDefaults) => {
    if (disposed) return;
    const changed = JSON.stringify(defaults()) !== JSON.stringify(next);
    batch(() => {
      setDefaults(next);
      setDefaultsReady(true);
      if (!changed || editingLocked() || confirmReplace() || draft().source || dirty()) return;
      const fresh = newCalculatorDraft(next, draft().lines);
      setCleanDraft(fresh);
      if (persistence.pending() && !persistence.error()) persistence.update(fresh, false);
    });
  };
  const refreshDefaults = async () => {
    const generation = ++defaultsGeneration;
    const next = await unwrap(bridge.getCalculatorDefaults());
    if (generation === defaultsGeneration) applyDefaults(next);
  };
  const update = (next: CalculatorDraft) => {
    if (editingLocked()) return;
    catalog.clearResult();
    setDraft(next);
    persistence.update(next, dirty());
    setSaved(false);
    operation.clearError();
  };
  const installDraft = (next: CalculatorDraft) => {
    catalog.clearResult();
    setCompositionChanged(false);
    setCleanDraft(next);
    persistence.update(next, false);
    setAttempted(false);
    setNameValidationDismissed(false);
    setSaved(false);
    retry = null;
    setRetryPending(false);
    setOutputLocation({ containerId: "", position: "" });
  };
  const refreshContext = async () => {
    const generation = ++contextGeneration;
    const next = await unwrap(bridge.getCalculatorContext());
    if (!disposed && generation === contextGeneration) setContext(next);
  };
  const refreshLists = async () => {
    if (disposed) return;
    await Promise.all([recipeList.refreshIfRequested(), liquidList.refreshIfRequested(), refreshContext()]);
  };
  const prepareSave = () => {
    if (retryPending() && retry) return retry.command;
    if (compositionChanged()) throw new ApplicationError("RECIPE_COMPOSITION_CHANGED");
    setAttempted(true);
    setNameValidationDismissed(false);
    setSaved(false);
    const current = draft();
    if (
      !context() ||
      issues().length > 0 ||
      shortages().length > 0 ||
      (current.input.nicBaseOnlyMode && !current.input.selectedNicIngredientId)
    )
      throw new ApplicationError("INVALID_INPUT");
    const signature = JSON.stringify([current, outputLocation()]);
    if (!retry || retry.signature !== signature) {
      let outputPackage = null;
      if (producing() && context()!.recipePackageManagementEnabled) {
        const amount = current.input.isPreMix ? result().totals.sumMl : current.input.totalMl;
        outputPackage = outputTarget(
          {
            ...newOutputDraft(amount, crypto.randomUUID(), current.name),
            ...outputLocation()
          },
          { enabled: true, inventoryKind: current.input.isPreMix ? "primary" : "finished", containers: [] },
          amount
        );
        if (!outputPackage) throw new ApplicationError("INVALID_INPUT");
      }
      retry = {
        signature,
        command: calculationSaveSchema.parse({
          operationId: crypto.randomUUID(),
          ...calculationFromDraft(current, ingredients(), `recipe:${crypto.randomUUID()}`),
          ...(current.input.isPreMix ? { intent: "produce-premix" } : {}),
          fromStock: Boolean(current.input.addToPremixStock),
          startSteeping: current.startSteeping,
          outputPackage
        })
      };
    }

    return retry!.command;
  };
  const acceptSaved = (response: CalculationSaved) => {
    const previous = [...draft().lines];
    const next = draftFromRecipe(response.detail, ingredients());
    next.lines = next.lines.map((line) => {
      const index = previous.findIndex((entry) => entry.aromaId === line.aromaId);
      return index < 0 ? line : { ...line, id: previous.splice(index, 1)[0]!.id };
    });
    batch(() => {
      installDraft(next);
      setSaved(true);
    });
  };
  const invalidateComposition = () => {
    retry = null;
    setCompositionChanged(true);
  };
  return {
    catalog,
    planning,
    invalidateComposition,
    persistence,
    defaults,
    defaultsReady,
    refreshDefaults,
    setDefaults: (next: CalculatorDefaults) => {
      defaultsGeneration++;
      applyDefaults(next);
    },
    retryPending,
    producing,
    outputLocation,
    updateOutputLocation: (next: ReturnType<typeof outputLocation>) => {
      if (editingLocked() || !context()?.recipePackageManagementEnabled) return;
      setOutputLocation(next);
      setSaved(false);
      operation.clearError();
    },
    acceptSaved,
    editingLocked,
    draft,
    update,
    context,
    recipes,
    listsReady: (page?: LibraryPage) => listFor(page).ready(),
    listsLoading: (page?: LibraryPage) => listFor(page).loading(),
    listsError: (page?: LibraryPage) => listFor(page).error(),
    ensureLists: (page?: LibraryPage) =>
      listFor(page)
        .ensure()
        .catch(() => {}),
    recipeCosts,
    liquids,
    dirty,
    result,
    rows,
    preview,
    issues,
    visibleIssues,
    dismissNameValidation: () => {
      if (!editingLocked() && issues().some((issue) => issue.id === "name")) setNameValidationDismissed(true);
    },
    cost,
    refreshStock: () =>
      operation.runAction(async () => {
        await Promise.all([refreshLists(), refreshIngredients()]);
        setCompositionChanged(false);
      }),
    shortages,
    attempted,
    saved,
    confirmReplace,
    pickCatalog: (row: CalculationRow, entry: CatalogRow) => {
      const current = draft();
      const line = current.lines.find((candidate) => candidate.id === row.id);
      if (
        editingLocked() ||
        confirmReplace() ||
        current.input.isPreMix ||
        row.base ||
        !line ||
        line.kind !== row.kind ||
        line.aromaId !== row.ingredientId ||
        !ingredientKindsFor(row, current.input).includes("Flavor")
      )
        return;
      const { flavorId, revision, manufacturer, name } = entry;
      const plan: PlannedFlavor = { flavorId, revision, manufacturer, name };
      const owned = ownedPlannedFlavor(plan, ingredients());
      if (entry.owned && !owned) {
        void operation.runAction(async () => {
          throw new ApplicationError("CATALOG_AMBIGUOUS");
        });
        return;
      }
      update({
        ...current,
        startSteeping: owned ? current.startSteeping : false,
        input: owned ? current.input : { ...current.input, addToPremixStock: false },
        lines: current.lines.map((item) =>
          item.id === line.id
            ? {
                ...item,
                aromaId: owned?.id ?? catalogEntryId(plan),
                kind: "Flavor",
                planned: owned ? undefined : plan
              }
            : item
        )
      });
    },
    addPlanned: (id: string) => {
      const plan = draft().lines.find((line) => line.id === id)?.planned;
      if (editingLocked() || confirmReplace() || !plan) return;
      setSaved(false);
      return catalog.addPlanned(plan);
    },
    pick: (row: CalculationRow, choice: IngredientRow | null) => {
      const active = rows().find((candidate) => candidate.id === row.id);
      const ingredient = choice ? ingredients().find((candidate) => candidate.id === choice.id) : null;
      const current = draft();
      if (
        editingLocked() ||
        confirmReplace() ||
        !active ||
        active.kind !== row.kind ||
        active.base !== row.base ||
        (choice &&
          (!ingredient ||
            ingredient.kind !== choice.kind ||
            !ingredientKindsFor(active, current.input).includes(ingredient.kind)))
      )
        return;
      if (row.base) {
        update({
          ...current,
          input: {
            ...current.input,
            [baseSelectionKeys[row.base]]: ingredient?.id,
            ...(row.base === "nic" && ingredient
              ? {
                  nicBaseCarrier: ingredient.carrier,
                  nicBaseDensity: ingredient.density_g_ml,
                  nicBaseStrength: ingredient.nic_strength_mg_ml ?? 0,
                  nicPgPct: ingredient.pg_pct,
                  nicVgPct: ingredient.vg_pct
                }
              : {})
          }
        });
      } else
        update({
          ...current,
          lines: current.lines.map((line) =>
            line.id === row.id
              ? {
                  ...line,
                  aromaId: ingredient?.id ?? "",
                  kind: ingredient?.kind ?? line.kind,
                  planned: undefined
                }
              : line
          )
        });
    },
    busy: () => operation.busy() || catalog.busy(),
    error: (page?: LibraryPage) =>
      operation.error() ??
      listFor(page).error() ??
      (compositionChanged() ? "RECIPE_COMPOSITION_CHANGED" : null),
    load: () =>
      operation.runAction(async () => {
        await refreshContext();
        if (disposed) return;
        if (!persistence.ready()) {
          await refreshDefaults();
          await persistence.load();
          if (disposed) return;
          setCleanDraft(newCalculatorDraft(defaults()));
        }
        await Promise.all([recipeList.retryIfRequested(), liquidList.retryIfRequested()]);
      }),
    refreshLists,
    rate: (ids: string[], rating: number) =>
      operation.runAction(async () => {
        await unwrap(bridge.rateRecipes({ ids, rating }));
        await recipeList.refreshIfRequested();
      }),
    rename: async (id: string, name: string, liquid: boolean) => {
      let success = false;
      await operation.runAction(async () => {
        if (liquid) {
          const row = liquids().find((entry) => entry.id === id);
          if (!row) return;
          const saved = await unwrap(
            bridge.editLiquid({ id, expectedRevision: row.row_revision, patch: { name } })
          );
          setLiquids((previous) =>
            previous.map((entry) => (entry.id === id ? { ...entry, ...saved } : entry))
          );
        } else {
          const row = recipes().find((entry) => entry.id === id);
          if (!row || row.row_revision === undefined) return;
          const saved = await unwrap(bridge.renameRecipe({ id, name, expectedRevision: row.row_revision }));
          setRecipes((previous) => previous.map((entry) => (entry.id === id ? saved : entry)));
        }
        success = true;
        await (liquid ? liquidList : recipeList).refreshIfRequested();
      });
      return success;
    },
    open: (id: string) =>
      operation.runAction(async () => {
        if (retryPending() || !persistence.ready() || confirmReplace()) return;
        const detail = await unwrap(bridge.getRecipe({ id }));
        if (!detail || detail.recipe.is_premix) throw new ApplicationError("INVALID_INPUT");
        if (dirty()) setConfirmReplace(detail);
        else installDraft(draftFromRecipe(detail, ingredients()));
      }),
    reset: () => {
      if (editingLocked()) return;
      if (dirty()) setConfirmReplace("reset");
      else installDraft(newCalculatorDraft(defaults()));
    },
    cancelReplace: () => setConfirmReplace(null),
    replace: () => {
      const pending = confirmReplace();
      if (pending && !operation.busy()) {
        installDraft(
          pending === "reset" ? newCalculatorDraft(defaults()) : draftFromRecipe(pending, ingredients())
        );
        setConfirmReplace(null);
      }
    },
    save: (onSaved?: () => void) =>
      operation.runAction(async () => {
        if (!persistence.ready()) return;
        const command = prepareSave();
        let response: CalculationSaved;
        try {
          response = await unwrap(bridge.saveCalculation(command));
        } catch (cause) {
          const code = cause instanceof ApplicationError ? cause.code : "PROFILE_OPERATION_FAILED";
          setRetryPending(isUncertainErrorCode(code));
          if (!retryPending()) retry = null;
          if (cause instanceof ApplicationError && cause.code === "RECIPE_COMPOSITION_CHANGED")
            invalidateComposition();
          throw cause;
        }
        acceptSaved(response);
        onSaved?.();
        await Promise.all([refreshLists(), refreshIngredients()]);
      })
  };
}
export type CalculatorStore = ReturnType<typeof createCalculatorStore>;

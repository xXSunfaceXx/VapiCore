import { createSignal, Match, Show, Switch } from "solid-js";
import type { ProfileBridge } from "../../shared/application/profile-bridge";
import { statisticsPreferences } from "../../shared/application/statistics-contract";
import { Drawer } from "../components/Drawer";
import type { ViewLoadState } from "../components/DeferredView";
import { DRAWER_DEFAULT_WIDTH } from "../drawer-sizing";
import type { createDrawerState } from "../drawer-state";
import type { LabelKey } from "../labels";
import type { AromaMapStore } from "./aroma-map/store";
import type { AromaMapText } from "./aroma-map/text";
import type { CalculatorStore } from "./calculator/store";
import { CalculatorNotesPanel } from "./calculator/CalculatorNotesPanel";
import type { CatalogStore } from "./catalog/store";
import type { IngredientStore } from "./ingredients/store";
import type { createPreferences } from "./preferences";
import type { StatisticsStore } from "./statistics/store";
import { statisticsText } from "./statistics/text";
import type { WorkflowText } from "./text";
import type { createWorkspaceDataRefresh } from "./workspace-data-refresh";
import type { WorkspacePanel as Panel } from "./workspace-panel";
import { ViewLoadStatus } from "./ViewLoadStatus";
import type { LabelEntry } from "./labels/entry";
import { hasDrawerFooter, WorkspaceDrawerFooter } from "./WorkspaceDrawerFooter";
import { workspaceDrawerTitle } from "./workspace-drawer-title";
import {
  DeferredIntakePanel,
  DeferredCatalogPanel,
  DeferredShoppingMissingPanel,
  DeferredPackagePanel,
  DeferredMetadataPanel,
  DeferredExchangePanel,
  DeferredProductionPanel,
  DeferredPremixMixPanel,
  DeferredAtfUsagePanel,
  DeferredShoppingDetailsPanel,
  DeferredLiquidDetailsPanel,
  DeferredRecipeDetails,
  DeferredIngredientEditor,
  DeferredAromaMapDetails,
  DeferredAromaMapCategories,
  DeferredAromaMapCombination,
  DeferredAromaMapExclusions,
  DeferredStatisticsFilters,
  DeferredManufacturerPanel,
  DeferredCategoryPanel
} from "./deferred-views";

function selectPanel<K extends Panel["kind"]>(panel: Panel, kind: K) {
  const matches = (entry: Panel): entry is Extract<Panel, { kind: K }> => entry.kind === kind;
  return matches(panel) ? panel : null;
}

export function WorkspaceDrawer(props: {
  drawer: ReturnType<typeof createDrawerState<Panel>>;
  bridge: ProfileBridge;
  availableWidth: number;
  mount: () => HTMLDivElement;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  preferences: ReturnType<typeof createPreferences>;
  store: IngredientStore;
  calculator: CalculatorStore;
  catalog: CatalogStore;
  aromaMap: AromaMapStore;
  mapText: AromaMapText;
  mapEnabled: boolean;
  statistics: StatisticsStore;
  critical: boolean;
  busy: boolean;
  maintenanceHeld: boolean;
  navigationBlocked: boolean;
  onBusy: (busy: boolean) => void;
  onDiscardBlocked: (blocked: boolean) => void;
  onDiscard: () => void;
  onKeep: () => void;
  onClose: () => void;
  onOpen: (panel: Panel) => void;
  onOpenRecipe: (id: string) => void;
  onLabel: (entry: LabelEntry) => void;
  onTemplates: () => void;
  onMix: (panel: Extract<Panel, { kind: "production" | "premix-mix" }>, amount: number) => void;
  refreshAfter: ReturnType<typeof createWorkspaceDataRefresh>["refreshAfter"];
}) {
  const [exchangeReady, setExchangeReady] = createSignal(false);
  const [shoppingDetailsReady, setShoppingDetailsReady] = createSignal(false);
  const [shoppingMissingReady, setShoppingMissingReady] = createSignal(false);
  const [liquidReady, setLiquidReady] = createSignal(false);
  const [liquidHtmlMode, setLiquidHtmlMode] = createSignal(false);
  const [mixReady, setMixReady] = createSignal(false);
  const [intakePackages, setIntakePackages] = createSignal(false);
  const [intakeReady, setIntakeReady] = createSignal(false);
  const [metadataReady, setMetadataReady] = createSignal(false);
  const [width, setWidth] = createSignal(DRAWER_DEFAULT_WIDTH);
  const language = () => props.preferences.value().language;
  const drawerLoadStatus = (state: ViewLoadState) => (
    <ViewLoadStatus state={state} text={props.workflow} source="drawer-view-load" />
  );
  const drawerSizeKey = () => {
    const panel = props.drawer.current();
    return panel?.kind === "settings-list" ? "settings-" + panel.page : panel?.kind;
  };
  return (
    <Show when={props.drawer.current()}>
      {(panel) => (
        <Drawer
          autoFit
          sizeKey={drawerSizeKey()}
          titleIcon={
            panel().kind === "settings-list" ? (
              <img
                class="drawer-title-icon"
                src={`${import.meta.env.BASE_URL}ui-icons/navigation/Einstellungen.svg`}
                width="26"
                height="26"
                alt=""
                aria-hidden="true"
              />
            ) : undefined
          }
          contained={
            panel().kind === "calculator-notes" ||
            (panel().kind === "liquid-details" && liquidHtmlMode()) ||
            panel().kind === "catalog" ||
            panel().kind === "settings-list" ||
            panel().kind === "aroma-map-exclusions" ||
            panel().kind === "aroma-map-combination" ||
            panel().kind === "aroma-map-categories"
          }
          title={workspaceDrawerTitle(panel(), {
            language: language(),
            text: props.text,
            workflow: props.workflow,
            mapText: props.mapText,
            liquidHtmlMode: liquidHtmlMode(),
            packageManagementEnabled: props.store.context()?.packageManagementEnabled ?? false
          })}
          width={width()}
          availableWidth={props.availableWidth}
          onWidth={setWidth}
          onClose={props.onClose}
          confirmDiscard={props.drawer.pending() !== null}
          onDiscard={props.onDiscard}
          onKeep={props.onKeep}
          text={props.text}
          footerVisible={hasDrawerFooter(panel(), intakePackages())}
          footer={
            <WorkspaceDrawerFooter
              panel={panel()}
              language={language()}
              text={props.text}
              workflow={props.workflow}
              onClose={props.onClose}
              onOpenRecipe={props.onOpenRecipe}
              onEdit={props.onOpen}
              navigationBlocked={props.navigationBlocked}
              critical={props.critical}
              shoppingMissingReady={shoppingMissingReady()}
              exchangeReady={exchangeReady()}
              shoppingDetailsReady={shoppingDetailsReady()}
              liquidReady={liquidReady()}
              intakePackages={intakePackages()}
              intakeReady={intakeReady()}
              metadataReady={metadataReady()}
              mixReady={mixReady()}
            />
          }
        >
          <Show when={selectPanel(panel(), "shopping-intake")} keyed>
            {(current) => (
              <DeferredIntakePanel
                loadFallback={drawerLoadStatus}
                bridge={props.bridge}
                ids={current.ids}
                language={language()}
                text={props.text}
                workflow={props.workflow}
                mount={props.mount}
                onDirty={props.drawer.setDirty}
                onBusy={props.onBusy}
                onPrepareClose={props.drawer.setPrepareClose}
                onPackageMode={setIntakePackages}
                onReady={setIntakeReady}
                onCommitted={() => props.refreshAfter("mix")}
              />
            )}
          </Show>
          <Show when={panel().kind === "catalog"}>
            <DeferredCatalogPanel
              loadFallback={drawerLoadStatus}
              store={props.catalog}
              preferences={props.preferences.value()}
              onPreferences={props.preferences.update}
              text={props.text}
              workflow={props.workflow}
              mount={props.mount}
              onBusy={props.onBusy}
            />
          </Show>
          <Show when={panel().kind === "shopping-missing"}>
            <DeferredShoppingMissingPanel
              loadFallback={drawerLoadStatus}
              bridge={props.bridge}
              preferences={props.preferences.value()}
              text={props.text}
              workflow={props.workflow}
              mount={props.mount}
              onBusy={props.onBusy}
              onReady={setShoppingMissingReady}
              onCommitted={() => props.refreshAfter("shopping")}
            />
          </Show>
          <Show when={selectPanel(panel(), "packages")} keyed>
            {(current) => (
              <DeferredPackagePanel
                loadFallback={drawerLoadStatus}
                bridge={props.bridge}
                selection={current.selection}
                language={language()}
                text={props.text}
                workflow={props.workflow}
                mount={props.mount}
                onDirty={props.drawer.setDirty}
                onBusy={props.onBusy}
                onDiscardBlocked={props.onDiscardBlocked}
                onPrepareClose={props.drawer.setPrepareClose}
                onCommitted={() => props.refreshAfter("mix")}
              />
            )}
          </Show>
          <Show when={selectPanel(panel(), "metadata")} keyed>
            {(current) => (
              <DeferredMetadataPanel
                loadFallback={drawerLoadStatus}
                mount={props.mount}
                bridge={props.bridge}
                selection={current.selection}
                action={current.action}
                language={language()}
                text={props.text}
                workflow={props.workflow}
                onDirty={props.drawer.setDirty}
                onBusy={props.onBusy}
                onDiscardBlocked={props.onDiscardBlocked}
                onReady={setMetadataReady}
                onCommitted={() => props.refreshAfter("mix")}
                onApplied={() => {
                  if (props.drawer.current() === current) props.drawer.close();
                }}
              />
            )}
          </Show>
          <Show when={selectPanel(panel(), "exchange")} keyed>
            {(current) => (
              <DeferredExchangePanel
                loadFallback={(state) => (
                  <ViewLoadStatus state={state} text={props.workflow} source="exchange-load" />
                )}
                bridge={props.bridge}
                target={current.target}
                language={language()}
                text={props.text}
                workflow={props.workflow}
                mount={props.mount}
                onBusy={props.onBusy}
                onDirty={props.drawer.setDirty}
                onReady={setExchangeReady}
                onCommitted={() => props.refreshAfter("exchange")}
                onTemplates={props.onTemplates}
              />
            )}
          </Show>
          <Show when={selectPanel(panel(), "production")} keyed>
            {(current) => (
              <DeferredProductionPanel
                loadFallback={drawerLoadStatus}
                bridge={props.bridge}
                source={current.source}
                language={language()}
                labels={props.text}
                massUnit={props.preferences.value().massUnit}
                massRounding={props.preferences.value().massRounding}
                text={props.workflow}
                onDirty={props.drawer.setDirty}
                onBusy={props.onBusy}
                onDiscardBlocked={props.onDiscardBlocked}
                onReady={setMixReady}
                onCommitted={(amount) => props.onMix(current, amount)}
              />
            )}
          </Show>
          <Show when={selectPanel(panel(), "premix-mix")} keyed>
            {(current) => (
              <DeferredPremixMixPanel
                loadFallback={drawerLoadStatus}
                bridge={props.bridge}
                massUnit={props.preferences.value().massUnit}
                massRounding={props.preferences.value().massRounding}
                recipeId={current.id}
                language={language()}
                text={props.text}
                workflow={props.workflow}
                onDirty={props.drawer.setDirty}
                onBusy={props.onBusy}
                onDiscardBlocked={props.onDiscardBlocked}
                onReady={setMixReady}
                onCommitted={(result) => props.onMix(current, result.targetMl)}
              />
            )}
          </Show>
          <Show when={selectPanel(panel(), "atf-usage")} keyed>
            {(current) => (
              <DeferredAtfUsagePanel
                loadFallback={(state) => (
                  <ViewLoadStatus state={state} text={props.workflow} source="atf-usage-load" />
                )}
                bridge={props.bridge}
                ingredientId={current.id}
                language={language()}
                onUpdated={() => void props.store.load()}
              />
            )}
          </Show>
          <Show when={selectPanel(panel(), "shopping-details")} keyed>
            {(current) => (
              <DeferredShoppingDetailsPanel
                loadFallback={drawerLoadStatus}
                language={language()}
                bridge={props.bridge}
                id={current.id}
                text={props.text}
                workflow={props.workflow}
                onDirty={props.drawer.setDirty}
                onBusy={props.onBusy}
                onReady={setShoppingDetailsReady}
                onCommitted={() => props.refreshAfter("shopping-details")}
              />
            )}
          </Show>
          <Show when={selectPanel(panel(), "liquid-details")} keyed>
            {(current) => (
              <DeferredLiquidDetailsPanel
                onLabel={props.onLabel}
                loadFallback={drawerLoadStatus}
                bridge={props.bridge}
                id={current.id}
                language={language()}
                text={props.text}
                workflow={props.workflow}
                onDirty={props.drawer.setDirty}
                onBusy={props.onBusy}
                onReady={setLiquidReady}
                onHtmlMode={setLiquidHtmlMode}
                onCommitted={props.calculator.refreshLists}
              />
            )}
          </Show>
          <Show when={selectPanel(panel(), "details")} keyed>
            {(current) => (
              <DeferredRecipeDetails
                onLabel={props.onLabel}
                loadFallback={drawerLoadStatus}
                bridge={props.bridge}
                massUnit={props.preferences.value().massUnit}
                massRounding={props.preferences.value().massRounding}
                packageManagementEnabled={props.calculator.context()?.recipePackageManagementEnabled ?? false}
                recipe={current.recipe}
                ingredients={props.store.rows()}
                text={props.text}
                workflow={props.workflow}
                language={language()}
              />
            )}
          </Show>
          <Show when={selectPanel(panel(), "ingredient")} keyed>
            {(current) => (
              <DeferredIngredientEditor
                onLabel={props.onLabel}
                bridge={props.bridge}
                loadFallback={(state) => (
                  <ViewLoadStatus state={state} text={props.workflow} source="ingredient-load" />
                )}
                mount={props.mount}
                language={language()}
                row={current.row}
                defaults={props.calculator.defaults()}
                editing={current.editing}
                context={props.store.context()!}
                text={props.workflow}
                onDirty={props.drawer.setDirty}
                onBusy={props.onBusy}
                onDiscardBlocked={props.onDiscardBlocked}
                onSave={props.store.save}
              />
            )}
          </Show>
          <Show when={panel().kind === "calculator-notes"}>
            <CalculatorNotesPanel
              store={props.calculator}
              text={props.workflow}
              blocked={props.busy || props.maintenanceHeld}
            />
          </Show>
          <Show when={panel().kind === "aroma-map-details"}>
            <DeferredAromaMapDetails
              loadFallback={(state) => (
                <ViewLoadStatus state={state} text={props.workflow} source="aroma-map-details-load" />
              )}
              store={props.aromaMap}
              text={props.mapText}
              language={language()}
              onCenter={(id) => {
                props.aromaMap.setCenter(id);
                props.drawer.close();
              }}
            />
          </Show>
          <Show when={panel().kind === "aroma-map-categories"}>
            <DeferredAromaMapCategories
              loadFallback={(state) => (
                <ViewLoadStatus state={state} text={props.workflow} source="aroma-map-categories-load" />
              )}
              store={props.aromaMap}
              categories={props.store.context()?.categories.entries ?? []}
              text={props.mapText}
              language={language()}
              disabled={props.busy || !props.mapEnabled}
            />
          </Show>
          <Show when={panel().kind === "aroma-map-combination"}>
            <DeferredAromaMapCombination
              loadFallback={(state) => (
                <ViewLoadStatus state={state} text={props.workflow} source="aroma-map-combination-load" />
              )}
              rows={props.aromaMap.choices()?.rows ?? []}
              selectedIds={
                props.aromaMap.selection().combinationIds.length
                  ? props.aromaMap.selection().combinationIds
                  : props.aromaMap.selection().focusId &&
                      props.aromaMap.nodeById(props.aromaMap.selection().focusId!)?.kind === "Flavor"
                    ? [props.aromaMap.selection().focusId!]
                    : []
              }
              excludedIds={props.preferences.value().aromaMapExcludedIds ?? []}
              text={props.mapText}
              language={language()}
              disabled={props.busy || props.aromaMap.pending() || !!props.aromaMap.confirmation()}
              onDirty={props.drawer.setDirty}
              onApply={props.aromaMap.setCombination}
            />
          </Show>
          <Show when={panel().kind === "aroma-map-exclusions"}>
            <DeferredAromaMapExclusions
              loadFallback={(state) => (
                <ViewLoadStatus state={state} text={props.workflow} source="aroma-map-exclusions-load" />
              )}
              rows={props.aromaMap.choices()?.rows ?? []}
              excludedIds={props.preferences.value().aromaMapExcludedIds ?? []}
              text={props.mapText}
              language={language()}
              disabled={props.busy || !!props.preferences.error()}
              onChange={(aromaMapExcludedIds) =>
                props.preferences.update({ ...props.preferences.value(), aromaMapExcludedIds })
              }
            />
          </Show>
          <Show when={panel().kind === "statistics-filters"}>
            <DeferredStatisticsFilters
              loadFallback={drawerLoadStatus}
              store={props.statistics}
              preferences={statisticsPreferences(props.preferences.value())}
              language={language()}
              text={statisticsText(language())}
              onPreferences={(statistics) =>
                props.preferences.update({ ...props.preferences.value(), statistics })
              }
            />
          </Show>
          <Show when={selectPanel(panel(), "settings-list")}>
            {(current) => (
              <Switch>
                <Match when={current().page === "manufacturers"}>
                  <DeferredManufacturerPanel
                    loadFallback={drawerLoadStatus}
                    bridge={props.bridge}
                    language={language()}
                    text={props.text}
                    workflow={props.workflow}
                    mount={props.mount}
                    onDirty={props.drawer.setDirty}
                    onBusy={props.onBusy}
                    onCommitted={() => props.refreshAfter("shopping-details")}
                  />
                </Match>
                <Match when={current().page === "categories"}>
                  <DeferredCategoryPanel
                    loadFallback={drawerLoadStatus}
                    bridge={props.bridge}
                    language={language()}
                    text={props.text}
                    workflow={props.workflow}
                    mount={props.mount}
                    onDirty={props.drawer.setDirty}
                    onBusy={props.onBusy}
                    onCommitted={() => props.refreshAfter("categories")}
                  />
                </Match>
              </Switch>
            )}
          </Show>
        </Drawer>
      )}
    </Show>
  );
}

import { DRAWER_PAGE_SIZE } from "../../../shared/constants";
import { TablePagination } from "../../components/TablePagination";
import { createSignal, createMemo, createEffect, onCleanup, onMount, Show, untrack } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { PrepareDrawerClose } from "../../drawer-state";
import type { LabelKey, Language } from "../../labels";
import { DataTable } from "../../components/DataTable";
import { ContextMenu, type MenuAction } from "../../components/ContextMenu";
import { Icon } from "../../components/Icon";
import { emptyTableLayout } from "../../table-layout";
import { sortTableRows } from "../../table-sort";
import type { WorkflowText } from "../text";
import { parseBulkDecimal } from "../metadata/model";
import { NumericMetadataFields } from "../metadata/NumericMetadataFields";
import { packageColumns } from "../packages/columns";
import { createIntakeStore } from "./store";
import { IntakeStatus } from "./IntakeStatus";
import "./intake.css";
export function IntakePanel(props: {
  bridge: ProfileBridge;
  ids: readonly string[];
  language: Language;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  mount: () => HTMLElement;
  onDirty: (value: boolean) => void;
  onBusy: (value: boolean) => void;
  onReady: (value: boolean) => void;
  onPackageMode?: (enabled: boolean) => void;
  onPrepareClose?: (callback: PrepareDrawerClose | null) => void;
  onCommitted: () => Promise<void>;
}) {
  const store = createIntakeStore(
    untrack(() => props.bridge),
    untrack(() => props.ids),
    () => props.onCommitted()
  );
  let form!: HTMLFormElement;
  let tabbing = false;
  const packageMode = () => store.context()?.packageManagementEnabled === true;
  createEffect(() => {
    const enabled = packageMode();
    props.onPackageMode?.(enabled);
    props.onPrepareClose?.(enabled ? store.prepareClose : null);
  });
  const clickBackground = (event: MouseEvent) => {
    if (!packageMode() || !(event.target instanceof Element) || menu()) return;
    const target = event.target;
    if (form.contains(target) && target !== form && !target.closest(".package-owner")) return;
    // Buttons (including drawer/navigation actions) have their own leave guard. A portaled
    // menu may already be detached by click time, so inspect the event's original path.
    if (
      event
        .composedPath()
        .some(
          (element) =>
            element instanceof Element &&
            element.matches(
              "button, a[href], nav, .overlay-root, [popover], [role=menu], [role=listbox], [role=separator], .status-bar"
            )
        )
    )
      return;
    void store.finishEntry();
  };
  const [layout, setLayout] = createSignal(emptyTableLayout());
  const [page, setPage] = createSignal(0);
  const [menu, setMenu] = createSignal<{ x: number; y: number; actions: MenuAction[] } | null>(null);
  const columns = createMemo(() =>
    packageColumns({
      text: props.workflow,
      rows: store.rows,
      context: store.context,
      valid: store.valid,
      update: store.updateRow,
      disabled: store.controlsDisabled,
      actionsDisabled: store.controlsDisabled,
      remove: (row) => store.remove(row.id)
    })
  );
  const sorted = createMemo(() => sortTableRows(store.rows(), columns(), layout().sort, props.language));
  createEffect(() => {
    props.onDirty(store.dirty());
    props.onBusy(store.locked());
    props.onReady(store.ready());
  });
  createEffect(() => {
    setPage(Math.min(page(), Math.max(0, Math.ceil(store.rows().length / DRAWER_PAGE_SIZE) - 1)));
  });
  onCleanup(() => {
    props.onDirty(false);
    props.onBusy(false);
    props.onReady(false);
    props.onPrepareClose?.(null);
    props.onPackageMode?.(false);
    document.removeEventListener("click", clickBackground);
  });
  onMount(() => {
    document.addEventListener("click", clickBackground);
    void store.load();
  });
  return (
    <form
      ref={form}
      id="shopping-intake"
      onKeyDown={(event) => {
        tabbing = event.key === "Tab";
        if (
          event.key === "Enter" &&
          !event.isComposing &&
          event.target instanceof HTMLInputElement &&
          event.target.type !== "checkbox" &&
          packageMode()
        ) {
          event.preventDefault();
          void store.finishEntry(true);
        }
      }}
      onPointerDown={() => {
        tabbing = false;
      }}
      onFocusOut={(event) => {
        if (
          tabbing &&
          event.relatedTarget instanceof Element &&
          !form.contains(event.relatedTarget) &&
          packageMode()
        ) {
          void store.finishEntry();
        }
        tabbing = false;
      }}
      aria-busy={store.locked() || store.switching()}
      class="package-manager shopping-intake"
      onSubmit={(event) => {
        event.preventDefault();
        if (packageMode()) void store.finishEntry(true);
        else void store.commit();
      }}
    >
      <Show when={store.context()}>
        {(context) => (
          <header class="package-owner">
            <strong title={context().name}>{context().name}</strong>
            <span
              classList={{ "package-owner-manufacturer": store.count > 1 }}
              title={context().manufacturer}
            >
              {context().manufacturer}
            </span>
            <span>
              {props.workflow("ui.packages.totalStock")}:{" "}
              <b>
                {new Intl.NumberFormat(props.language, { maximumFractionDigits: 6 }).format(
                  context().stockMl
                )}{" "}
                ml
              </b>
            </span>
          </header>
        )}
      </Show>
      <div class="storage-toolbar intake-toolbar">
        <div class="intake-toolbar-actions">
          <Show when={store.context()?.packageManagementEnabled}>
            <button
              type="button"
              class="icon-button"
              aria-label={props.workflow("ui.packages.add")}
              title={props.workflow("ui.packages.add")}
              aria-disabled={store.disabled() || store.rows().length >= 500}
              disabled={store.controlsDisabled() || store.rows().length >= 500}
              onClick={() => {
                const id = store.add();
                if (id) {
                  setLayout({ ...layout(), sort: null });
                  setPage(Math.floor((store.rows().length - 1) / DRAWER_PAGE_SIZE));
                  queueMicrotask(() =>
                    document.querySelector<HTMLInputElement>('[data-package-name="' + id + '"]')?.focus()
                  );
                }
              }}
            >
              <Icon name="add" />
            </button>
          </Show>
          <button
            type="button"
            class="icon-button"
            aria-label={props.workflow("refresh")}
            title={props.workflow("refresh")}
            aria-disabled={store.switching() || store.locked() || store.done()}
            disabled={store.refreshDisabled()}
            onClick={() => {
              if (!store.switching()) void store.load();
            }}
          >
            <Icon name="reset" />
          </button>
        </div>
        <Show when={store.count > 1}>
          <nav class="package-navigation" aria-label={props.workflow("ui.packages.managerTitle")}>
            <button
              type="button"
              aria-label={props.text("previous")}
              disabled={(!store.switching() && store.locked()) || store.navigationIndex() === 0}
              onClick={() => void store.move(store.navigationIndex() - 1)}
            >
              ‹
            </button>
            <span data-last-page={store.count + " / " + store.count}>
              {store.index() + 1} / {store.count}
            </span>
            <button
              type="button"
              aria-label={props.text("next")}
              disabled={(!store.switching() && store.locked()) || store.navigationIndex() + 1 === store.count}
              onClick={() => void store.move(store.navigationIndex() + 1)}
            >
              ›
            </button>
          </nav>
        </Show>
      </div>
      <div class="intake-fields" inert={store.switching()}>
        <Show when={store.context() && store.draft()}>
          <Show
            when={store.context()!.packageManagementEnabled}
            fallback={
              <NumericMetadataFields
                draft={{ action: "stock", stockDeltaMl: store.draft()!.delta }}
                currency={store.context()!.currency}
                language={props.language}
                text={props.workflow}
                stockLabel={props.workflow("intakeStockAdd")}
                disabled={store.controlsDisabled()}
                stockInvalid={
                  !store.context()!.hasIngredient && (parseBulkDecimal(store.draft()!.delta) ?? 0) < 0
                }
                hideStockHint
                onChange={(value) => {
                  if (value.action === "stock") store.update({ delta: value.stockDeltaMl });
                }}
              />
            }
          >
            <DataTable
              label={props.workflow("ui.packages.managerTitle")}
              rows={sorted().slice(page() * DRAWER_PAGE_SIZE, (page() + 1) * DRAWER_PAGE_SIZE)}
              columns={columns()}
              rowId={(row) => row.id}
              text={props.text}
              language={props.language}
              layout={layout()}
              onLayout={setLayout}
              onContextMenu={(row, point) => {
                if (!store.disabled())
                  setMenu({
                    ...point,
                    actions: [
                      {
                        label: props.workflow("ui.packages.deleteAction"),
                        icon: "remove",
                        run: () => store.remove(row.id)
                      }
                    ]
                  });
              }}
            />
            <Show when={store.rows().length > DRAWER_PAGE_SIZE}>
              <TablePagination
                total={store.rows().length}
                page={page()}
                pageSize={DRAWER_PAGE_SIZE}
                onPage={setPage}
                text={props.text}
              />
            </Show>
          </Show>
          <label class="intake-price-toggle">
            <input
              type="checkbox"
              checked={store.draft()!.priceEnabled}
              disabled={store.controlsDisabled() || !store.priceAllowed()}
              onChange={(event) => store.update({ priceEnabled: event.currentTarget.checked })}
            />
            {props.workflow("intakePrice")}
          </label>
          <Show when={store.draft()!.priceEnabled}>
            <NumericMetadataFields
              draft={{
                action: "price",
                purchaseCost: store.draft()!.cost,
                purchaseVolumeMl: store.draft()!.volume
              }}
              currency={store.context()!.currency}
              language={props.language}
              text={props.workflow}
              disabled={store.controlsDisabled()}
              onChange={(value) => {
                if (value.action === "price")
                  store.update({ cost: value.purchaseCost, volume: value.purchaseVolumeMl });
              }}
            />
          </Show>
        </Show>
      </div>
      <Show when={menu()}>
        {(entry) => <ContextMenu {...entry()} mount={props.mount()} onClose={() => setMenu(null)} />}
      </Show>
      <IntakeStatus store={store} text={props.workflow} language={props.language} />
    </form>
  );
}

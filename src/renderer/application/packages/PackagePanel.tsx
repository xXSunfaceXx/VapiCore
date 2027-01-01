import { DRAWER_PAGE_SIZE } from "../../../shared/constants";
import type { PrepareDrawerClose } from "../../drawer-state";
import { TablePagination } from "../../components/TablePagination";
import { packageColumns } from "./columns";
import { createEffect, createMemo, createSignal, onCleanup, onMount, Show, untrack } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { PackageSelection } from "../../../shared/application/packages-contract";
import type { LabelKey, Language } from "../../labels";
import { DataTable } from "../../components/DataTable";
import { ContextMenu, type MenuAction } from "../../components/ContextMenu";
import { Icon } from "../../components/Icon";
import { StatusMessage } from "../../status/Status";
import { emptyTableLayout } from "../../table-layout";
import type { WorkflowText } from "../text";
import type { PackageDraft } from "./model";
import { createPackageStore } from "./store";
import { PackageStatus } from "./PackageStatus";
import { createPackageReorder } from "./createPackageReorder";
import { packageSequenceColumns } from "./sequence-columns";
export function PackagePanel(props: {
  bridge: ProfileBridge;
  selection: PackageSelection;
  language: Language;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  mount: () => HTMLElement;
  onPrepareClose?: (handler: PrepareDrawerClose | null) => void;
  onDirty: (value: boolean) => void;
  onBusy: (value: boolean) => void;
  onDiscardBlocked?: (blocked: boolean) => void;
  onCommitted: () => Promise<void>;
}) {
  const store = createPackageStore(
    untrack(() => props.bridge),
    untrack(() => props.selection),
    () => props.onCommitted()
  );
  const [layout, setLayout] = createSignal(emptyTableLayout());
  const [page, setPage] = createSignal(0);
  const [menu, setMenu] = createSignal<{ x: number; y: number; actions: MenuAction[] } | null>(null);
  const [deleting, setDeleting] = createSignal<string | null>(null);
  let root: HTMLElement | undefined;
  const order = createPackageReorder({
    root: () => root,
    ids: () => store.rows.map((row) => row.id),
    identity: () => `${store.index()}:${store.context()?.revision ?? ""}`,
    disabled: () => !store.canReorder() || deleting() !== null,
    commit: store.reorder,
    onPage: setPage
  });
  const ordered = createMemo(() => {
    const preview = order.preview();
    if (!preview) return [...store.rows];
    const byId = new Map(store.rows.map((row) => [row.id, row]));
    return preview.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
  });
  const numbers = createMemo(() => new Map(ordered().map((row, index) => [row.id, index + 1])));
  const active = createMemo(() => ordered().find((row) => row.persisted && row.remaining_ml > 0)?.id);
  const disabled = () =>
    (!store.switchingOwner() && store.fieldsLocked()) || deleting() !== null || order.busy();
  const updatingOwner = () => store.switchingOwner() || store.savingEdits();
  const actionsDisabled = () =>
    (!updatingOwner() && store.locked()) ||
    deleting() !== null ||
    store.context()?.enabled === false ||
    order.busy();
  const askDelete = (row: PackageDraft) => {
    if (store.locked() || actionsDisabled()) return;
    store.pause();
    if (row.persisted && !store.missing(row)) setDeleting(row.id);
    else void store.act("delete", row.id);
  };
  const format = (value: number) =>
    new Intl.NumberFormat(props.language, { maximumFractionDigits: 6 }).format(value);
  const hasBatches = createMemo(() => Object.keys(store.context()?.batchCodes ?? {}).length > 0);
  const columns = createMemo(() => [
    ...packageSequenceColumns<PackageDraft>({
      text: props.workflow,
      number: (id) => numbers().get(id) ?? 0,
      active: (id) => active() === id,
      move: {
        ...order,
        disabled: () =>
          (store.switchingOwner() ? !store.reorderAvailable() : !store.canReorder()) || deleting() !== null
      }
    }),
    ...(hasBatches()
      ? [
          {
            id: "batch",
            label: props.text("batchNumber"),
            sortable: false,
            compactWidth: 112,
            weight: 1,
            value: (row: PackageDraft) => store.context()?.batchCodes?.[row.id] ?? "—"
          }
        ]
      : []),
    ...packageColumns({
      text: props.workflow,
      rows: () => store.rows,
      context: store.context,
      valid: store.valid,
      update: store.update,
      disabled,
      actionsDisabled: () => actionsDisabled() || (store.savingEdits() && !store.switchingOwner()),
      remove: askDelete
    }).map((column) => ({ ...column, sortable: false }))
  ]);
  createEffect(() => {
    const last = Math.max(0, Math.ceil(store.rows.length / DRAWER_PAGE_SIZE) - 1);
    setPage((previous) => Math.min(previous, last));
  });
  createEffect(() => {
    props.onDirty(store.dirty());
    props.onBusy(store.locked() || order.busy());
    props.onDiscardBlocked?.(store.autosaveQueued());
  });
  onCleanup(() => {
    props.onPrepareClose?.(null);
    props.onDirty(false);
    props.onBusy(false);
    props.onDiscardBlocked?.(false);
  });
  onMount(() => {
    props.onPrepareClose?.(store.prepareClose);
    void store.load();
  });
  return (
    <section
      class="package-manager"
      ref={root}
      aria-busy={store.switchingOwner()}
      data-package-dragging={Boolean(order.moving())}
    >
      <Show when={store.context()}>
        {(context) => (
          <header class="package-owner">
            <strong title={context().owner.name}>{context().owner.name}</strong>
            <Show
              when={
                context().owner.manufacturer || (props.selection.group === "ingredients" && store.count > 1)
              }
            >
              <span class="package-owner-manufacturer" title={context().owner.manufacturer}>
                {context().owner.manufacturer}
              </span>
            </Show>
            <span>
              {props.workflow("ui.packages.totalStock")}: <b>{format(context().owner.stockMl)} ml</b>
            </span>
          </header>
        )}
      </Show>
      <div class="storage-toolbar">
        <button
          type="button"
          class="icon-button"
          title={props.workflow("ui.packages.add")}
          aria-label={props.workflow("ui.packages.add")}
          aria-disabled={updatingOwner() || undefined}
          disabled={actionsDisabled() || !store.context()?.enabled || store.review()}
          onClick={() => {
            const id = store.add();
            if (id) {
              setLayout({ ...layout(), sort: null });
              setPage(Math.floor((store.rows.length - 1) / DRAWER_PAGE_SIZE));
              queueMicrotask(() =>
                document.querySelector<HTMLInputElement>('[data-package-name="' + id + '"]')?.focus()
              );
            }
          }}
        >
          <Icon name="add" />
        </button>
        <button
          type="button"
          class="icon-button"
          title={props.workflow("refresh")}
          aria-label={props.workflow("refresh")}
          aria-disabled={updatingOwner() || undefined}
          disabled={actionsDisabled()}
          onClick={() => void store.load()}
        >
          <Icon name="reset" />
        </button>
        <Show when={store.count > 1}>
          <nav class="package-navigation" aria-label={props.workflow("ui.packages.managerTitle")}>
            <button
              type="button"
              aria-label={props.text("previous")}
              disabled={
                actionsDisabled() || store.review() || !!store.error() || store.navigationIndex() === 0
              }
              onClick={() => void store.load(store.navigationIndex() - 1)}
            >
              ‹
            </button>
            <span
              data-last-page={store.count + " / " + store.count}
              title={props.workflow("packageProgress", { current: store.index() + 1, total: store.count })}
            >
              {store.index() + 1} / {store.count}
            </span>
            <button
              type="button"
              aria-label={props.text("next")}
              disabled={
                actionsDisabled() ||
                store.review() ||
                !!store.error() ||
                store.navigationIndex() + 1 === store.count
              }
              onClick={() => void store.load(store.navigationIndex() + 1)}
            >
              ›
            </button>
          </nav>
        </Show>
      </div>
      <p class="package-order-help">{props.workflow("packageOrderHelp")}</p>
      <div style={{ display: "contents" }} inert={store.switchingOwner()}>
        <DataTable
          label={props.workflow("ui.packages.managerTitle")}
          rows={ordered().slice(page() * DRAWER_PAGE_SIZE, (page() + 1) * DRAWER_PAGE_SIZE)}
          columns={columns()}
          layout={layout()}
          onLayout={setLayout}
          rowId={(row) => row.id}
          text={props.text}
          language={props.language}
          onContextMenu={(row, point) => {
            if (!store.locked() && !actionsDisabled())
              setMenu({
                ...point,
                actions: [
                  {
                    label: props.workflow("ui.packages.deleteAction"),
                    icon: "remove",
                    run: () => askDelete(row)
                  }
                ]
              });
          }}
        />
        <Show when={store.rows.length > DRAWER_PAGE_SIZE}>
          <TablePagination
            total={store.rows.length}
            page={page()}
            pageSize={DRAWER_PAGE_SIZE}
            onPage={setPage}
            text={props.text}
          />
        </Show>
      </div>
      <Show when={menu()}>
        {(entry) => <ContextMenu {...entry()} mount={props.mount()} onClose={() => setMenu(null)} />}
      </Show>
      <Show when={deleting()}>
        {(id) => (
          <StatusMessage
            source="packages-delete"
            level="warning"
            decision
            actions={[
              {
                id: "cancel",
                label: props.workflow("ui.actions.cancel"),
                disabled: store.busy(),
                run: () => {
                  setDeleting(null);
                  store.resume();
                }
              },
              {
                id: "delete",
                label: props.workflow("ui.packages.deleteAction"),
                danger: true,
                disabled: store.busy(),
                run: () => {
                  void store.act("delete", id()).then(() => setDeleting(null));
                }
              }
            ]}
          >
            {props.workflow("ui.common.confirmDeleteOne", {
              name:
                store.rows.find((row) => row.id === id())?.label ||
                props.workflow("ui.packages.entryLabel", {
                  index: store.rows.findIndex((row) => row.id === id()) + 1
                })
            })}{" "}
            {props.workflow("packageDeleteDetail")}
          </StatusMessage>
        )}
      </Show>
      <PackageStatus store={store} workflow={props.workflow} />
    </section>
  );
}

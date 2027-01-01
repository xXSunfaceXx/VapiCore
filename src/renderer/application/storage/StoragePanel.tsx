import { TablePagination } from "../../components/TablePagination";
import { TableDensityControls } from "../../components/TableLayoutControls";
import type { WorkspacePreferences } from "../../../shared/application/workspace-contract";
import { createListState, type ListSession } from "../lists/state";
import { createEffect, createMemo, createSignal, onCleanup, onMount, Show, untrack } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { LabelKey, Language } from "../../labels";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { ContextMenu, type MenuAction } from "../../components/ContextMenu";
import { Icon } from "../../components/Icon";
import { StatusMessage } from "../../status/Status";
import { emptyTableLayout, type TableLayout } from "../../table-layout";
import { sortTableRows } from "../../table-sort";
import { errorText, type WorkflowText } from "../text";
import { storageBadgeColors } from "./presentation";
import { createStorageStore, type StorageDraft } from "./store";
export function StoragePanel(props: {
  bridge: ProfileBridge;
  refreshRevision?: number;
  preferences: WorkspacePreferences;
  onPreferences: (value: WorkspacePreferences) => void;
  session?: ListSession;
  blocked?: boolean;
  language: Language;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  mount: () => HTMLElement;
  onDirty: (value: boolean) => void;
  onBusy: (value: boolean) => void;
  onDiscardBlocked?: (blocked: boolean) => void;
  onCommitted: (assignmentsChanged: boolean) => Promise<void>;
}) {
  const store = createStorageStore(
    untrack(() => props.bridge),
    (assignmentsChanged) => props.onCommitted(assignmentsChanged)
  );
  const [menu, setMenu] = createSignal<{ x: number; y: number; actions: MenuAction[] } | null>(null);
  const [deleting, setDeleting] = createSignal<string | null>(null);
  const [editing, setEditing] = createSignal<StorageDraft | null>(null);
  const state = createListState(() => "storage", props);
  const { page, setPage } = state;
  const layout = createMemo(() => {
    const saved = props.preferences.storageLayout ?? emptyTableLayout();
    const colorIndex = saved.order.indexOf("color");
    if (colorIndex < 0 || saved.order.includes("textColor")) return saved;
    const order = [...saved.order];
    order.splice(colorIndex + 1, 0, "textColor");
    return { ...saved, order };
  });
  const size = () => props.preferences.storagePageSize ?? 50;
  const updateLayout = (next: TableLayout) =>
    props.onPreferences({
      ...props.preferences,
      storageLayout: { ...next, order: [...next.order], hidden: [] }
    });
  const disabled = () => props.blocked || store.locked() || deleting() !== null;
  const fieldsDisabled = () => props.blocked || store.fieldsLocked() || deleting() !== null;
  const askDelete = (row: StorageDraft) => {
    if (!disabled()) {
      if (!row.persisted) void store.remove(row.id);
      else setDeleting(row.id);
    }
  };
  const columns = createMemo<TableColumn<StorageDraft>[]>(() => [
    {
      id: "name",
      label: props.workflow("ui.storageManager.container"),
      weight: 38,
      preferredWidth: 140,
      minWidth: 80,
      grow: 4,
      value: (row) => row.name,
      sortValue: (row) => (editing()?.id === row.id ? editing()!.name : row.name),
      content: (row) => (
        <input
          data-storage-name={row.id}
          placeholder={props.workflow("storageNameExample")}
          aria-label={props.workflow("ui.storageManager.container")}
          maxlength={24}
          value={row.name}
          disabled={fieldsDisabled()}
          onInput={(event) => store.update(row.id, { name: event.currentTarget.value })}
        />
      )
    },
    {
      id: "code",
      label: props.workflow("ui.storageManager.code"),
      weight: 18,
      preferredWidth: 90,
      minWidth: 52,
      value: (row) => row.code,
      sortValue: (row) => (editing()?.id === row.id ? editing()!.code : row.code),
      content: (row) => (
        <input
          data-storage-code={row.id}
          placeholder="B1"
          aria-label={props.workflow("ui.storageManager.code")}
          style={storageBadgeColors(row.color, row.text_color)}
          maxlength={3}
          value={row.code}
          aria-invalid={Boolean(row.code) && store.duplicateCode(row)}
          disabled={fieldsDisabled()}
          onInput={(event) => {
            const code = event.currentTarget.value
              .toUpperCase()
              .replace(/[^A-Z0-9]/g, "")
              .slice(0, 3);
            event.currentTarget.value = code;
            store.update(row.id, { code });
          }}
        />
      )
    },
    {
      id: "color",
      label: props.workflow("ui.storageManager.color"),
      weight: 15,
      preferredWidth: 88,
      minWidth: 50,
      value: (row) => row.color,
      sortValue: (row) => (editing()?.id === row.id ? editing()!.color : row.color),
      content: (row) => (
        <input
          aria-label={props.workflow("ui.storageManager.color")}
          type="color"
          value={row.color}
          disabled={fieldsDisabled()}
          onInput={(event) => store.update(row.id, { color: event.currentTarget.value })}
        />
      )
    },
    {
      id: "textColor",
      label: props.workflow("ui.storageManager.textColor"),
      weight: 20,
      preferredWidth: 116,
      minWidth: 78,
      value: (row) => storageBadgeColors(row.color, row.text_color)?.color ?? "",
      sortable: false,
      content: (row) => (
        <div class="storage-text-color">
          <input
            aria-label={props.workflow("ui.storageManager.textColor")}
            type="color"
            value={storageBadgeColors(row.color, row.text_color)?.color}
            disabled={fieldsDisabled()}
            onInput={(event) => store.update(row.id, { text_color: event.currentTarget.value })}
          />
          <button
            type="button"
            aria-label={props.workflow("ui.storageManager.autoTextColor")}
            title={props.workflow("ui.storageManager.autoTextColor")}
            disabled={fieldsDisabled() || !row.text_color}
            onClick={() => store.update(row.id, { text_color: null })}
          >
            <Icon name="reset" />
          </button>
        </div>
      )
    },
    {
      id: "usage",
      label: props.workflow("ui.storageManager.usage"),
      weight: 15,
      preferredWidth: 90,
      minWidth: 42,
      value: (row) => row.count,
      sortValue: (row) => (editing()?.id === row.id ? editing()!.count : row.count),
      content: (row) => <span title={props.workflow("ui.storageManager.usageHint")}>{row.count}</span>
    },
    {
      id: "delete",
      compactWidth: 28,
      sortable: false,
      label: "",
      weight: 14,
      value: () => "",
      content: (row) => (
        <button
          type="button"
          class="storage-remove"
          disabled={disabled()}
          aria-label={props.workflow("ui.storageManager.deleteAction")}
          onClick={() => askDelete(row)}
        >
          <Icon name="close" class="button-cross" />
        </button>
      )
    }
  ]);
  const sorted = createMemo(() => {
    const query = state.filters().query.trim().toLocaleLowerCase(props.language);
    const rows = query
      ? store.rows.filter(
          (row) =>
            editing()?.id === row.id ||
            `${row.name} ${row.code}`.toLocaleLowerCase(props.language).includes(query)
        )
      : store.rows;
    return sortTableRows(rows, columns(), layout().sort, props.language);
  });
  const current = () => Math.min(page(), Math.max(0, Math.ceil(sorted().length / size()) - 1));
  createEffect(() => {
    if (store.context()) setPage(current());
  });
  createEffect(() => {
    props.onDirty(store.dirty() || deleting() !== null);
    props.onBusy(store.busy());
    props.onDiscardBlocked?.(store.pending() !== null || store.autosaveQueued());
  });
  onCleanup(() => {
    props.onDirty(false);
    props.onBusy(false);
    props.onDiscardBlocked?.(false);
  });
  onMount(() => void store.load());
  let refreshed = 0;
  createEffect(() => {
    const revision = props.refreshRevision ?? 0;
    if (revision <= refreshed || store.busy() || store.dirty()) return;
    refreshed = revision;
    untrack(() => void store.load());
  });
  return (
    <section
      class="list-page storage-manager"
      aria-label={props.text("storage")}
      onFocusIn={(event) => {
        const id = (event.target as HTMLElement).closest<HTMLElement>("[data-row-id]")?.dataset.rowId;
        const row = store.rows.find((row) => row.id === id);
        if (row && editing()?.id !== row.id) setEditing({ ...row });
      }}
      onFocusOut={(event) => {
        const next = event.relatedTarget;
        const id =
          next instanceof HTMLElement ? next.closest<HTMLElement>("[data-row-id]")?.dataset.rowId : undefined;
        if (editing()?.id !== id) setEditing(null);
      }}
    >
      <header class="list-toolbar storage-toolbar">
        <label class="search-field">
          <Icon name="search" />
          <input
            type="search"
            maxLength={500}
            aria-label={props.text("search")}
            placeholder={props.text("search")}
            value={state.filters().query}
            onInput={(event) => state.update({ query: event.currentTarget.value })}
          />
        </label>
        <div class="table-actions">
          <TableDensityControls
            layout={layout()}
            onLayout={updateLayout}
            defaultDensity={props.preferences.density}
            text={props.text}
          />
          <button
            type="button"
            class="icon-button"
            data-storage-add
            aria-label={props.workflow("ui.storageManager.add")}
            title={props.workflow("ui.storageManager.add")}
            disabled={disabled() || !store.context()}
            onClick={() => {
              const id = store.add();
              if (id) {
                state.update({ query: "" });
                if (layout().sort) updateLayout({ ...layout(), sort: null });
                setPage(Math.floor((store.rows.length - 1) / size()));
                queueMicrotask(() =>
                  document.querySelector<HTMLInputElement>('[data-storage-name="' + id + '"]')?.focus()
                );
              }
            }}
          >
            <Icon name="add" />
          </button>
        </div>
      </header>
      <DataTable
        tableKey="storage"
        scrollState={state.scroll()}
        scrollReady={Boolean(store.context())}
        label={props.workflow("ui.storageManager.title")}
        rows={sorted().slice(current() * size(), (current() + 1) * size())}
        columns={columns()}
        layout={{ ...layout(), hidden: [], density: layout().density ?? props.preferences.density }}
        onLayout={updateLayout}
        rowId={(row) => row.id}
        text={props.text}
        language={props.language}
        onContextMenu={(row, point) => {
          if (!disabled())
            setMenu({
              ...point,
              actions: [
                {
                  label: props.workflow("ui.storageManager.deleteAction"),
                  icon: "remove",
                  run: () => askDelete(row)
                }
              ]
            });
        }}
      />
      <TablePagination
        total={sorted().length}
        page={current()}
        pageSize={size()}
        onPage={setPage}
        text={props.text}
        onPageSize={(size) => {
          state.resetScroll();
          props.onPreferences({ ...props.preferences, storagePageSize: size });
          setPage(0);
        }}
      />
      <Show when={menu()}>
        {(entry) => <ContextMenu {...entry()} mount={props.mount()} onClose={() => setMenu(null)} />}
      </Show>
      <Show when={deleting()}>
        {(id) => (
          <StatusMessage
            source="storage-delete"
            level="warning"
            decision
            actions={[
              {
                id: "cancel",
                label: props.workflow("ui.actions.cancel"),
                disabled: store.busy(),
                run: () => setDeleting(null)
              },
              {
                id: "delete",
                label: props.workflow("ui.storageManager.deleteAction"),
                danger: true,
                disabled: store.busy(),
                run: () => {
                  void store.remove(id());
                  setDeleting(null);
                }
              }
            ]}
          >
            {props.workflow("storageDeleteConfirm")}
          </StatusMessage>
        )}
      </Show>
      <Show when={store.busy()}>
        <StatusMessage source="storage-busy" active level="info">
          {props.workflow("ui.common.loading")}
        </StatusMessage>
      </Show>
      <Show when={store.error()}>
        {(code) => (
          <StatusMessage
            source="storage-error"
            active={Boolean(store.pending())}
            level="error"
            actions={
              store.pending()
                ? [{ id: "retry", label: props.workflow("ui.actions.apply"), run: () => void store.flush() }]
                : [{ id: "reload", label: props.workflow("refresh"), run: () => void store.load() }]
            }
          >
            {errorText(code(), props.workflow)}
          </StatusMessage>
        )}
      </Show>
      <Show when={store.pending() && !store.busy()}>
        <StatusMessage
          source="storage-pending"
          active
          level="warning"
          actions={[
            { id: "retry", label: props.workflow("ui.actions.apply"), run: () => void store.flush() }
          ]}
        >
          {props.workflow("metadataPending")}
        </StatusMessage>
      </Show>
      <Show
        when={
          !store.busy() && !store.error() && !store.pending() && store.rows.some((row) => store.missing(row))
        }
      >
        <StatusMessage source="storage-missing" level="warning">
          {props.workflow("storageChanged")}
        </StatusMessage>
      </Show>
      <Show
        when={!store.busy() && !store.error() && store.dirty() && store.rows.some((row) => store.valid(row))}
      >
        <StatusMessage
          source="storage-dirty"
          active
          level="info"
          actions={[
            { id: "apply", label: props.workflow("ui.actions.apply"), run: () => void store.flush() }
          ]}
        >
          {props.workflow("ui.storageManager.hint")}
        </StatusMessage>
      </Show>
      <Show when={store.saved() && !store.dirty() && !store.refreshFailed()}>
        <StatusMessage source="storage-saved" level="success">
          {props.workflow("saved")}
        </StatusMessage>
      </Show>
      <Show when={store.refreshFailed()}>
        <StatusMessage
          source="storage-refresh"
          active
          level="warning"
          actions={[{ id: "refresh", label: props.workflow("refresh"), run: () => void store.refresh() }]}
        >
          {props.workflow("metadataRefreshFailed")}
        </StatusMessage>
      </Show>
    </section>
  );
}

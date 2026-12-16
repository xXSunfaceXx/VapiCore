import { createScrollLoader } from "../../components/createScrollLoader";
import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show, untrack } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { ShoppingMissingRow } from "../../../shared/application/shopping-missing-contract";
import type { WorkspacePreferences } from "../../../shared/application/workspace-contract";
import type { LabelKey } from "../../labels";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { TableLayoutControls } from "../../components/TableLayoutControls";
import { Icon } from "../../components/Icon";
import { emptyTableLayout } from "../../table-layout";
import { sortTableRows } from "../../table-sort";
import { StatusMessage } from "../../status/Status";
import { StatusForm } from "../../status/StatusForm";
import { errorText, type WorkflowText } from "../text";
import { createShoppingMissingStore } from "./missing-store";

export function ShoppingMissingPanel(props: {
  bridge: ProfileBridge;
  preferences: WorkspacePreferences;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  mount: () => HTMLElement;
  onBusy: (value: boolean) => void;
  onReady: (value: boolean) => void;
  onCommitted: () => Promise<void>;
}) {
  const store = createShoppingMissingStore(
    untrack(() => props.bridge),
    () => props.onCommitted()
  );
  const [query, setQuery] = createSignal("");
  const [visible, setVisible] = createSignal(50);
  const [layout, setLayout] = createSignal(emptyTableLayout());
  const columns = createMemo<TableColumn<ShoppingMissingRow>[]>(() => [
    {
      id: "manufacturer",
      label: props.workflow("ui.table.manufacturer"),
      weight: 25,
      value: (row) => row.manufacturer || "—"
    },
    { id: "name", label: props.workflow("ui.table.name"), weight: 75, value: (row) => row.name }
  ]);
  const rows = createMemo(() =>
    sortTableRows(
      (store.rows() ?? []).filter((row) =>
        (row.manufacturer + " " + row.name)
          .toLocaleLowerCase(props.preferences.language)
          .includes(query().trim().toLocaleLowerCase(props.preferences.language))
      ),
      columns(),
      layout().sort ?? { id: "manufacturer", direction: 1 },
      props.preferences.language
    )
  );
  createEffect(on(rows, () => setVisible(50)));
  const scrollRef = createScrollLoader({
    ready: () => !store.blocked() && visible() < rows().length,
    version: visible,
    reset: rows,
    load: () => setVisible((count) => Math.min(count + 50, rows().length))
  });
  createEffect(() => props.onBusy(store.blocked()));
  createEffect(() => props.onReady(store.ready()));
  onMount(() => void store.load());
  onCleanup(() => {
    props.onBusy(false);
    props.onReady(false);
  });
  return (
    <StatusForm
      id="shopping-missing"
      class="catalog-panel"
      errorText={props.workflow("invalidFields")}
      onSubmit={() => void store.add()}
    >
      <header class="catalog-toolbar">
        <label class="search-field">
          <Icon name="search" />
          <input
            type="search"
            maxLength={200}
            aria-label={props.text("search")}
            placeholder={props.text("search")}
            value={query()}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
            onInput={(event) => {
              setQuery(event.currentTarget.value);
            }}
          />
        </label>
        <div class="table-actions">
          <TableLayoutControls
            tableKey="shopping-missing"
            columns={columns()}
            layout={layout()}
            onLayout={setLayout}
            defaultDensity={props.preferences.density}
            text={props.text}
            mount={props.mount}
          />
        </div>
      </header>
      <DataTable
        label={props.workflow("status.shoppingMissingDialogTitle")}
        tableKey="shopping-missing"
        rows={rows().slice(0, visible())}
        scrollRef={scrollRef}
        selectionRows={rows()}
        columns={columns()}
        rowId={(row) => row.id}
        language={props.preferences.language}
        text={props.text}
        layout={{ ...layout(), density: layout().density ?? props.preferences.density }}
        onLayout={setLayout}
        selection={store.selected()}
        onSelection={store.select}
      />
      <Show when={store.loading()}>
        <StatusMessage source="shopping-missing-scan" level="info" progress={store.progress()}>
          {store.progress()
            ? props.workflow("status.shoppingMissingProgress", {
                completed: store.progress()!.completed,
                total: store.progress()!.total
              })
            : props.workflow("status.shoppingMissingScanning")}
        </StatusMessage>
      </Show>
      <Show when={store.busy()}>
        <StatusMessage source="shopping-missing-busy" level="info" progress={null}>
          {props.workflow("ui.common.loading")}
        </StatusMessage>
      </Show>
      <Show when={store.readError() && !store.loading()}>
        <StatusMessage
          source="shopping-missing-read"
          level="error"
          actions={[{ id: "retry", label: props.workflow("ui.common.retry"), run: () => void store.load() }]}
        >
          {errorText(store.readError()!, props.workflow)}
        </StatusMessage>
      </Show>
      <Show when={store.error() && !store.busy()}>
        <StatusMessage
          source="shopping-missing-write"
          active={Boolean(store.pending())}
          level="error"
          actions={[
            {
              id: "retry",
              label: props.workflow("ui.common.retry"),
              run: () => void (store.pending() ? store.retry() : store.load())
            }
          ]}
        >
          {store.pending() && store.error() !== "LOCATION_WRITE_FAILED"
            ? props.workflow("metadataPending")
            : errorText(store.error()!, props.workflow)}
        </StatusMessage>
      </Show>
      <Show when={store.refreshFailed() && !store.busy()}>
        <StatusMessage
          source="shopping-missing-refresh"
          level="warning"
          actions={[{ id: "reload", label: props.workflow("refresh"), run: () => void store.refresh() }]}
        >
          {props.workflow("metadataRefreshFailed")}
        </StatusMessage>
      </Show>
      <Show when={store.result() && !store.busy() && !store.error() && !store.refreshFailed()}>
        <StatusMessage source="shopping-missing-done" level="success">
          {props.workflow("status.shoppingMissingAdded", { count: store.result()!.added })}
        </StatusMessage>
      </Show>
      <Show when={store.rows()?.length === 0 && !store.loading() && !store.readError() && !store.result()}>
        <StatusMessage source="shopping-missing-empty" level="info">
          {props.workflow("status.shoppingMissingNone")}
        </StatusMessage>
      </Show>
    </StatusForm>
  );
}

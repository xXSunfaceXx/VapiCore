import { createSignal, createMemo, createEffect, onCleanup, onMount, Show, untrack } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type {
  CategoryAdministration,
  CategoryAdministrationCommand
} from "../../../shared/application/administration-contract";
import { findBundledCategoryIcon, type CategoryRecord } from "../../../shared/category-catalog";
import type { Language, LabelKey } from "../../labels";
import type { WorkflowText } from "../text";
import type { TableColumn } from "../../components/DataTable";
import { ContextMenu, type MenuAction } from "../../components/ContextMenu";
import { stableRows } from "../../utils/stable-rows";
import { BackArrow, Icon } from "../../components/Icon";
import { StatusMessage } from "../../status/Status";
import { categoryLabel } from "../categories";
import { createAdministrationStore } from "./store";
import { AdministrationStatus } from "./AdministrationStatus";
import { AdministrationTable } from "./AdministrationTable";
import { deferredComponent } from "../../components/DeferredView";
import { ViewLoadStatus } from "../ViewLoadStatus";
import { administrationText, type AdministrationKey } from "./text";
import { iconPickerText, type IconPickerKey } from "./icon-picker-text";
import "./administration.css";
const CategoryIconPicker = deferredComponent(() =>
  import("./CategoryIconPicker").then((module) => module.CategoryIconPicker)
);

export function CategoryPanel(props: {
  bridge: ProfileBridge;
  language: Language;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  mount: () => HTMLElement;
  onDirty: (value: boolean) => void;
  onBusy: (value: boolean) => void;
  onCommitted: () => Promise<void>;
}) {
  const bridge = untrack(() => props.bridge);
  const [drafts, setDrafts] = createSignal<Record<string, string>>({});
  const store = createAdministrationStore<CategoryAdministration, CategoryAdministrationCommand["change"]>(
    () => bridge.getCategoryAdministration(),
    async (command) => {
      const result = await bridge.changeCategoryAdministration(command);
      if (result.ok && command.change.kind === "reset") setDrafts({});
      return result;
    },
    () => props.onCommitted()
  );
  const text = (key: AdministrationKey) => administrationText(props.language)(key);
  const [picker, setPicker] = createSignal<string | null>(null);
  const [importing, setImporting] = createSignal(false);
  const [confirm, setConfirm] = createSignal<
    | { kind: "delete"; id: string; label: string }
    | { kind: "reset" }
    | { kind: "deleteIcon"; iconId: string }
    | null
  >(null);
  const [menu, setMenu] = createSignal<{ x: number; y: number; actions: MenuAction[] } | null>(null);
  const rows = createMemo<CategoryRecord[]>((previous) =>
    stableRows(previous ?? [], store.context()?.catalog.entries ?? [], (row) => row.id)
  );
  const label = (row: CategoryRecord) => categoryLabel(row, props.language);
  const iconName = (row: CategoryRecord) => {
    const key = findBundledCategoryIcon(row.iconFile)?.labelKey;
    if (key) return iconPickerText(props.language)(key as IconPickerKey);
    return row.iconFile.startsWith("custom-category-icon:") ? label(row) : "";
  };
  const draft = (row: CategoryRecord) => drafts()[row.id] ?? label(row);
  const dirty = () => rows().some((row) => drafts()[row.id] !== undefined && drafts()[row.id] !== label(row));
  const disabled = () =>
    (!store.busy() && store.locked()) || Boolean(store.error()) || confirm() !== null || !store.context();
  createEffect(() => {
    props.onDirty(dirty() || Boolean(store.pending()));
    props.onBusy(store.locked() || importing());
  });
  onCleanup(() => {
    props.onDirty(false);
    props.onBusy(false);
  });
  onMount(() => void store.load());
  const clearDraft = (id: string) =>
    setDrafts((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
  const saveName = (row: CategoryRecord) => {
    if (store.locked() || importing() || disabled()) return;
    const value = draft(row).trim();
    if (!value) return;
    if (value === label(row)) clearDraft(row.id);
    else void store.change({ kind: "patch", id: row.id, patch: { label: value } });
  };
  createEffect(() => {
    const current = store.context();
    if (!current) return;
    untrack(() =>
      setDrafts((previous) =>
        Object.fromEntries(
          Object.entries(previous).filter(([id, value]) => {
            const row = current.catalog.entries.find((entry) => entry.id === id);
            return row && label(row) !== value.trim();
          })
        )
      )
    );
  });
  const pick = (row: CategoryRecord) => {
    if (!disabled() && !store.locked()) setPicker(row.id);
  };
  const remove = (row: CategoryRecord) => {
    if (!disabled() && !store.locked()) setConfirm({ kind: "delete", id: row.id, label: label(row) });
  };
  const columns = createMemo<TableColumn<CategoryRecord>[]>(() => [
    {
      id: "icon",
      label: text("ui.settings.categoryIconColumn"),
      weight: 18,
      value: iconName,
      content: (row) => {
        const source = () =>
          row.iconFile.startsWith("custom-category-icon:")
            ? store.context()?.icons[row.id]
            : row.iconFile
              ? import.meta.env.BASE_URL + row.iconFile
              : undefined;
        return (
          <button
            type="button"
            class="category-pick-icon"
            title={iconName(row) || text("ui.settings.pickIcon")}
            aria-label={text("ui.settings.pickIcon") + ": " + label(row)}
            disabled={disabled()}
            onClick={() => pick(row)}
          >
            <Show when={source()} fallback={<Icon name="add" />}>
              <img src={source()} alt="" />
            </Show>
          </button>
        );
      }
    },
    {
      id: "name",
      label: props.text("name"),
      weight: 70,
      value: label,
      content: (row) => (
        <input
          aria-label={props.text("name") + ": " + label(row)}
          data-category-name={row.id}
          placeholder={props.workflow("categoryNameExample")}
          maxlength={64}
          value={draft(row)}
          disabled={disabled()}
          onInput={(event) => setDrafts((previous) => ({ ...previous, [row.id]: event.currentTarget.value }))}
          onBlur={(event) => {
            const next = event.relatedTarget;
            if (menu() || (next instanceof HTMLButtonElement && next.closest(".category-panel"))) return;
            saveName(row);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              saveName(row);
            } else if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              clearDraft(row.id);
            }
          }}
        />
      )
    },
    {
      id: "delete",
      compactWidth: 28,
      sortable: false,
      label: "",
      weight: 12,
      value: () => "",
      content: (row) => (
        <button
          type="button"
          class="storage-remove"
          aria-label={text("ui.actions.delete") + ": " + label(row)}
          disabled={disabled()}
          onClick={() => remove(row)}
        >
          <Icon name="close" class="button-cross" />
        </button>
      )
    }
  ]);
  return (
    <section
      class="administration-panel category-panel"
      aria-busy={store.busy() || importing()}
      inert={store.busy() || importing()}
    >
      <Show
        when={rows().find((row) => row.id === picker())}
        fallback={
          <AdministrationTable
            rows={rows()}
            columns={columns()}
            rowId={(row) => row.id}
            label={text("ui.settings.categoryManager")}
            hint={text("ui.settings.categoryCreateHint")}
            language={props.language}
            text={props.text}
            mount={props.mount}
            toolbar={
              <>
                <button
                  type="button"
                  class="icon-button"
                  aria-label={text("ui.settings.addCategory")}
                  disabled={disabled()}
                  onClick={() => void store.change({ kind: "add", id: "custom-" + crypto.randomUUID() })}
                >
                  <Icon name="add" />
                </button>
                <button
                  type="button"
                  class="icon-button"
                  aria-label={text("ui.settings.resetCategories")}
                  title={text("ui.settings.resetCategories")}
                  disabled={disabled()}
                  onClick={() => setConfirm({ kind: "reset" })}
                >
                  <Icon name="reset" />
                </button>
              </>
            }
            onContextMenu={(row, point) => {
              if (!disabled() && !store.locked())
                setMenu({
                  ...point,
                  actions: [
                    { label: text("ui.settings.pickIcon"), icon: "edit", run: () => pick(row) },
                    { label: text("ui.actions.delete"), icon: "remove", run: () => remove(row) }
                  ]
                });
            }}
          />
        }
      >
        {(row) => (
          <CategoryIconPicker
            loadFallback={(state) => (
              <>
                <div class="administration-actions">
                  <button type="button" onClick={() => setPicker(null)}>
                    <BackArrow /> {props.workflow("ui.setup.backAction")}
                  </button>
                </div>
                <ViewLoadStatus state={state} text={props.workflow} source="category-icon-load" />
              </>
            )}
            category={row()}
            library={store.context()!.library}
            currentIcon={store.context()?.icons[row().id]}
            language={props.language}
            backLabel={props.workflow("ui.setup.backAction")}
            disabled={disabled()}
            onBusy={setImporting}
            onBack={() => setPicker(null)}
            onSelect={(iconFile) => void store.change({ kind: "patch", id: row().id, patch: { iconFile } })}
            onReuse={(iconId) => void store.change({ kind: "reuseIcon", id: row().id, iconId })}
            onDelete={(iconId) => setConfirm({ kind: "deleteIcon", iconId })}
            mount={props.mount}
            onPick={() => bridge.pickCategoryIcon()}
            onUpload={(dataUrl) =>
              store.change({ kind: "upload", id: row().id, dataUrl }).then(() => undefined)
            }
          />
        )}
      </Show>
      <Show when={menu()}>
        {(current) => <ContextMenu {...current()} mount={props.mount()} onClose={() => setMenu(null)} />}
      </Show>
      <Show when={confirm()}>
        {(choice) => (
          <StatusMessage
            source="category-confirm"
            level="warning"
            decision
            actions={[
              { id: "cancel", label: props.workflow("ui.actions.cancel"), run: () => setConfirm(null) },
              {
                id: "confirm",
                label:
                  choice().kind === "reset" ? text("ui.settings.resetCategories") : text("ui.actions.delete"),
                run: () => {
                  const current = choice();
                  setConfirm(null);
                  if (current.kind === "reset")
                    void store.change({ kind: "reset", expectedRevision: store.context()!.catalog.revision });
                  else if (current.kind === "deleteIcon")
                    void store.change({ kind: "deleteIcon", iconId: current.iconId });
                  else void store.change({ kind: "delete", id: current.id });
                }
              }
            ]}
          >
            {choice().kind === "reset"
              ? text("ui.settings.resetCategoriesConfirm") + " " + text("ui.settings.resetCategoriesDetail")
              : choice().kind === "deleteIcon"
                ? text("ui.settings.deleteCustomIconConfirm")
                : text("ui.actions.delete") + ": " + (choice() as { label: string }).label + "?"}
          </StatusMessage>
        )}
      </Show>
      <AdministrationStatus
        error={store.error()}
        saved={store.saved()}
        busy={store.busy()}
        pending={Boolean(store.pending())}
        refreshFailed={store.refreshFailed()}
        workflow={props.workflow}
        onRetry={() => void store.retry()}
        onRefresh={() => void store.refresh()}
      />
    </section>
  );
}

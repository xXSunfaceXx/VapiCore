import { createSignal, createMemo, createEffect, onCleanup, onMount, Show, untrack } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type {
  ManufacturerContext,
  ManufacturerCommand
} from "../../../shared/application/administration-contract";
import type { Language, LabelKey } from "../../labels";
import type { WorkflowText } from "../text";
import type { TableColumn } from "../../components/DataTable";
import { ContextMenu, type MenuAction } from "../../components/ContextMenu";
import { stableRows } from "../../utils/stable-rows";
import { Icon } from "../../components/Icon";
import { StatusMessage } from "../../status/Status";
import { createAdministrationStore } from "./store";
import { AdministrationStatus } from "./AdministrationStatus";
import { AdministrationTable } from "./AdministrationTable";
import { administrationText } from "./text";
import "./administration.css";
type Row = ManufacturerContext["entries"][number] & { draftId?: string };
export function ManufacturerPanel(props: {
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
  const store = createAdministrationStore<ManufacturerContext, ManufacturerCommand["change"]>(
    () => bridge.getManufacturerContext(),
    (command) => bridge.changeManufacturer(command),
    () => props.onCommitted()
  );
  const text = (key: Parameters<ReturnType<typeof administrationText>>[0]) =>
    administrationText(props.language)(key);
  const [code, setCode] = createSignal("");
  const [name, setName] = createSignal("");
  const [draft, setDraft] = createSignal<Row | null>(null);
  const [draftEnabled, setDraftEnabled] = createSignal(true);
  const [source, setSource] = createSignal("all");
  const [invalid, setInvalid] = createSignal(false);
  let codeField: HTMLInputElement | undefined;
  const [deleting, setDeleting] = createSignal<Row | null>(null);
  const [menu, setMenu] = createSignal<{ x: number; y: number; actions: MenuAction[] } | null>(null);
  const rows = createMemo<Row[]>((previous) =>
    stableRows(previous ?? [], store.context()?.entries ?? [], (row) => row.code)
  );
  const filteredRows = createMemo(() =>
    rows().filter((row) => source() === "all" || (source() === "own" ? row.custom : !row.custom))
  );
  const disabled = () =>
    (!store.busy() && store.locked()) || Boolean(store.error()) || deleting() !== null || !store.context();
  createEffect(() => {
    props.onDirty(Boolean(draft() || store.pending()));
    props.onBusy(store.locked());
  });
  onCleanup(() => {
    props.onDirty(false);
    props.onBusy(false);
  });
  onMount(() => void store.load());
  const discardDraft = () => {
    setDraft(null);
    setCode("");
    setName("");
    setInvalid(false);
  };
  const saveDraft = async (validate = false) => {
    if (!draft() || store.locked() || disabled()) return;
    if (!code().trim()) {
      setInvalid(validate || Boolean(name().trim()));
      return;
    }
    if (await store.change({ kind: "save", code: code(), name: name(), enabled: draftEnabled() }))
      discardDraft();
  };
  const leaveDraft = (event: FocusEvent & { currentTarget: HTMLInputElement }) => {
    const target = event.relatedTarget;
    if (
      menu() ||
      (target instanceof Element && target.closest(".manufacturer-panel tbody, .manufacturer-bulk-actions"))
    )
      return;
    void saveDraft();
  };
  const confirmDraft = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void saveDraft(true);
    }
  };
  const retry = async () => {
    const pending = store.pending();
    await store.retry();
    if (pending?.change.kind === "save" && !store.pending() && !store.error()) discardDraft();
  };
  const columns = createMemo<TableColumn<Row>[]>(() => [
    {
      id: "enabled",
      label: "",
      weight: 16,
      value: (row) => (row.enabled ? 1 : 0),
      content: (row) => (
        <input
          type="checkbox"
          aria-label={row.draftId ? text("ui.settings.atfVendorsEnabled") : row.code}
          data-manufacturer-toggle={row.draftId ?? row.code}
          checked={row.draftId ? draftEnabled() : row.enabled}
          disabled={disabled()}
          onChange={(event) => {
            if (row.draftId) setDraftEnabled(event.currentTarget.checked);
            else void store.change({ kind: "toggle", code: row.code, enabled: event.currentTarget.checked });
          }}
          onBlur={(event) => {
            if (row.draftId) leaveDraft(event);
          }}
          onKeyDown={(event) => {
            if (row.draftId) confirmDraft(event);
          }}
        />
      )
    },
    {
      id: "code",
      label: text("ui.settings.atfVendorsAddCode"),
      weight: 23,
      value: (row) => (row.draftId ? code() : row.code),
      content: (row) =>
        row.draftId ? (
          <input
            ref={codeField}
            name="manufacturer-code"
            placeholder="FA"
            aria-label={text("ui.settings.atfVendorsAddCode")}
            aria-invalid={invalid() && !code().trim()}
            maxlength={256}
            required
            value={code()}
            disabled={disabled()}
            onInput={(event) => {
              setInvalid(false);
              setCode(event.currentTarget.value);
            }}
            onBlur={leaveDraft}
            onKeyDown={confirmDraft}
          />
        ) : (
          row.code
        )
    },
    {
      id: "name",
      label: text("ui.settings.atfVendorsAddName"),
      weight: 49,
      value: (row) => (row.draftId ? name() : row.name),
      content: (row) =>
        row.draftId ? (
          <input
            name="manufacturer-full-name"
            placeholder="FlavourArt"
            aria-label={text("ui.settings.atfVendorsAddName")}
            maxlength={256}
            value={name()}
            disabled={disabled()}
            onInput={(event) => {
              setInvalid(false);
              setName(event.currentTarget.value);
            }}
            onBlur={leaveDraft}
            onKeyDown={confirmDraft}
          />
        ) : (
          row.name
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
        <Show when={row.custom}>
          <button
            type="button"
            class="storage-remove"
            aria-label={text("ui.actions.delete")}
            disabled={disabled()}
            onPointerDown={(event) => {
              if (row.draftId) event.preventDefault();
            }}
            onClick={() => (row.draftId ? discardDraft() : setDeleting(row))}
          >
            <Icon name="close" class="button-cross" />
          </button>
        </Show>
      )
    }
  ]);
  return (
    <section class="administration-panel manufacturer-panel" aria-busy={store.busy()} inert={store.busy()}>
      <div class="administration-actions manufacturer-bulk-actions">
        <button
          type="button"
          disabled={disabled()}
          onClick={() => void store.change({ kind: "all", enabled: true })}
        >
          {text("ui.settings.atfVendorsEnableAll")}
        </button>
        <button
          type="button"
          disabled={disabled()}
          onClick={() => void store.change({ kind: "all", enabled: false })}
        >
          {text("ui.settings.atfVendorsDisableAll")}
        </button>
      </div>
      <p class="field-hint">{text("ui.settings.atfVendorsHint")}</p>
      <AdministrationTable<Row>
        rows={filteredRows()}
        rowGroup={(row) => (row.custom ? 0 : 1)}
        filterKey={source()}
        columns={columns()}
        leadingRows={draft() ? [draft()!] : []}
        requiredColumns={draft() ? ["enabled", "code", "name", "delete"] : []}
        rowId={(row) => row.draftId ?? row.code}
        label={text("ui.settings.atfVendorsTitle")}
        language={props.language}
        text={props.text}
        mount={props.mount}
        toolbar={
          <>
            <select
              class="manufacturer-source-filter"
              aria-label={text("ui.settings.atfVendorsSource")}
              value={source()}
              onChange={(event) => setSource(event.currentTarget.value)}
            >
              <option value="all">{text("ui.settings.atfVendorsSourceAll")}</option>
              <option value="own">{text("ui.settings.atfVendorsSourceOwn")}</option>
              <option value="atf">ATF</option>
            </select>
            <button
              type="button"
              class="icon-button"
              data-manufacturer-add
              title={text("ui.settings.atfVendorsAddTitle")}
              aria-label={text("ui.settings.atfVendorsAddAction")}
              disabled={disabled() || !!draft()}
              onClick={() => {
                setCode("");
                setName("");
                setInvalid(false);
                setDraftEnabled(true);
                setDraft({
                  draftId: "draft:" + crypto.randomUUID(),
                  code: "",
                  name: "",
                  custom: true,
                  enabled: true
                });
                queueMicrotask(() => {
                  if (codeField?.isConnected) codeField.focus({ preventScroll: true });
                });
              }}
            >
              <Icon name="add" />
            </button>
          </>
        }
        onContextMenu={(row, point) => {
          if (!disabled() && !store.locked() && row.custom && !row.draftId)
            setMenu({
              ...point,
              actions: [{ label: text("ui.actions.delete"), icon: "remove", run: () => setDeleting(row) }]
            });
        }}
      />
      <Show when={menu()}>
        {(current) => <ContextMenu {...current()} mount={props.mount()} onClose={() => setMenu(null)} />}
      </Show>
      <Show when={deleting()}>
        {(row) => (
          <StatusMessage
            level="warning"
            decision
            source="manufacturer-delete"
            actions={[
              { id: "cancel", label: props.workflow("ui.actions.cancel"), run: () => setDeleting(null) },
              {
                id: "delete",
                label: text("ui.actions.delete"),
                run: () => {
                  const target = row();
                  setDeleting(null);
                  void store.change({ kind: "delete", code: target.code });
                }
              }
            ]}
          >
            {text("ui.actions.delete")}: {row().code} · {row().name}?
          </StatusMessage>
        )}
      </Show>
      <Show when={invalid()}>
        <StatusMessage source="manufacturer-draft" level="error">
          {props.workflow("invalidFields")}
        </StatusMessage>
      </Show>
      <AdministrationStatus
        error={store.error()}
        saved={store.saved()}
        busy={store.busy()}
        pending={Boolean(store.pending())}
        refreshFailed={store.refreshFailed()}
        workflow={props.workflow}
        onRetry={() => void retry()}
        onRefresh={() => void store.refresh()}
      />
    </section>
  );
}

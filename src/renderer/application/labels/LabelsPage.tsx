import { createSignal, createMemo, createEffect, onCleanup, onMount, untrack, For, Show } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { WorkspacePreferences } from "../../../shared/application/workspace-contract";
import {
  maxLabelTemplates,
  maxLabelParts,
  templateKey,
  type LabelTemplateCommand,
  type LabelTemplates
} from "../../../shared/application/label-templates";
import { SaveButton } from "../../components/SaveButton";
import { StatusMessage } from "../../status/Status";
import { formatDecimal } from "../../format-number";
import { createAdministrationStore } from "../administration/store";
import { AdministrationStatus } from "../administration/AdministrationStatus";
import type { WorkflowText } from "../text";
import { createLabelEditor } from "./editor";
import { draw } from "./draw";
import { formats, storedTemplate, type Paper } from "./layout";
import { setupPrint } from "./printing";
import { labelText, type LabelKey, type LabelText } from "./text";
import { EntryMenu } from "./EntryMenu";
import { Glyph } from "./icons";
import { Popup } from "./controls";
import { Toolbar } from "./Toolbar";
import { LabelCanvas } from "./LabelCanvas";
import type { LabelEntry, LabelSession } from "./entry";
import "./labels.css";

export function LabelsPage(props: {
  bridge: ProfileBridge;
  preferences: WorkspacePreferences;
  workflow: WorkflowText;
  blocked: boolean;
  initial: LabelEntry | null;
  session: LabelSession;
  mount: () => HTMLElement;
  onBusy: (value: boolean) => void;
}) {
  const language = () => props.preferences.language;
  const t: LabelText = (key, v) => labelText(language())(key, v);
  const [message, setMessage] = createSignal<LabelKey | null>(null, { equals: false });
  const notice = (key: LabelKey) => setMessage(key);
  const [loading, setLoading] = createSignal(false);
  const [deleting, askDelete] = createSignal<string | null>(null);
  const [pixels, setPixels] = createSignal(8);
  const ed = createLabelEditor(
    untrack(() => props.session),
    t,
    notice
  );
  const store = createAdministrationStore<LabelTemplates, LabelTemplateCommand["change"]>(
    () => props.bridge.getLabelTemplates(),
    (command) => props.bridge.changeLabelTemplate(command),
    async () => {}
  );
  onMount(() => void store.load());
  const writing = () => store.pending() !== null;
  const blocked = () => props.blocked || writing() || !!deleting();
  const busy = () => blocked() || loading();
  const templates = () => store.context()?.templates ?? [];
  const match = () => templates().find((v) => templateKey(v.title) === templateKey(ed.layout().title));
  const canUpdate = () => !!match() && JSON.stringify(match()) === JSON.stringify(ed.draft().template);
  const saveText = () => t(canUpdate() ? "update" : "save");
  let input!: HTMLInputElement;
  function committed(change: LabelTemplateCommand["change"]) {
    if (change.kind === "delete") {
      ed.deleted(change.title);
      notice("deleted");
    } else {
      const saved = templates().find((v) => v.title === change.template.title);
      if (saved) ed.saved(saved);
      setMessage(null);
    }
  }
  async function mutate(change: LabelTemplateCommand["change"], confirm?: () => void) {
    if (busy() || store.locked()) return;
    if (await store.change(change)) {
      committed(change);
      confirm?.();
    }
  }
  async function retry() {
    const pending = store.pending();
    await store.retry();
    if (pending && !store.error()) committed(pending.change);
  }
  function save(confirm?: () => void) {
    ed.endEdit();
    const template = storedTemplate(ed.layout());
    if (!template.title) {
      input.focus();
      return notice("needName");
    }
    if (match() && !canUpdate()) {
      input.select();
      return notice("duplicate");
    }
    if (!match() && templates().length >= maxLabelTemplates) return notice("maxTemplates");
    if (template.items.some((i) => i.k === "frei" && !i.text?.trim())) return notice("missing");
    void mutate({ kind: "save", template, overwrite: canUpdate() }, confirm);
  }
  const drawing = createMemo(() =>
    draw(ed.draft(), ed.active(), ed.editing(), pixels(), ed.mode(), t, ed.qr())
  );
  const warning = (): LabelKey | null => {
    const result = drawing();
    return (
      result.issue ??
      (result.coveredQr ? "qrOverlap" : result.lightQr ? "qrLight" : result.dense ? "qrDense" : null)
    );
  };
  const printer = untrack(() => setupPrint(ed, drawing, busy, props.bridge, notice));
  createEffect(() => props.onBusy(writing() || printer.pending()));
  onCleanup(() => props.onBusy(false));
  const measure = (p: Paper) =>
    formatDecimal(p.width, language()) + " × " + formatDecimal(p.height, language()) + " mm";
  const volume = (p: Paper) => (p.ml === 1000 ? "1 L" : p.ml + " ml");
  const formatLabel = () => {
    const l = ed.layout();
    const f = formats.find((p) => p.width === l.width && p.height === l.height);
    return (ed.draft().template?.title ?? (f ? volume(f) : t("custom"))) + " · " + measure(l);
  };
  return (
    <>
      <section class="labels-page" aria-label={t("label")} inert={blocked() || printer.pending()}>
        <div class="label-selectors">
          <EntryMenu
            bridge={props.bridge}
            language={language()}
            editor={ed}
            initial={props.initial}
            session={props.session}
            t={t}
            mount={props.mount}
            blocked={blocked()}
            busy={setLoading}
            notice={notice}
          />
          <Popup
            kind="formats"
            label={t("formats")}
            mount={props.mount}
            disabled={busy()}
            trigger={
              <>
                <small>{t("formats")}</small>
                <span>{formatLabel()}</span>
                <Glyph name="arrow" />
              </>
            }
          >
            {(close) => (
              <>
                <For each={formats}>
                  {(f) => (
                    <button
                      onClick={() => {
                        ed.paper(f);
                        close();
                      }}
                    >
                      <span>{volume(f)}</span>
                      <small>{measure(f)}</small>
                    </button>
                  )}
                </For>
                <strong>{t("own")}</strong>
                <For
                  each={templates()}
                  fallback={<small>{t(store.busy() ? "loading" : "noTemplates")}</small>}
                >
                  {(template) => (
                    <div class="label-saved">
                      <button
                        title={template.title}
                        onClick={() => {
                          ed.useTemplate(template);
                          close();
                        }}
                      >
                        <span>{template.title}</span>
                        <small>{measure(template)}</small>
                      </button>
                      <button
                        class="label-remove"
                        title={t("delete")}
                        aria-label={t("delete") + " · " + template.title}
                        disabled={!!store.error()}
                        onClick={() => {
                          close();
                          askDelete(template.title);
                        }}
                      >
                        <Glyph name="close" />
                      </button>
                    </div>
                  )}
                </For>
              </>
            )}
          </Popup>
          <button
            class="label-pdf"
            title={t("savePdf") + " · " + measure(ed.layout())}
            aria-label={t("savePdf")}
            disabled={!printer.ready()}
            onClick={() => void printer.print("pdf")}
          >
            <Glyph name="download" />
            PDF
          </button>
          <button
            class="label-print"
            title={t("printDialog")}
            disabled={!printer.ready()}
            onClick={() => void printer.print()}
          >
            <Glyph name="printer" />
            {t("print")}
          </button>
        </div>
        <div class="label-studio" inert={loading()}>
          <Toolbar
            editor={ed}
            t={t}
            language={language()}
            mount={props.mount}
            testPrint={() => void printer.print("test")}
            canPrint={printer.ready()}
          >
            <input
              ref={input}
              value={ed.layout().title}
              aria-label={t("title")}
              placeholder={t("title")}
              maxLength={40}
              onInput={(e) => ed.update({ title: e.currentTarget.value }, false)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.isComposing && !e.repeat) save();
              }}
            />
            <SaveButton
              type="button"
              class="icon-button"
              disabled={busy() || !!store.error() || !store.context()}
              title={saveText()}
              aria-label={saveText()}
              onSave={save}
            />
          </Toolbar>
          <LabelCanvas editor={ed} t={t} drawing={drawing()} pixels={pixels()} scale={setPixels} />
        </div>
      </section>
      <Show when={warning()}>
        {(key) => (
          <StatusMessage
            source="label-drawing"
            active={!!drawing().issue}
            level={drawing().issue ? "error" : "warning"}
          >
            {t(key())}
          </StatusMessage>
        )}
      </Show>
      <Show when={message()} keyed>
        {(key) => (
          <StatusMessage
            source="label-notice"
            transient
            level={key === "deleted" || key === "pdfSaved" ? "success" : "warning"}
          >
            {t(key, { count: key === "maxParts" ? maxLabelParts : maxLabelTemplates })}
          </StatusMessage>
        )}
      </Show>
      <Show when={deleting()}>
        {(title) => (
          <StatusMessage
            source="label-delete"
            level="warning"
            decision
            actions={[
              { id: "cancel", label: props.workflow("ui.actions.cancel"), run: () => askDelete(null) },
              {
                id: "confirm",
                label: t("delete"),
                danger: true,
                run: () => {
                  const name = title();
                  askDelete(null);
                  void mutate({ kind: "delete", title: name });
                }
              }
            ]}
          >
            {t("confirm", { title: title() })}
          </StatusMessage>
        )}
      </Show>
      <AdministrationStatus
        error={store.error()}
        saved={store.saved() && message() !== "deleted"}
        busy={store.busy()}
        pending={writing()}
        refreshFailed={store.refreshFailed()}
        workflow={props.workflow}
        onRetry={() => void retry()}
        onRefresh={() => void store.refresh()}
      />
    </>
  );
}

import { SaveButton } from "../../components/SaveButton";
import { LanguageOption } from "../../components/LanguageOption";
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import {
  importTemplateFields,
  type ImportTemplateField,
  type ImportTemplateKind
} from "../../../shared/application/import-template";
import {
  APP_BUNDLED_LANGUAGE_OPTIONS,
  languageName,
  normalizeBundledLanguage,
  type BundledLanguage
} from "../../../shared/language";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { SettingsLayout } from "../../components/SettingsPage";
import { SettingsExplanation } from "../../components/SettingsExplanation";
import { createSelectBinding } from "../../components/createSelectBinding";
import { messages, type Language } from "../../labels";
import { StatusMessage } from "../../status/Status";
import { createOperation } from "../operation";
import { importTemplateText } from "./text";
import "./import-templates.css";

export function ImportTemplatesSettings(props: {
  language: Language;
  onDownload: (request: { kind: ImportTemplateKind; language: BundledLanguage }) => Promise<boolean>;
  disabled?: boolean;
  onBusy?: (busy: boolean) => void;
}) {
  const operation = createOperation();
  const [kind, setKind] = createSignal<ImportTemplateKind>("ingredients");
  const [chosenLanguage, setChosenLanguage] = createSignal<BundledLanguage>();
  const templateLanguage = () => chosenLanguage() ?? normalizeBundledLanguage(props.language);
  const text = (key: Parameters<ReturnType<typeof importTemplateText>>[0]) =>
    importTemplateText(props.language)(key);
  const [saved, setSaved] = createSignal(false);
  const disabled = () => Boolean(props.disabled || operation.busy());
  let disposed = false;
  createEffect(() => props.onBusy?.(operation.busy()));
  onCleanup(() => {
    disposed = true;
    props.onBusy?.(false);
  });
  const fields = createMemo(() => importTemplateFields(kind(), templateLanguage()));
  const columns = createMemo<TableColumn<ImportTemplateField>[]>(() => [
    {
      id: "header",
      label: text("columnHeader"),
      weight: 2,
      sortable: false,
      value: (field) => field.header,
      content: (field) => (
        <span class="import-template-field-name">
          <code>{field.header}</code>
          <Show when={field.required}>
            <span class="import-template-required" title={text("required")} aria-label={text("required")}>
              *
            </span>
          </Show>
        </span>
      )
    },
    {
      id: "example",
      label: text("columnExample"),
      weight: 1,
      sortable: false,
      value: (field) => field.example,
      content: (field) => <span class="import-template-example-value">{field.example}</span>
    },
    {
      id: "meaning",
      label: text("columnMeaning"),
      weight: 3,
      sortable: false,
      value: (field) => text(`meaning_${field.key}`),
      content: (field) => <span class="import-template-meaning">{text(`meaning_${field.key}`)}</span>
    }
  ]);
  const download = (confirm?: () => void) => {
    if (disabled()) return;
    const request = { kind: kind(), language: templateLanguage() };
    setSaved(false);
    void operation.runAction(async () => {
      const result = await props.onDownload(request);
      if (!disposed) {
        setSaved(result);
        if (result) confirm?.();
      }
    });
  };
  return (
    <SettingsLayout title={text("title")}>
      <div class="import-template-settings" data-flow="import-templates" aria-busy={operation.busy()}>
        <p class="field-hint">{text("intro")}</p>
        <div class="import-template-controls">
          <label class="settings-field">
            <span>{text("templateType")}</span>
            <select
              name="import-template-kind"
              value={kind()}
              disabled={disabled()}
              onChange={(event) => setKind(event.currentTarget.value as ImportTemplateKind)}
            >
              <option value="ingredients">{text("ingredientTemplate")}</option>
              <option value="recipes">{text("recipeTemplate")}</option>
            </select>
          </label>
          <label class="settings-field">
            <span>{text("templateLanguage")}</span>
            <select
              ref={createSelectBinding(templateLanguage, () => APP_BUNDLED_LANGUAGE_OPTIONS)}
              name="import-template-language"
              value={templateLanguage()}
              disabled={disabled()}
              onChange={(event) => setChosenLanguage(event.currentTarget.value as BundledLanguage)}
            >
              <For each={APP_BUNDLED_LANGUAGE_OPTIONS}>
                {(language) => <LanguageOption code={language} label={languageName(language)} />}
              </For>
            </select>
          </label>
        </div>
        <SaveButton
          type="button"
          class="import-template-download"
          data-download-template
          disabled={disabled()}
          onSave={download}
        >
          <span>{text("download")}</span>
        </SaveButton>
        <ol class="import-template-steps">
          <For each={["stepColumns", "stepCsv", "stepImport"] as const}>
            {(step, index) => (
              <li>
                <span class="import-template-step-number" aria-hidden="true">
                  {index() + 1}
                </span>
                <span>{text(step)}</span>
              </li>
            )}
          </For>
        </ol>
        <SettingsExplanation title={text("explanation")}>
          <section data-import-template-instructions aria-label={text("importHowTitle")}>
            <h2>{text("importHowTitle")}</h2>
            <p class="field-hint">{text("importHowHint")}</p>
          </section>
          <p class="field-hint">{text(kind() === "ingredients" ? "ingredientHint" : "recipeHint")}</p>
          <Show when={kind() === "ingredients"}>
            <p class="field-hint">{text("storageHint")}</p>
            <p class="field-hint">{text("packageHint")}</p>
          </Show>
        </SettingsExplanation>
        <section class="import-template-example" aria-label={text("exampleTitle")}>
          <h2>{text("exampleTitle")}</h2>
          <DataTable
            label={text("exampleTitle")}
            rows={fields()}
            columns={columns()}
            rowId={(field) => field.key}
            language={props.language}
            text={(key) => messages[props.language][key]}
            fixedWidths
            fitColumnHeaders
          />
          <p class="field-hint import-template-required-hint">{text("requiredHint")}</p>
        </section>
        <p class="field-hint">{text("languageHint")}</p>
        <p class="field-hint">{text("catalogHint")}</p>
      </div>
      <Show when={operation.error()}>
        <StatusMessage source="import-template-error" level="error">
          {text("saveFailed")}
        </StatusMessage>
      </Show>
      <Show when={saved() && !operation.busy() && !operation.error()}>
        <StatusMessage source="import-template-saved" level="success">
          {text("saved")}
        </StatusMessage>
      </Show>
    </SettingsLayout>
  );
}

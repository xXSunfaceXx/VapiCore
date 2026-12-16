import { LanguageOption } from "../../components/LanguageOption";
import {
  languageName,
  APP_UI_LANGUAGE_OPTIONS,
  APP_BUNDLED_LANGUAGE_OPTIONS
} from "../../../shared/language";
import { createMemo, createSignal, For, Show } from "solid-js";
import { isBundledLanguage } from "../../../shared/language";
import type { TranslationEntry } from "../../../shared/user-translations";
import type { Language, LabelKey } from "../../labels";
import { SettingsLayout } from "../../components/SettingsPage";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { ContextMenu, type MenuAction } from "../../components/ContextMenu";
import { Icon } from "../../components/Icon";
import { createSelectBinding } from "../../components/createSelectBinding";
import type { TranslationStore } from "./store";
import type { TranslationText } from "./text";
import "./translations.css";

export function TranslationSettings(props: {
  store: TranslationStore;
  language: Language;
  onLanguage: (language: Language) => void;
  text: TranslationText;
  labels: (key: LabelKey) => string;
  mount: () => HTMLElement;
}) {
  const [target, setTarget] = createSignal<Language>("it");
  const [menu, setMenu] = createSignal<{ x: number; y: number; actions: MenuAction[] } | null>(null);
  const choices = createMemo(() => [
    ...APP_BUNDLED_LANGUAGE_OPTIONS.map((code) => ({ code, name: languageName(code) })),
    ...props.store.data().entries.map((entry) => ({
      code: entry.pack.language,
      name: entry.pack.name + " · " + props.text("ui.translations.custom")
    }))
  ]);
  const selection = createSelectBinding(
    () => props.language,
    () => choices()
  );
  const summary = (entry: TranslationEntry) =>
    [
      entry.missing
        ? props.text("ui.translations.missing", { count: entry.missing })
        : props.text("ui.translations.complete"),
      entry.ignored ? props.text("ui.translations.ignored", { count: entry.ignored }) : "",
      entry.outdated ? props.text("ui.translations.outdated") : ""
    ]
      .filter(Boolean)
      .join(" ");
  const columns = createMemo<TableColumn<TranslationEntry>[]>(() => [
    { id: "name", label: props.labels("name"), weight: 38, value: (entry) => entry.pack.name },
    { id: "language", label: props.labels("language"), weight: 22, value: (entry) => entry.pack.language },
    { id: "status", label: props.text("ui.translations.coverage"), weight: 40, value: summary }
  ]);
  return (
    <SettingsLayout title={props.text("ui.translations.title")} icon="languageTranslation">
      <div class="translation-settings" data-flow="translation-settings">
        <label class="settings-field">
          {props.labels("language")}
          <select
            ref={selection}
            name="translation-language"
            value={props.language}
            disabled={props.store.active()}
            onChange={(event) => props.onLanguage(event.currentTarget.value as Language)}
          >
            <For each={choices()}>
              {(choice) => <LanguageOption code={choice.code} label={choice.name} />}
            </For>
          </select>
        </label>
        <div class="translation-actions">
          <button
            type="button"
            name="translation-import"
            disabled={props.store.active()}
            onClick={() => void props.store.pick()}
          >
            <Icon name="import" />
            {props.text("ui.translations.import")}
          </button>
          <button
            type="button"
            name="translation-refresh"
            disabled={props.store.active()}
            onClick={() => void props.store.retry()}
          >
            {props.text("ui.translations.retry")}
          </button>
        </div>
        <Show
          when={props.store.data().entries.length}
          fallback={<p class="field-hint">{props.text("ui.translations.empty")}</p>}
        >
          <DataTable
            label={props.text("ui.translations.title")}
            rows={props.store.data().entries}
            rowId={(entry) => entry.pack.language}
            columns={columns()}
            language={props.language}
            text={props.labels}
            onContextMenu={(entry, position) => {
              if (!props.store.active())
                setMenu({
                  ...position,
                  actions: [
                    {
                      label: props.text("ui.translations.replace"),
                      icon: "import",
                      run: () => void props.store.pick(entry.pack.language)
                    },
                    {
                      label: props.text("ui.translations.remove"),
                      icon: "remove",
                      run: () => props.store.remove(entry)
                    }
                  ]
                });
            }}
          />
        </Show>
        <section>
          <h2>{props.text("ui.translations.template")}</h2>
          <p class="field-hint">{props.text("ui.translations.templateHint")}</p>
          <label class="settings-field">
            {props.text("ui.translations.templateLanguage")}
            <select
              name="translation-target"
              value={target()}
              disabled={props.store.active()}
              onChange={(event) => setTarget(event.currentTarget.value as Language)}
            >
              <For each={APP_UI_LANGUAGE_OPTIONS.filter((code) => !isBundledLanguage(code))}>
                {(code) => <LanguageOption code={code} label={`${languageName(code)} · ${code}`} />}
              </For>
            </select>
          </label>
          <button
            type="button"
            name="translation-export"
            disabled={props.store.active()}
            onClick={() => void props.store.export(target())}
          >
            <Icon name="export" />
            {props.text("ui.translations.export")}
          </button>
        </section>
        <Show when={menu()}>
          {(value) => <ContextMenu {...value()} mount={props.mount()} onClose={() => setMenu(null)} />}
        </Show>
      </div>
    </SettingsLayout>
  );
}

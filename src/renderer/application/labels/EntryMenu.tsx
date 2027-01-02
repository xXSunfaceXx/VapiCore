import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  on,
  onCleanup,
  Show,
  untrack
} from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import { AnchoredMenu } from "../../components/AnchoredMenu";
import { createScrollLoader } from "../../components/createScrollLoader";
import { createSelectBinding } from "../../components/createSelectBinding";
import type { Language } from "../../labels";
import type { LabelEditor } from "./editor";
import type { LabelEntry, LabelSession } from "./entry";
import { Glyph } from "./icons";
import { filterLabelOptions, listLabelOptions, loadLabelSource, type LabelOption } from "./sources";
import type { LabelKey, LabelText } from "./text";
import "./entry-menu.css";

type Props = {
  bridge: ProfileBridge;
  language: Language;
  editor: LabelEditor;
  initial: LabelEntry | null;
  session: LabelSession;
  t: LabelText;
  mount: () => HTMLElement;
  blocked: boolean;
  busy: (value: boolean) => void;
  notice: (key: LabelKey) => void;
};

const kinds = ["ingredient", "recipe", "premix", "liquid"] as const;
const caption = (item: LabelOption) => [item.name, item.batch].filter(Boolean).join(" · ");

function EntryChoices(
  props: Pick<Props, "bridge" | "language" | "t" | "editor"> & {
    batches: LabelOption[];
    onChoose: (option: LabelOption | null, fromContext: boolean) => void;
  }
) {
  const [kind, setKind] = createSignal<LabelEntry["kind"]>(
    untrack(() => props.batches[0]?.kind ?? props.editor.source()?.kind ?? "recipe")
  );
  const [query, setQuery] = createSignal("");
  const [maker, setMaker] = createSignal("");
  const [rows, setRows] = createSignal<LabelOption[]>([]);
  const [loading, setLoading] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const [limit, setLimit] = createSignal(50);
  const chooseBatch = () => props.batches.length > 0;
  createEffect(() => {
    if (chooseBatch()) {
      setRows(props.batches);
      return;
    }
    let active = true;
    onCleanup(() => {
      active = false;
    });
    const language = props.language;
    setRows([]);
    setFailed(false);
    setLoading(true);
    void listLabelOptions(props.bridge, kind(), language)
      .then((items) => {
        if (!active) return;
        const collator = new Intl.Collator(language, { numeric: true, sensitivity: "base" });
        setRows(
          items.sort(
            (left, right) =>
              collator.compare(left.name, right.name) ||
              collator.compare(left.manufacturer, right.manufacturer)
          )
        );
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
  });
  const matches = createMemo(() => filterLabelOptions(rows(), query(), maker()));
  const scroll = createScrollLoader({
    ready: () => limit() < matches().length,
    reset: matches,
    version: limit,
    load: () => setLimit((value) => value + 50)
  });
  createEffect(on(matches, () => setLimit(50)));
  const isSelected = (item: LabelOption) => {
    const selected = props.editor.source();
    return selected?.kind === item.kind && selected.id === item.id && selected.batch === item.batch;
  };
  return (
    <>
      <Show
        when={chooseBatch()}
        fallback={
          <div class="ingredient-picker-tools label-entry-filters">
            <select
              ref={createSelectBinding(kind, () => kinds)}
              aria-label={props.t("type")}
              value={kind()}
              onChange={(event) => {
                const next = kinds.find((option) => option === event.currentTarget.value);
                if (!next) return;
                setKind(next);
                setMaker("");
                setQuery("");
              }}
            >
              <For each={kinds}>{(item) => <option value={item}>{props.t(item)}</option>}</For>
            </select>
            <input
              type="search"
              autocomplete="off"
              maxLength={260}
              aria-label={props.t("search")}
              placeholder={props.t("search")}
              value={query()}
              onInput={(event) => setQuery(event.currentTarget.value)}
            />
            <input
              type="search"
              autocomplete="off"
              maxLength={120}
              disabled={kind() !== "ingredient"}
              on:pointerdown={(event) => {
                if (!event.currentTarget.disabled) return;
                event.preventDefault();
                event.stopPropagation();
              }}
              aria-label={props.t("manufacturer")}
              placeholder={props.t("manufacturer")}
              value={maker()}
              onInput={(event) => setMaker(event.currentTarget.value)}
            />
          </div>
        }
      >
        <strong>{props.t("chooseBatch")}</strong>
        <input
          type="search"
          autocomplete="off"
          maxLength={260}
          aria-label={props.t("charge")}
          placeholder={props.t("charge")}
          value={query()}
          onInput={(event) => setQuery(event.currentTarget.value)}
        />
      </Show>
      <ul class="ingredient-picker-list" ref={scroll} aria-busy={loading()}>
        <For
          each={matches().slice(0, limit())}
          fallback={
            <li class="label-entry-state">
              {props.t(loading() ? "loading" : failed() ? "unavailable" : "none")}
            </li>
          }
        >
          {(item) => (
            <li>
              <button
                type="button"
                class="ingredient-picker-option"
                aria-pressed={isSelected(item)}
                title={[item.manufacturer, caption(item), item.detail].filter(Boolean).join(" · ")}
                onClick={() => props.onChoose(item, chooseBatch())}
              >
                <span>{[item.manufacturer, item.name].filter(Boolean).join(" · ")}</span>
                <Show when={item.batch}>
                  <b>{item.batch}</b>
                </Show>
                <Show when={item.detail}>
                  <small>{item.detail}</small>
                </Show>
              </button>
            </li>
          )}
        </For>
      </ul>
      <button type="button" class="ingredient-picker-clear" onClick={() => props.onChoose(null, false)}>
        {props.t("blank")}
      </button>
    </>
  );
}

export function EntryMenu(props: Props) {
  let trigger!: HTMLButtonElement;
  let request = 0;
  let handled: LabelEntry | undefined;
  const id = createUniqueId();
  const [loading, setLoading] = createSignal(false);
  const [menu, setMenu] = createSignal<LabelOption[] | null>(null);
  const close = (restoreFocus = false) => {
    setMenu(null);
    if (restoreFocus && trigger.isConnected) trigger.focus({ preventScroll: true });
  };
  const load = async (target: LabelEntry, fromContext: boolean) => {
    const ticket = ++request;
    const unavailable = () => {
      if (ticket !== request) return;
      // Never leave an older entry ready to print after a failed selection.
      // clear() keeps its draft in the editor's undo history.
      if (props.editor.source()) props.editor.clear();
      props.notice("unavailable");
    };
    setLoading(true);
    props.busy(true);
    if (fromContext) {
      props.session.target = target;
      if (props.editor.source() || props.editor.layout().items.length) props.editor.clear();
    }
    try {
      const source = await loadLabelSource(props.bridge, target, props.language);
      if (ticket !== request) return;
      if (source) {
        props.editor.load(source, fromContext);
        return;
      }
      if (fromContext && !target.batch) {
        const options = await listLabelOptions(props.bridge, target.kind, props.language);
        if (ticket !== request) return;
        const batches = options.filter((item) => item.id === target.id && item.batch);
        if (batches.length > 1) {
          setMenu(batches);
          return;
        }
      }
      unavailable();
    } catch {
      unavailable();
    } finally {
      if (ticket === request) {
        props.session.target = null;
        setLoading(false);
        props.busy(false);
      }
    }
  };
  const choose = (option: LabelOption | null, fromContext: boolean) => {
    if (props.blocked || loading()) return;
    close(true);
    if (option) void load(option, fromContext);
    else props.editor.clear();
  };
  createEffect(() => {
    if (props.blocked) return close();
    const target = props.initial ?? props.session.target;
    if (!target || target === handled) return;
    handled = target;
    close();
    untrack(() => void load(target, true));
  });
  onCleanup(() => {
    request++;
    if (loading()) props.busy(false);
  });
  const title = () => {
    const source = props.editor.source();
    return loading() ? props.t("loading") : source ? caption(source) : props.t("blank");
  };
  return (
    <>
      <button
        ref={trigger}
        class="label-picker"
        type="button"
        title={title()}
        aria-haspopup="dialog"
        aria-expanded={menu() !== null}
        aria-controls={menu() ? id : undefined}
        disabled={props.blocked || loading()}
        onClick={() => (menu() ? close() : setMenu([]))}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !props.blocked && !loading()) {
            event.preventDefault();
            setMenu([]);
          }
        }}
      >
        <small>{props.t("source")}</small>
        <span>{title()}</span>
        <Glyph name="arrow" />
      </button>
      <Show when={menu()}>
        {(batches) => (
          <AnchoredMenu
            id={id}
            label={props.t("source")}
            class="label-entry-menu"
            trigger={trigger}
            mount={props.mount}
            width={batches().length ? 304 : 428}
            optionSelector=".ingredient-picker-option, .ingredient-picker-clear"
            onClose={close}
          >
            <EntryChoices
              bridge={props.bridge}
              language={props.language}
              editor={props.editor}
              batches={batches()}
              onChoose={choose}
              t={props.t}
            />
          </AnchoredMenu>
        )}
      </Show>
    </>
  );
}

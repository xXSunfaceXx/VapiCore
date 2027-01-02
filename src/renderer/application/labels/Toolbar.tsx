import { createSignal, createMemo, For, Show, untrack, type JSX } from "solid-js";
import options from "../../../shared/application/category-icon-options.json";
import { formatDecimal } from "../../format-number";
import type { Language } from "../../labels";
import { iconPickerText, type IconPickerKey } from "../administration/icon-picker-text";
import { Popup, Tool, Measure } from "./controls";
import { Glyph } from "./icons";
import type { LabelEditor } from "./editor";
import type { LabelText } from "./text";
import { fieldChoices, graphics, partName } from "./layout";

type MenuProps = { editor: LabelEditor; t: LabelText; language: Language; close: () => void };
function Symbols(props: MenuProps) {
  const [query, search] = createSignal("");
  const name = (key: string) => iconPickerText(props.language)(key as IconPickerKey);
  const choices = createMemo(() => {
    const q = query().trim().toLowerCase();
    return options.choices.filter((c) => !q || name(c.labelKey).toLowerCase().includes(q));
  });
  return (
    <>
      <input
        type="search"
        value={query()}
        aria-label={props.t("iconSearch")}
        placeholder={props.t("iconSearch")}
        onInput={(e) => search(e.currentTarget.value)}
      />
      <div class="label-symbols">
        <For each={choices()} fallback={<span>{props.t("none")}</span>}>
          {(choice) => (
            <button
              title={name(choice.labelKey)}
              onClick={() => {
                props.editor.add("symbol", { icon: choice.assetPath });
                props.close();
              }}
            >
              <img
                src={import.meta.env.BASE_URL + choice.assetPath}
                alt={name(choice.labelKey)}
                loading="lazy"
                width="32"
                height="32"
              />
            </button>
          )}
        </For>
      </div>
    </>
  );
}

function QrMenu(props: MenuProps) {
  const ed = untrack(() => props.editor),
    t = untrack(() => props.t);
  const current = () => ed.layout().items.find((i) => i.k === "qr");
  const [data, edit] = createSignal(untrack(() => current()?.payload ?? ""));
  function use(payload?: string) {
    ed.add("qr", { payload });
    props.close();
  }
  return (
    <>
      <Show when={ed.source()?.qr} fallback={<small>{t("noQr")}</small>}>
        <button onClick={() => use()}>
          <Glyph name="qr" />
          {t(ed.source()?.kind === "ingredient" ? "useIngredient" : "useRecipe")}
        </button>
        <For each={ed.source()?.flavours}>
          {(f) => (
            <small>
              {f.manufacturer} · {f.name} · {formatDecimal(f.percent, props.language)} %
            </small>
          )}
        </For>
      </Show>
      <strong>{t("ownQr")}</strong>
      <textarea
        rows={3}
        value={data()}
        maxLength={240}
        placeholder={t("qrHint")}
        aria-label={t("ownQr")}
        onInput={(e) => edit(e.currentTarget.value)}
      />
      <button disabled={!data().trim()} onClick={() => use(data().trim())}>
        {t(current() ? "replace" : "insert")}
      </button>
    </>
  );
}

const palette = [
  "#141e30",
  "#505e74",
  "#ffffff",
  "#536ee5",
  "#008d90",
  "#01945c",
  "#eaa720",
  "#dd5931",
  "#ce2754",
  "#8c44ce"
];
export function Toolbar(props: {
  editor: LabelEditor;
  t: LabelText;
  language: Language;
  mount: () => HTMLElement;
  children: JSX.Element;
  testPrint: () => void;
  canPrint: boolean;
}) {
  const ed = untrack(() => props.editor),
    t = untrack(() => props.t),
    part = ed.part;
  const isText = () => {
    const p = part();
    return !!p && !graphics.has(p.k);
  };
  function changeColor(key: "ink" | "fill" | "accent", color?: string) {
    if (key === "accent") ed.update({ color: color ?? null });
    else if (key === "fill") ed.patch({ bg: color });
    else ed.patch({ ink: color });
  }
  function currentColor(key: "ink" | "fill" | "accent") {
    if (key === "accent") return ed.layout().color;
    return key === "ink" ? part()?.ink : part()?.bg;
  }
  return (
    <div class="label-tools">
      <div>
        <Popup kind="blocks" label={t("blocks")} mount={props.mount} trigger={<Glyph name="blocks" />}>
          {(close) => (
            <For each={fieldChoices(ed.source())}>
              {(k) => (
                <button
                  onClick={() => {
                    ed.add(k);
                    close();
                  }}
                >
                  {partName(k, ed.source(), t)}
                  <Show when={ed.visible().some((p) => p.k === k)}>
                    <Glyph name="check" />
                  </Show>
                </button>
              )}
            </For>
          )}
        </Popup>
        <Tool name="text" label={t("frei")} click={() => ed.add("frei")} />
        <Popup kind="symbols" label={t("symbol")} mount={props.mount} trigger={<Glyph name="symbol" />}>
          {(close) => <Symbols {...props} close={close} />}
        </Popup>
        <Popup kind="qr" label={t("qr")} mount={props.mount} trigger={<Glyph name="qr" />}>
          {(close) => <QrMenu {...props} close={close} />}
        </Popup>
      </div>
      <div>
        <Tool name="undo" label={t("undo")} disabled={!ed.history().undo} click={() => ed.restore()} />
        <Tool name="redo" label={t("redo")} disabled={!ed.history().redo} click={() => ed.restore(true)} />
      </div>
      <div>
        <div class="label-size" role="group" aria-label={t("size")}>
          <Tool
            name="minus"
            label={t("minus")}
            disabled={!part()}
            click={() => ed.resize(part()!.size - 0.5)}
          />
          <Show when={part()} fallback={<Glyph name="size" />}>
            {(p) => (
              <Measure
                label={t("size")}
                range={ed.sizeRange(p())}
                step={0.5}
                value={p().size}
                unit={graphics.has(p().k) ? "mm" : "pt"}
                commit={(n) => ed.resize(n)}
              />
            )}
          </Show>
          <Tool
            name="plus"
            label={t("plus")}
            disabled={!part()}
            click={() => ed.resize(part()!.size + 0.5)}
          />
        </div>
        <Tool
          name="bold"
          label={t("bold")}
          active={!!part()?.bold}
          disabled={!isText()}
          click={() => ed.patch({ bold: !part()!.bold })}
        />
        <Tool
          name="italic"
          label={t("italic")}
          active={!!part()?.italic}
          disabled={!isText()}
          click={() => ed.patch({ italic: !part()!.italic })}
        />
      </div>
      <div>
        <For each={["ink", "fill", "accent"] as const}>
          {(key) => (
            <Popup
              kind="palette"
              label={t(key)}
              mount={props.mount}
              disabled={key !== "accent" && (!part() || (key === "fill" && part()?.k === "qr"))}
              trigger={
                <>
                  <Glyph name={key} />
                  <i style={{ background: currentColor(key) ?? "transparent" }} />
                </>
              }
            >
              {(close) => (
                <>
                  <strong>{t(key)}</strong>
                  <div class="label-palette">
                    <For each={palette}>
                      {(hex) => (
                        <button
                          title={hex}
                          aria-label={hex}
                          style={{ background: hex }}
                          onClick={() => {
                            changeColor(key, hex);
                            close();
                          }}
                        />
                      )}
                    </For>
                  </div>
                  <label>
                    {t("ownColor")}
                    <input
                      type="color"
                      value={currentColor(key) ?? "#536ee5"}
                      onChange={(e) => changeColor(key, e.currentTarget.value)}
                    />
                  </label>
                  <button
                    onClick={() => {
                      changeColor(key);
                      close();
                    }}
                  >
                    {t(key === "accent" ? "noStripe" : key === "ink" ? "original" : "transparent")}
                  </button>
                </>
              )}
            </Popup>
          )}
        </For>
      </div>
      <div>
        <Popup
          kind="mode"
          label={t("mode") + " · " + t(ed.mode())}
          align="right"
          mount={props.mount}
          trigger={
            <>
              <Glyph name="printMode" />
              <i class={"mode-" + ed.mode()} />
            </>
          }
        >
          {(close) => (
            <For each={["color", "gray", "mono"] as const}>
              {(mode) => (
                <button
                  aria-pressed={ed.mode() === mode}
                  onClick={() => {
                    ed.setMode(mode);
                    close();
                  }}
                >
                  <i class={"mode-" + mode} />
                  {t(mode)}
                  <Show when={ed.mode() === mode}>
                    <Glyph name="check" />
                  </Show>
                </button>
              )}
            </For>
          )}
        </Popup>
        <Popup
          kind="copies"
          label={t("copies")}
          align="right"
          mount={props.mount}
          trigger={
            <>
              <Glyph name="copies" />
              <small>{ed.copies()}</small>
            </>
          }
        >
          {(close) => (
            <>
              <div class="label-copy-count">
                <strong>{t("copies")}</strong>
                <Measure
                  label={t("copies")}
                  value={ed.copies()}
                  range={[1, 99]}
                  commit={(n) => ed.setCopies(Math.round(n))}
                />
              </div>
              <button
                title={t("printDialog")}
                disabled={!props.canPrint}
                onClick={() => {
                  close();
                  props.testPrint();
                }}
              >
                <Glyph name="printer" />
                {t("test")}
              </button>
            </>
          )}
        </Popup>
        <Popup
          kind="zoom"
          label={t("zoom")}
          align="right"
          mount={props.mount}
          trigger={<Glyph name="zoom" />}
        >
          {(close) => (
            <>
              <label>
                {t("zoom")} · {Math.round(ed.zoom() * 100)} %
                <input
                  type="range"
                  min="0.5"
                  max="3"
                  step="0.1"
                  value={ed.zoom()}
                  onInput={(e) => ed.setZoom(e.currentTarget.valueAsNumber)}
                />
              </label>
              <button
                onClick={() => {
                  ed.setZoom(1);
                  close();
                }}
              >
                <Glyph name="fit" />
                {t("fit")}
              </button>
            </>
          )}
        </Popup>
      </div>
      <div class="label-filing">{props.children}</div>
    </div>
  );
}

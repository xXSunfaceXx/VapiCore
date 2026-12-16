import { Show, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import { observeResize } from "../../components/observeResize";
import type { Language } from "../../labels";
import {
  recipeInputSchema,
  MAX_RECIPE_TEXT_LENGTH,
  type RecipeInput
} from "../../../shared/application/recipe-input-contract";
import { exchangeText, recipeInputText, recipeQrText } from "./text";

const linkLineHeight = 24;

function AtfLinkInput(props: {
  value: string;
  lineCount: number;
  blocked: boolean;
  invalid?: boolean;
  onInput: (value: string) => void;
}) {
  let input!: HTMLTextAreaElement;
  const [height, setHeight] = createSignal(0);
  const [scrollTop, setScrollTop] = createSignal(0);
  const numbers = createMemo(() => {
    const firstLine = Math.floor(scrollTop() / linkLineHeight) + 1;
    const visible = Math.ceil(height() / linkLineHeight) + 1;
    const count = Math.min(visible, props.lineCount - firstLine + 1);
    return Array.from({ length: count }, (_, index) => firstLine + index).join("\n");
  });
  onMount(() => {
    const measure = () => setHeight(input.clientHeight);
    measure();
    onCleanup(observeResize([input], measure));
  });
  return (
    <span
      class="atf-link-input"
      style={{
        "--link-line-height": `${linkLineHeight}px`,
        "--link-number-width": `${String(props.lineCount).length}ch`
      }}
    >
      <span class="atf-link-numbers" aria-hidden="true">
        <span style={{ transform: `translateY(-${scrollTop() % linkLineHeight}px)` }}>{numbers()}</span>
      </span>
      <textarea
        ref={input}
        name="recipe-import-text"
        value={props.value}
        wrap="off"
        disabled={props.blocked}
        spellcheck={false}
        maxlength={200_100}
        placeholder="https://alltheflavors.com/recipe/…"
        aria-invalid={props.invalid}
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
        onInput={(event) => props.onInput(event.currentTarget.value)}
      />
    </span>
  );
}

export function RecipeSourceInput(props: {
  language: Language;
  source: "file" | "folder" | RecipeInput["source"];
  value: string;
  blocked: boolean;
  onSource: (source: "file" | "folder" | RecipeInput["source"]) => void;
  onInput: (value: string) => void;
  onPaste: () => Promise<void>;
  onPickQr: () => Promise<void>;
  onPrepare: (request: RecipeInput) => Promise<void>;
}) {
  const text = (key: Parameters<ReturnType<typeof recipeInputText>>[0]) =>
    recipeInputText(props.language)(key);
  const linkLines = createMemo(() => (props.source === "atf-url" ? props.value.split(/\r?\n/) : []));
  const candidate = createMemo(() =>
    recipeInputSchema.safeParse({
      requestId: "00000000-0000-4000-8000-000000000001",
      source: props.source,
      ...(props.source === "atf-url"
        ? {
            urls: linkLines()
              .map((line) => line.trim())
              .filter(Boolean)
          }
        : { text: props.value })
    })
  );
  const invalid = () => (Boolean(props.value.trim()) && !candidate().success) || undefined;
  return (
    <div class="recipe-source-input">
      <label>
        {text("ui.recipeImport.sourceLabel")}
        <select
          name="recipe-import-source"
          value={props.source}
          disabled={props.blocked}
          onChange={(event) => props.onSource(event.currentTarget.value as typeof props.source)}
        >
          <option value="file">{text("ui.recipeImport.fileTab")}</option>
          <option value="folder">{exchangeText(props.language)("folderSource")}</option>
          <option value="atf-url">{text("ui.recipeImport.atfTab")}</option>
          <option value="elr-text">{text("ui.recipeImport.elrTab")}</option>
          <option value="qr-image">{recipeQrText(props.language)("ui.recipeImport.qrTab")}</option>
        </select>
      </label>
      <Show when={props.source === "qr-image"}>
        <p>{recipeQrText(props.language)("ui.recipeImport.qrHint")}</p>
        <button
          type="button"
          data-qr-image-pick
          disabled={props.blocked}
          onClick={() => void props.onPickQr()}
        >
          {recipeQrText(props.language)("ui.recipeImport.importQr")}
        </button>
      </Show>
      <Show when={props.source === "atf-url" || props.source === "elr-text"}>
        <Show when={props.source === "elr-text"}>
          <p>{text("ui.recipeImport.elrHint")}</p>
        </Show>
        <label>
          {text(props.source === "atf-url" ? "ui.recipeImport.atfTab" : "ui.recipeImport.elrTab")}
          <Show
            when={props.source === "atf-url"}
            fallback={
              <textarea
                name="recipe-import-text"
                value={props.value}
                disabled={props.blocked}
                spellcheck={false}
                maxlength={MAX_RECIPE_TEXT_LENGTH}
                placeholder={text("ui.recipeImport.elrPlaceholder")}
                aria-invalid={invalid()}
                onInput={(event) => props.onInput(event.currentTarget.value)}
              />
            }
          >
            <AtfLinkInput
              value={props.value}
              lineCount={linkLines().length}
              blocked={props.blocked}
              invalid={invalid()}
              onInput={props.onInput}
            />
          </Show>
        </label>
        <Show when={props.source === "elr-text"}>
          <button
            type="button"
            data-recipe-input-paste
            disabled={props.blocked}
            onClick={() => void props.onPaste()}
          >
            {text("ui.recipeImport.pasteClipboard")}
          </button>
        </Show>
        <button
          type="button"
          data-recipe-input-prepare
          disabled={props.blocked || !candidate().success}
          onClick={() => {
            const parsed = candidate();
            if (parsed.success) void props.onPrepare({ ...parsed.data, requestId: crypto.randomUUID() });
          }}
        >
          {text(props.source === "atf-url" ? "importLinks" : "prepare")}
        </button>
      </Show>
    </div>
  );
}

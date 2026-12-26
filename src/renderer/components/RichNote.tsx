import { createEffect, createSignal, createUniqueId, For, onCleanup, Show } from "solid-js";
import type { WorkflowText } from "../application/text";
import { StatusMessage } from "../status/Status";
import { noteFragment, noteHtml } from "./rich-note-html";
import "./rich-note.css";

export function RichNoteView(props: { value: string; class?: string }) {
  let content!: HTMLDivElement;
  createEffect(() => {
    try {
      content.replaceChildren(noteFragment(props.value));
    } catch {
      content.textContent = props.value;
    }
  });
  return <div ref={content} class={`rich-note-content ${props.class ?? ""}`} />;
}

const commands = [
  ["bold", "B"],
  ["italic", "I"],
  ["underline", "U"],
  ["small", "A−"],
  ["normal", "A"],
  ["large", "A+"],
  ["uppercase", "AA"],
  ["lowercase", "aa"],
  ["list", "≡"],
  ["clear", "Tx"]
] as const;
type Command = (typeof commands)[number][0];

const editorFragment = (value: string) => {
  const fragment = noteFragment(value);
  // Native Chromium formatting/undo must also recognize sizes restored from storage.
  for (const span of fragment.querySelectorAll("span[data-note-size]")) {
    const size = span.getAttribute("data-note-size") as "small" | "normal" | "large";
    const font = document.createElement("font");
    font.setAttribute("size", { small: "2", normal: "3", large: "5" }[size]);
    font.append(...span.childNodes);
    span.replaceWith(font);
  }
  return fragment;
};

export function RichNoteEditor(props: {
  name: string;
  label: string;
  value: string;
  text: WorkflowText;
  disabled?: boolean;
  maxLength?: number;
  onChange: (value: string) => void;
  onHtml?: () => void;
}) {
  const id = createUniqueId();
  const [expanded, setExpanded] = createSignal(false);
  const [empty, setEmpty] = createSignal(true);
  const [error, setError] = createSignal<"noteLimit" | "noteFormatFailed" | null>(null);
  let editor!: HTMLDivElement;
  let selection: Range | null = null;
  let emitted: string | undefined;
  let accepted = document.createDocumentFragment();
  let disposed = false;
  let inputEvents = 0;
  const maximum = () => props.maxLength ?? 100000;
  const allowed = () => !disposed && !props.disabled && !editor.closest("[inert], fieldset:disabled");
  const rememberSelection = () => {
    const current = window.getSelection();
    if (current?.rangeCount && editor.contains(current.anchorNode) && editor.contains(current.focusNode))
      selection = current.getRangeAt(0).cloneRange();
  };
  document.addEventListener("selectionchange", rememberSelection);
  onCleanup(() => {
    disposed = true;
    selection = null;
    document.removeEventListener("selectionchange", rememberSelection);
  });
  const restoreSelection = () => {
    editor.focus({ preventScroll: true });
    const range =
      selection && editor.contains(selection.commonAncestorContainer) ? selection : document.createRange();
    if (range !== selection) {
      range.selectNodeContents(editor);
      range.collapse(false);
    }
    const current = window.getSelection();
    current?.removeAllRanges();
    current?.addRange(range);
  };
  createEffect(() => {
    const value = props.value;
    if (value === emitted) return;
    emitted = value;
    try {
      editor.replaceChildren(editorFragment(value));
    } catch {
      editor.textContent = value;
    }
    setEmpty(!editor.textContent);
    accepted = document.createDocumentFragment();
    accepted.append(...[...editor.childNodes].map((node) => node.cloneNode(true)));
    selection = null;
    setError(null);
  });
  const changed = () => {
    if (!allowed()) return;
    const plain = editor.textContent ?? "";
    let value: string;
    try {
      value =
        !editor.children.length && !/[<&]/.test(plain)
          ? plain
          : noteHtml(editor.children.length ? editor.innerHTML : `<div>${editor.innerHTML}</div>`);
      if (value.length > maximum()) throw new RangeError("note length");
    } catch {
      editor.replaceChildren(accepted.cloneNode(true));
      selection = null;
      restoreSelection();
      setError("noteLimit");
      return;
    }
    setEmpty(!plain);
    accepted = editorFragment(value);
    setError(null);
    rememberSelection();
    if (value === emitted) return;
    emitted = value;
    props.onChange(value);
  };
  // Chromium's editing commands preserve native undo history. Only these fixed
  // commands are used, and insertHTML receives freshly allowlisted note markup.
  const edit = (command: string, value?: string) => {
    if (!allowed()) return;
    restoreSelection();
    const previousEvents = inputEvents;
    if (!document.execCommand(command, false, value)) {
      setError("noteFormatFailed");
      return;
    }
    if (previousEvents === inputEvents) changed();
  };
  const format = (command: Command) => {
    if (!allowed()) return;
    restoreSelection();
    if (command === "uppercase" || command === "lowercase") {
      const selected = window.getSelection()?.toString() ?? "";
      if (selected)
        edit("insertText", command === "uppercase" ? selected.toUpperCase() : selected.toLowerCase());
    } else if (command === "small" || command === "normal" || command === "large") {
      edit("fontSize", { small: "2", normal: "3", large: "5" }[command]);
    } else {
      edit(
        {
          bold: "bold",
          italic: "italic",
          underline: "underline",
          list: "insertUnorderedList",
          clear: "removeFormat"
        }[command]
      );
    }
  };
  const paste = (event: ClipboardEvent) => {
    event.preventDefault();
    if (!allowed() || !event.clipboardData) return;
    rememberSelection();
    const html = event.clipboardData.getData("text/html");
    const plain = event.clipboardData.getData("text/plain");
    try {
      if ((html || plain).length > maximum()) throw new RangeError("note length");
      if (html) edit("insertHTML", noteHtml(html));
      else if (plain) edit("insertText", plain);
    } catch {
      setError("noteLimit");
    }
  };
  return (
    <div class="rich-note" classList={{ "rich-note-disabled": props.disabled }}>
      <div class="rich-note-controls">
        <button
          type="button"
          class="rich-note-toggle"
          aria-expanded={expanded()}
          aria-controls={`${id}-toolbar`}
          aria-label={props.text("noteFormatting")}
          title={props.text("noteFormatting")}
          disabled={props.disabled}
          onMouseDown={(event) => {
            rememberSelection();
            event.preventDefault();
          }}
          onClick={() => setExpanded(!expanded())}
        >
          Aa
        </button>
        <Show when={expanded()}>
          <div
            id={`${id}-toolbar`}
            class="rich-note-toolbar"
            role="toolbar"
            aria-label={props.text("noteFormatting")}
          >
            <Show when={props.onHtml}>
              <button
                type="button"
                data-note-mode
                aria-haspopup="dialog"
                aria-label={props.text("noteHtmlMode")}
                title={props.text("noteHtmlMode")}
                disabled={props.disabled}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  if (allowed()) {
                    rememberSelection();
                    props.onHtml?.();
                  }
                }}
              >
                <span aria-hidden="true">&lt;/&gt;</span> HTML
              </button>
            </Show>
            <For each={commands}>
              {([command, symbol]) => (
                <button
                  type="button"
                  data-note-command={command}
                  title={props.text(`note_${command}`)}
                  aria-label={props.text(`note_${command}`)}
                  disabled={props.disabled}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => format(command)}
                >
                  {symbol}
                </button>
              )}
            </For>
          </div>
        </Show>
      </div>
      <div
        ref={editor}
        class="rich-note-content rich-note-editor"
        data-note-field={props.name}
        data-empty={empty() || undefined}
        aria-placeholder={props.text("notePlaceholder")}
        contentEditable={!props.disabled}
        role="textbox"
        aria-label={props.label}
        aria-multiline="true"
        aria-disabled={props.disabled}
        tabIndex={props.disabled ? -1 : 0}
        spellcheck
        onInput={() => {
          inputEvents++;
          changed();
        }}
        onPaste={paste}
        onMouseUp={rememberSelection}
        onKeyUp={rememberSelection}
        onBlur={rememberSelection}
        onDrop={(event) => event.preventDefault()}
      />
      <Show when={error()}>
        {(key) => (
          <StatusMessage source={`note-editor-${id}`} level="warning">
            {props.text(key(), { max: maximum() })}
          </StatusMessage>
        )}
      </Show>
    </div>
  );
}

/** Literal source editing with the same passive rendering boundary as saved notes. */
export function HtmlNotePanel(props: {
  name: string;
  label: string;
  value: string;
  text: WorkflowText;
  disabled?: boolean;
  maxLength?: number;
  onChange: (value: string) => void;
}) {
  const id = createUniqueId();
  const [error, setError] = createSignal(false);
  let source!: HTMLTextAreaElement;
  let accepted = "";
  let emitted: string | undefined;
  let disposed = false;
  const maximum = () => props.maxLength ?? 100000;
  createEffect(() => {
    const value = props.value;
    if (value === emitted) return;
    emitted = value;
    accepted = value;
    source.value = value;
    setError(false);
  });
  onCleanup(() => {
    disposed = true;
  });
  const change = () => {
    if (disposed || props.disabled || source.closest("[inert], fieldset:disabled")) return;
    if (source.value.length > maximum()) {
      source.value = accepted;
      setError(true);
      return;
    }
    setError(false);
    if (source.value === accepted) return;
    accepted = source.value;
    emitted = accepted;
    props.onChange(accepted);
  };
  return (
    <div class="html-note-panel" aria-label={props.label}>
      <section class="html-note-pane html-note-source-pane">
        <label for={`${id}-source`}>{props.text("noteSource")}</label>
        <textarea
          ref={source}
          id={`${id}-source`}
          class="html-note-source"
          data-note-source={props.name}
          placeholder={`<strong>${props.text("note_bold")}</strong>`}
          disabled={props.disabled}
          maxLength={maximum()}
          spellcheck={false}
          onInput={change}
        />
      </section>
      <section class="html-note-pane html-note-preview-pane">
        <h3 id={`${id}-preview`}>{props.text("notePreview")}</h3>
        <div class="html-note-preview" role="region" aria-labelledby={`${id}-preview`} tabIndex={0}>
          <RichNoteView value={props.value} />
        </div>
      </section>
      <Show when={error()}>
        <StatusMessage source={`html-note-${id}`} level="warning">
          {props.text("noteLimit", { max: maximum() })}
        </StatusMessage>
      </Show>
    </div>
  );
}

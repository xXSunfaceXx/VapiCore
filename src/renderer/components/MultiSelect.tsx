import { createEffect, createMemo, createSignal, createUniqueId, For, Show } from "solid-js";
import { AnchoredMenu } from "./AnchoredMenu";
import "./multi-select.css";

export function MultiSelect(props: {
  options: readonly { id: string; label: string; color?: string }[];
  selected: readonly string[];
  label: string;
  searchLabel: string;
  allLabel: string;
  noneLabel: string;
  emptyLabel: string;
  disabled?: boolean;
  menuClass?: string;
  mount: () => HTMLElement;
  onChange: (ids: string[]) => void;
}) {
  const id = createUniqueId();
  const [open, setOpen] = createSignal(false);
  const [search, setSearch] = createSignal("");
  let trigger!: HTMLButtonElement;
  const all = () => props.options.length > 0 && props.options.every((row) => props.selected.includes(row.id));
  const names = () =>
    props.options
      .filter((row) => props.selected.includes(row.id))
      .map((row) => row.label)
      .join(", ");
  const normalize = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const filtered = createMemo(() =>
    props.options.filter((row) => normalize(row.label).includes(normalize(search().trim())))
  );
  const close = (focus = false) => {
    setOpen(false);
    if (focus && trigger.isConnected && !trigger.disabled) trigger.focus({ preventScroll: true });
  };
  createEffect(() => {
    if (props.disabled) close();
  });
  return (
    <div class="multi-select">
      <button
        ref={trigger}
        type="button"
        class="multi-select-trigger"
        aria-label={props.label}
        aria-haspopup="dialog"
        aria-expanded={open()}
        aria-controls={open() ? id : undefined}
        disabled={props.disabled}
        title={all() ? props.allLabel : names() || props.noneLabel}
        onClick={() => {
          setSearch("");
          setOpen(!open());
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setSearch("");
            setOpen(true);
          }
        }}
      >
        <span>{all() ? props.allLabel : names() || props.noneLabel}</span>
        <span class="dropdown-indicator" aria-hidden="true" />
      </button>
      <Show when={open()}>
        <AnchoredMenu
          id={id}
          label={props.label}
          class={`multi-select-menu${props.menuClass ? ` ${props.menuClass}` : ""}`}
          trigger={trigger}
          mount={props.mount}
          matchWidth
          minWidth={300}
          optionSelector='input[role="switch"]:not(:disabled)'
          onClose={close}
        >
          <input
            type="search"
            maxlength={500}
            aria-label={props.searchLabel}
            placeholder={props.searchLabel}
            value={search()}
            onInput={(event) => setSearch(event.currentTarget.value)}
          />
          <label class="multi-select-all">
            <input
              type="checkbox"
              role="switch"
              checked={all()}
              disabled={props.disabled || !props.options.length}
              onChange={(event) => {
                if (!props.disabled)
                  props.onChange(event.currentTarget.checked ? props.options.map((row) => row.id) : []);
              }}
            />
            <span>{props.allLabel}</span>
          </label>
          <div class="multi-select-options" role="group" aria-label={props.label}>
            <For each={filtered()} fallback={<p>{props.emptyLabel}</p>}>
              {(row) => (
                <label title={row.label}>
                  <input
                    type="checkbox"
                    role="switch"
                    data-value={row.id}
                    checked={props.selected.includes(row.id)}
                    disabled={props.disabled}
                    onChange={(event) => {
                      if (props.disabled) return;
                      const next = new Set(props.selected);
                      if (event.currentTarget.checked) next.add(row.id);
                      else next.delete(row.id);
                      props.onChange([...next]);
                    }}
                  />
                  <Show when={row.color}>
                    <i
                      class="multi-select-color"
                      style={{ "background-color": row.color }}
                      aria-hidden="true"
                    />
                  </Show>
                  <span>{row.label}</span>
                </label>
              )}
            </For>
          </div>
        </AnchoredMenu>
      </Show>
    </div>
  );
}

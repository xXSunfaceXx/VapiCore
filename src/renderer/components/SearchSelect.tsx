import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  on,
  onCleanup,
  onMount,
  Show
} from "solid-js";
import { Portal } from "solid-js/web";
import { observeResize } from "./observeResize";

type Option = { value: string; label: string };
type SearchSelectProps = {
  name: string;
  label: string;
  value: string;
  options: readonly Option[];
  placeholder: string;
  searchLabel: string;
  emptyLabel: string;
  disabled?: boolean;
  required?: boolean;
  allowCustom?: boolean;
  scopeKey?: string;
  mount: () => HTMLElement;
  onChange: (value: string) => void;
};

export function SearchSelect(props: SearchSelectProps) {
  const id = createUniqueId();
  const [open, setOpen] = createSignal(false);
  let trigger!: HTMLInputElement;
  const selected = () => props.options.find((option) => option.value === props.value)?.label ?? props.value;
  const close = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus && trigger.isConnected) trigger.focus({ preventScroll: true });
  };
  createEffect(() => {
    if (props.disabled) close();
  });
  createEffect(
    on(
      () => props.scopeKey,
      () => close(),
      { defer: true }
    )
  );
  const Popover = () => {
    let panel!: HTMLDivElement;
    let search!: HTMLInputElement;
    const [query, setQuery] = createSignal("");
    const [position, setPosition] = createSignal({ left: 0, top: 0, width: 280, maxHeight: 320 });
    const options = createMemo(() => {
      const normalize = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
      const needle = normalize(query().trim());
      const matches = props.options.filter((option) => normalize(option.label).includes(needle));
      if (
        props.allowCustom &&
        query().trim() &&
        !props.options.some((option) => option.value === query().trim())
      )
        matches.unshift({ value: query().trim(), label: query().trim() });
      return matches;
    });
    const choose = (value: string) => {
      if (props.disabled) return;
      props.onChange(value);
      close(true);
    };
    onMount(() => {
      const place = () => {
        const anchor = trigger.getBoundingClientRect();
        const width = Math.min(Math.max(anchor.width, 240), 336, Math.max(0, window.innerWidth - 16));
        const below = Math.max(0, window.innerHeight - anchor.bottom - 48);
        const above = Math.max(0, anchor.top - 8);
        const upwards = below < 220 && above > below;
        const maxHeight = Math.min(320, upwards ? above : below);
        const height = Math.min(panel.scrollHeight + 2, maxHeight);
        setPosition({
          left: Math.max(
            8,
            Math.min(anchor.left + (anchor.width - width) / 2, window.innerWidth - width - 8)
          ),
          top: upwards ? anchor.top - height - 4 : anchor.bottom + 4,
          width,
          maxHeight
        });
      };
      place();
      const stop = observeResize([panel, trigger], place);
      const inside = (target: EventTarget | null) =>
        target instanceof Node && (panel.contains(target) || trigger.parentElement?.contains(target));
      const outside = (event: Event) => {
        if (!inside(event.target)) close();
      };
      const scroll = (event: Event) => {
        if (!(event.target instanceof Node && panel.contains(event.target))) close();
      };
      const dismiss = () => close();
      document.addEventListener("pointerdown", outside);
      document.addEventListener("focusin", outside);
      document.addEventListener("scroll", scroll, true);
      window.addEventListener("resize", dismiss);
      window.addEventListener("blur", dismiss);
      search.focus({ preventScroll: true });
      onCleanup(() => {
        stop();
        document.removeEventListener("pointerdown", outside);
        document.removeEventListener("focusin", outside);
        document.removeEventListener("scroll", scroll, true);
        window.removeEventListener("resize", dismiss);
        window.removeEventListener("blur", dismiss);
      });
    });
    return (
      <Portal mount={props.mount()}>
        <div
          ref={panel}
          id={id + "-menu"}
          class="search-select-menu"
          role="dialog"
          aria-label={props.label}
          style={{
            left: position().left + "px",
            top: position().top + "px",
            width: position().width + "px",
            "max-height": position().maxHeight + "px"
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              close(true);
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              const controls: HTMLElement[] = [
                search,
                ...panel.querySelectorAll<HTMLButtonElement>("button")
              ];
              const index = controls.indexOf(document.activeElement as HTMLElement);
              event.preventDefault();
              controls[
                Math.max(0, Math.min(controls.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)))
              ]?.focus({ preventScroll: true });
              if (document.activeElement !== search)
                document.activeElement?.scrollIntoView?.({ block: "nearest" });
            }
            if (event.key === "Enter" && event.target === search) {
              event.preventDefault();
              if (options()[0]) choose(options()[0]!.value);
            }
          }}
        >
          <input
            ref={search}
            type="search"
            name={props.name + "-search"}
            maxlength={250}
            aria-label={props.searchLabel}
            placeholder={props.searchLabel}
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
          />
          <div class="search-select-options" role="listbox" aria-label={props.label}>
            <Show when={!props.required && !query()}>
              <button
                type="button"
                role="option"
                aria-selected={!props.value}
                data-value=""
                onClick={() => choose("")}
              >
                {props.placeholder}
              </button>
            </Show>
            <For each={options()} fallback={<p>{props.emptyLabel}</p>}>
              {(option) => (
                <button
                  type="button"
                  role="option"
                  data-value={option.value}
                  title={option.label}
                  aria-selected={props.value === option.value}
                  onClick={() => choose(option.value)}
                >
                  {option.label}
                </button>
              )}
            </For>
          </div>
        </div>
      </Portal>
    );
  };
  return (
    <div class="search-select">
      <label for={id}>{props.label}</label>
      <div class="search-select-field">
        <input
          ref={trigger}
          id={id}
          name={props.name}
          role="combobox"
          aria-haspopup="dialog"
          aria-expanded={open()}
          aria-controls={open() ? id + "-menu" : undefined}
          data-value={props.value}
          value={selected()}
          placeholder={props.placeholder}
          title={selected()}
          disabled={props.disabled}
          readonly={!props.allowCustom}
          required={props.required}
          maxlength={250}
          onClick={() => setOpen(!open())}
          onInput={(event) => {
            if (props.allowCustom && !props.disabled) props.onChange(event.currentTarget.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || (!props.allowCustom && ["Enter", " "].includes(event.key))) {
              event.preventDefault();
              setOpen(true);
            }
          }}
        />
        <span class="dropdown-indicator" aria-hidden="true" />
      </div>
      <Show when={open()}>
        <Popover />
      </Show>
    </div>
  );
}

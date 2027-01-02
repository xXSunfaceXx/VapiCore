import { useCategoryIcon } from "./CategoryImages";
import { CategoryOptions, type CategoryOptionsProps } from "./CategoryOptions";
import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  onCleanup,
  onMount
} from "solid-js";
import { Portal } from "solid-js/web";
import { observeResize } from "./observeResize";
import { Icon, type IconName } from "./Icon";

type CategorySelectProps = CategoryOptionsProps & {
  label: string;
  icon?: IconName;
  placeholder: string;
  searchLabel: string;
  matchWidth?: boolean;
  optionAlignment?: "left" | "center";
  compact?: boolean;
  mount: () => HTMLElement;
};

function CategoryPopover(
  props: CategorySelectProps & {
    id: string;
    trigger: HTMLButtonElement;
    onClose: (restoreFocus?: boolean) => void;
  }
) {
  let panel!: HTMLDivElement;
  let search!: HTMLInputElement;
  const [query, setQuery] = createSignal("");
  const [position, setPosition] = createSignal({ left: 0, top: 0, width: 280, maxHeight: 320 });
  const filtered = createMemo(() => {
    const normalize = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    const needle = normalize(query().trim());
    return props.categories.filter((category) => normalize(props.categoryLabel(category)).includes(needle));
  });
  onMount(() => {
    const place = () => {
      const anchor = props.trigger.getBoundingClientRect();
      const width = Math.max(
        0,
        Math.min(
          props.matchWidth ? anchor.width : Math.min(Math.max(240, anchor.width), 336),
          window.innerWidth - 16
        )
      );
      const below = Math.max(0, window.innerHeight - anchor.bottom - 48);
      const above = Math.max(0, anchor.top - 8);
      const upwards = below < 220 && above > below;
      const maxHeight = Math.min(320, upwards ? above : below);
      const height = Math.min(panel.scrollHeight + 2, maxHeight);
      setPosition({
        left: Math.max(
          8,
          Math.min(
            props.optionAlignment === "left" ? anchor.left : anchor.left + (anchor.width - width) / 2,
            window.innerWidth - width - 8
          )
        ),
        top: upwards ? anchor.top - height - 4 : anchor.bottom + 4,
        width,
        maxHeight
      });
    };
    place();
    const stopObserving = observeResize([panel, props.trigger], place);
    const inside = (target: EventTarget | null) =>
      target instanceof Node && (panel.contains(target) || props.trigger.contains(target));
    const closeOutside = (event: Event) => {
      if (!inside(event.target)) props.onClose();
    };
    const scroll = (event: Event) => {
      if (!(event.target instanceof Node && panel.contains(event.target))) props.onClose();
    };
    const close = () => props.onClose();
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    search.focus({ preventScroll: true });
    onCleanup(() => {
      stopObserving();
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    });
  });
  return (
    <Portal mount={props.mount()}>
      <div
        ref={panel}
        id={props.id}
        class="category-select-menu"
        data-option-alignment={props.optionAlignment}
        role="dialog"
        aria-modal="false"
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
            props.onClose(true);
          }
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            const controls = [
              search,
              ...panel.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:not(:disabled)')
            ];
            const current = controls.indexOf(document.activeElement as HTMLInputElement);
            if (current < 0) return;
            event.preventDefault();
            controls[
              Math.max(0, Math.min(controls.length - 1, current + (event.key === "ArrowDown" ? 1 : -1)))
            ]?.focus({ preventScroll: true });
            if (document.activeElement !== search)
              document.activeElement?.scrollIntoView?.({ block: "nearest" });
          }
        }}
      >
        <input
          ref={search}
          type="search"
          aria-label={props.searchLabel}
          placeholder={props.searchLabel}
          value={query()}
          onInput={(event) => setQuery(event.currentTarget.value)}
        />
        <div class="category-select-options" role="group" aria-label={props.label}>
          <CategoryOptions {...props} categories={filtered()} />
        </div>
      </div>
    </Portal>
  );
}

export function CategorySelect(props: CategorySelectProps) {
  const iconSource = useCategoryIcon();
  const id = createUniqueId();
  const [open, setOpen] = createSignal(false);
  let trigger!: HTMLButtonElement;
  const selected = createMemo(() =>
    props.selected.map((id) => {
      const category = props.categories.find((candidate) => candidate.id === id);
      return { id, category, label: category ? props.categoryLabel(category) : id };
    })
  );
  const summary = createMemo(
    () =>
      selected()
        .map((entry) => entry.label)
        .join(", ") || props.placeholder
  );
  const close = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus && trigger.isConnected) trigger.focus({ preventScroll: true });
  };
  createEffect(() => {
    if (props.disabled) close();
  });
  return (
    <div class="category-select" classList={{ "category-select-with-icon": !!props.icon }}>
      <Show when={!props.compact}>
        <span id={id + "-label"} class="category-select-label">
          {props.label}
        </span>
      </Show>
      <Show when={props.icon}>{(icon) => <Icon name={icon()} class="field-leading-icon" />}</Show>
      <button
        ref={trigger}
        type="button"
        class="category-select-trigger"
        aria-labelledby={props.compact ? undefined : id + "-label"}
        aria-label={props.compact ? props.label : undefined}
        aria-description={props.compact ? summary() : undefined}
        aria-haspopup="dialog"
        aria-expanded={open()}
        aria-controls={open() ? id : undefined}
        disabled={props.disabled}
        title={summary()}
        onClick={() => setOpen(!open())}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
          if (event.key === "Escape" && open()) {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
        }}
      >
        <span class="category-select-value">
          <For each={selected()} fallback={props.placeholder}>
            {(entry) => (
              <span
                class="category-select-item"
                data-selected-category={entry.id}
                title={props.compact ? entry.label : undefined}
              >
                <Show when={iconSource(entry.category)} fallback={props.compact && "?"}>
                  {(source) => <img class="category-icon" src={source()} alt="" />}
                </Show>
                <Show when={!props.compact}>
                  <span>{entry.label}</span>
                </Show>
              </span>
            )}
          </For>
        </span>
        <span class="dropdown-indicator" aria-hidden="true" />
      </button>
      <Show when={open()}>
        <CategoryPopover {...props} id={id} trigger={trigger} onClose={close} />
      </Show>
    </div>
  );
}

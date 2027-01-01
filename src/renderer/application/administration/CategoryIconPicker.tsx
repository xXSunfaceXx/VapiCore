import { createSignal, createMemo, createEffect, on, onCleanup, Show, For, untrack } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import { findBundledCategoryIcon, type CategoryRecord } from "../../../shared/category-catalog";
import options from "../../../shared/application/category-icon-options.json";
import type { Language } from "../../labels";
import { stableRows } from "../../utils/stable-rows";
import { BackArrow, Icon } from "../../components/Icon";
import { ContextMenu, type MenuAction } from "../../components/ContextMenu";
import { createScrollLoader } from "../../components/createScrollLoader";
import { StatusMessage } from "../../status/Status";
import { unwrap } from "../operation";
import { iconPickerText, type IconPickerKey } from "./icon-picker-text";
import { CategoryIconImportError, importCategoryIconFile, selectedCategoryIconFile } from "./import-icon";
const iconSizes = ["small", "medium", "large", "huge"] as const;
const iconPixels = { small: 36, medium: 48, large: 64, huge: 96 };
export function CategoryIconPicker(props: {
  category: CategoryRecord;
  library: Record<string, string>;
  currentIcon?: string;
  language: Language;
  disabled: boolean;
  backLabel: string;
  onSelect: (iconFile: string) => void;
  onReuse: (iconId: string) => void;
  onDelete: (iconId: string) => void;
  mount: () => HTMLElement;
  onPick: ProfileBridge["pickCategoryIcon"];
  onUpload: (dataUrl: string) => Promise<void>;
  onBusy: (busy: boolean) => void;
  onBack: () => void;
}) {
  const [group, setGroup] = createSignal(
    untrack(() =>
      props.category.iconFile.startsWith("custom-category-icon:")
        ? "custom"
        : (findBundledCategoryIcon(props.category.iconFile)?.groupId ?? "all")
    )
  );
  const [limit, setLimit] = createSignal(48);
  const [size, setSize] = createSignal<(typeof iconSizes)[number]>("small");
  const [error, setError] = createSignal<IconPickerKey | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [menu, setMenu] = createSignal<{ x: number; y: number; actions: MenuAction[] } | null>(null);
  const text = (key: IconPickerKey) => iconPickerText(props.language)(key);
  const sizeLabel = () =>
    iconPickerText(props.language)("ui.settings.categoryIconSize", {
      size: text(`ui.categoryIconSizes.${size()}`)
    });
  const library = createMemo<Array<[string, string]>>((previous) =>
    stableRows(previous ?? [], Object.entries(props.library), ([id]) => id)
  );
  const choices = createMemo(() => [
    ...options.choices
      .filter((choice) => group() === "all" || choice.groupId === group())
      .map((choice) => ({
        id: choice.assetPath,
        custom: false,
        source: import.meta.env.BASE_URL + choice.assetPath,
        label: text(choice.labelKey as IconPickerKey),
        selected: () => props.category.iconFile === choice.assetPath,
        select: () => props.onSelect(choice.assetPath)
      })),
    ...(group() === "custom" || group() === "all"
      ? library().map(([id, source], index) => ({
          id,
          custom: true,
          source,
          label: text("ui.categoryIconGroups.custom") + " " + (index + 1),
          selected: () => props.currentIcon === source,
          select: () => props.onReuse(id)
        }))
      : [])
  ]);
  let navigation!: HTMLElement;
  createEffect(
    on(group, (selected) => {
      setLimit(48);
      navigation
        ?.querySelector<HTMLButtonElement>(`[data-icon-group="${selected}"]`)
        ?.scrollIntoView?.({ block: "nearest" });
    })
  );
  const scrollRef = createScrollLoader({
    ready: () => limit() < choices().length,
    version: () => [choices(), limit(), size()],
    reset: group,
    load: () => setLimit((previous) => Math.min(choices().length, previous + 48))
  });
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const importFile = async () => {
    if (props.disabled || busy()) return;
    setBusy(true);
    props.onBusy(true);
    setError(null);
    try {
      const selected = await unwrap(props.onPick());
      if (!selected || disposed) return;
      if ("error" in selected) throw new CategoryIconImportError(selected.error);
      const dataUrl = await importCategoryIconFile(
        selectedCategoryIconFile(selected.extension, selected.base64)
      );
      if (disposed || props.disabled) return;
      await props.onUpload(dataUrl);
      setGroup("custom");
    } catch (error) {
      setError(
        error instanceof CategoryIconImportError
          ? error.code === "size"
            ? "ui.settings.categoryIconUploadTooLarge"
            : error.code === "dimensions"
              ? "ui.settings.categoryIconUploadDimensions"
              : error.code === "format"
                ? "ui.settings.categoryIconUploadFormat"
                : "ui.settings.categoryIconUploadInvalid"
          : "ui.settings.categoryIconUploadInvalid"
      );
    } finally {
      setBusy(false);
      props.onBusy(false);
    }
  };
  return (
    <section
      class="category-icon-picker"
      data-icon-size={size()}
      style={{ "--category-icon-size": `${iconPixels[size()]}px` }}
      inert={busy()}
      aria-busy={busy()}
      aria-label={text("ui.settings.categoryIconPickerTitle")}
    >
      <div class="administration-actions">
        <button
          type="button"
          aria-label={props.backLabel}
          disabled={props.disabled}
          onClick={() => props.onBack()}
        >
          <BackArrow /> {props.backLabel}
        </button>
        <button
          type="button"
          data-category-icon-upload
          disabled={props.disabled || busy()}
          onClick={() => void importFile()}
        >
          <Icon name="import" />
          {text("ui.settings.categoryIconUpload")}
        </button>
        <button
          type="button"
          class="icon-button"
          data-category-icon-size
          disabled={props.disabled || busy()}
          title={sizeLabel()}
          aria-label={sizeLabel()}
          onClick={() => setSize(iconSizes[(iconSizes.indexOf(size()) + 1) % iconSizes.length]!)}
        >
          <Icon name="density" />
        </button>
      </div>
      <div class="category-icon-browser">
        <nav ref={navigation} aria-label={text("ui.settings.categoryIconPickerTitle")}>
          <For each={[{ id: "all" }, ...options.groups, { id: "custom" }]}>
            {(entry) => (
              <button
                type="button"
                data-icon-group={entry.id}
                aria-pressed={group() === entry.id}
                disabled={props.disabled}
                onClick={() => setGroup(entry.id)}
              >
                {text(("ui.categoryIconGroups." + entry.id) as IconPickerKey)}
              </button>
            )}
          </For>
        </nav>
        <div class="category-icon-scroll" ref={scrollRef}>
          <div class="category-icon-grid">
            <For each={choices().slice(0, limit())}>
              {(choice) => (
                <button
                  type="button"
                  disabled={props.disabled}
                  aria-label={choice.label}
                  title={choice.label}
                  aria-pressed={choice.selected()}
                  onClick={() => choice.select()}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    if (!choice.custom || props.disabled || busy()) return;
                    const bounds = event.currentTarget.getBoundingClientRect();
                    setMenu({
                      x: event.clientX || event.clientY ? event.clientX : bounds.left,
                      y: event.clientX || event.clientY ? event.clientY : bounds.bottom,
                      actions: [
                        {
                          icon: "remove",
                          label: text("ui.settings.deleteCustomIcon"),
                          run: () => props.onDelete(choice.id)
                        }
                      ]
                    });
                  }}
                >
                  <img
                    loading="lazy"
                    src={choice.source}
                    alt=""
                    width={iconPixels[size()]}
                    height={iconPixels[size()]}
                  />
                </button>
              )}
            </For>
          </div>
        </div>
      </div>
      <Show when={menu()}>
        {(current) => <ContextMenu {...current()} mount={props.mount()} onClose={() => setMenu(null)} />}
      </Show>
      <Show when={error()}>
        <StatusMessage source="category-icon-import" level="error">
          {text(error()!)}
        </StatusMessage>
      </Show>
    </section>
  );
}

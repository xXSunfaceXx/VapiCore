import { Show } from "solid-js";
import { Icon } from "../../components/Icon";
import type { Language } from "../../labels";
import { exchangeText, recipeQrText } from "./text";
import type { ExchangeTarget } from "./ExchangePanel";
import type { MenuAction } from "../../components/ContextMenu";
import type { QrCopyRequest } from "../../../shared/application/recipe-qr-contract";

export type CopyEntryQr = (request: QrCopyRequest, onCopied?: () => void) => void;

export function createTableExport(
  group: "ingredients" | "recipes",
  selected: () => ReadonlySet<string>,
  language: () => Language,
  onOpen: (target: ExchangeTarget) => void
) {
  const open = (rowId?: string) => {
    const fixed = rowId && !selected().has(rowId) ? [rowId] : null;
    onOpen({
      mode: "export",
      group,
      get ids() {
        return fixed ?? [...selected()];
      }
    });
  };
  const menu = (rowId: string, onCopyQr?: CopyEntryQr): MenuAction[] => {
    const actions: MenuAction[] = [
      { label: exchangeText(language())("export"), icon: "export", run: () => open(rowId) }
    ];
    if (onCopyQr && (!selected().has(rowId) || selected().size === 1))
      actions.push({
        label: recipeQrText(language())("ui.actions.exportQr"),
        icon: "exportQr",
        feedback: "copy",
        run: (onCopied) => onCopyQr({ group, id: rowId }, onCopied)
      });
    return actions;
  };
  return { open, menu };
}

export function ExchangeActions(props: {
  language: Language;
  blocked: boolean;
  onImport?: () => void;
  onExport?: () => void;
}) {
  return (
    <>
      <Show when={props.onImport}>
        <button
          type="button"
          class="icon-button"
          data-import-open
          aria-label={exchangeText(props.language)("import")}
          title={exchangeText(props.language)("import")}
          disabled={props.blocked}
          onClick={() => props.onImport?.()}
        >
          <Icon name="import" />
        </button>
      </Show>
      <Show when={props.onExport}>
        <button
          type="button"
          class="icon-button"
          data-export-open
          aria-label={exchangeText(props.language)("export")}
          title={exchangeText(props.language)("export")}
          disabled={props.blocked}
          onClick={() => props.onExport?.()}
        >
          <Icon name="export" />
        </button>
      </Show>
    </>
  );
}

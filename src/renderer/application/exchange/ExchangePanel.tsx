import { DRAWER_PAGE_SIZE } from "../../../shared/constants";
import { RecipeImportFlavors } from "./RecipeImportFlavors";
import { TemplateStoragePreview } from "./TemplateStoragePreview";
import { RecipeFolderImport } from "./RecipeFolderImport";
import { createRecipeFolderStore } from "./folder-store";
import { TablePagination } from "../../components/TablePagination";
import { createSelectBinding } from "../../components/createSelectBinding";
import { createQrExportStore } from "./qr-export-store";
import type { QrExportRequest } from "../../../shared/application/recipe-qr-contract";
import type { IngredientQrField } from "../../../shared/application/ingredient-qr";
import { IngredientQrOptions } from "./IngredientQrOptions";
import { RecipeQrCopyButton } from "./RecipeQrCopyButton";
import { RecipeSourceInput } from "./RecipeSourceInput";
import { createSignal, createMemo, createEffect, onCleanup, Show, For, untrack, on } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type {
  ExchangePreview,
  ExchangeExport,
  ExchangeKind
} from "../../../shared/application/exchange-contract";
import type { Language, LabelKey } from "../../labels";
import type { WorkflowText } from "../text";
import { StatusMessage } from "../../status/Status";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { TableColumnsMenu } from "../../components/TableColumnsMenu";
import { Icon } from "../../components/Icon";
import { emptyTableLayout } from "../../table-layout";
import { sortTableRows } from "../../table-sort";
import { createExchangeStore } from "./store";
import { exchangeText, exchangeError, recipeInputText, recipeQrText } from "./text";
import { isRecipeExchangeKind } from "../../../shared/application/exchange-contract";
import { importTemplateText, type ImportTemplateTextKey } from "../import-templates/text";
import "./exchange.css";
export type ExchangeTarget = {
  mode: "import" | "export";
  group: ExchangeExport["group"];
  ids: string[] | null;
};
export function ExchangePanel(props: {
  bridge: ProfileBridge;
  target: ExchangeTarget;
  language: Language;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
  mount: () => HTMLElement;
  onBusy: (value: boolean) => void;
  onDirty: (value: boolean) => void;
  onReady: (value: boolean) => void;
  onCommitted: () => Promise<void>;
  onTemplates?: () => void;
}) {
  let form: HTMLFormElement | undefined;
  const target = untrack(() => props.target);
  const store = createExchangeStore(
    untrack(() => props.bridge),
    () => props.onCommitted()
  );
  const qr = createQrExportStore(untrack(() => props.bridge));
  const folder = createRecipeFolderStore(
    untrack(() => props.bridge),
    () => props.onCommitted()
  );
  const locked = () => store.locked() || qr.busy() || folder.locked();
  const busy = () => store.busy() || qr.busy() || folder.busy();
  const qrCopy = (key: Parameters<ReturnType<typeof recipeQrText>>[0]) => recipeQrText(props.language)(key);
  const text = exchangeText;
  const copy = (key: Parameters<ReturnType<typeof text>>[0], values: Record<string, string | number> = {}) =>
    text(props.language)(key, values);
  const [choiceKind, setChoiceKind] = createSignal<ExchangeKind | "">("");
  const [source, setSource] = createSignal<"file" | "folder" | "atf-url" | "elr-text" | "qr-image">("file");
  const [sourceText, setSourceText] = createSignal("");
  const pasteRecipe = async () => {
    const value = await store.readClipboard();
    if (value !== null) {
      store.clearPreview();
      setSourceText(value);
    }
  };
  const [format, setFormat] = createSignal<ExchangeExport["format"] | "qr">(
    target.group === "premixes" ? "vapicore-recipe" : "atf-pair"
  );
  const markedIds = createMemo(() => props.target.ids ?? []);
  const [selectionOnly, setSelectionOnly] = createSignal(untrack(markedIds).length > 0);
  const [includeStock, setIncludeStock] = createSignal(false);
  const [includeCosts, setIncludeCosts] = createSignal(false);
  const [includeNotes, setIncludeNotes] = createSignal(false);
  const [excludeStock, setExcludeStock] = createSignal(false);
  const linkImport = () => store.preview()?.source === "atf-url";
  const [addToStash, setAddToStash] = createSignal(true);
  const [addToWishlist, setAddToWishlist] = createSignal(false);
  const [reviewRows, setReviewRows] = createSignal<Set<number>>(new Set());
  const recipeFlavors = createMemo(() =>
    (store.preview()?.recipeFlavors ?? []).filter((flavor) =>
      flavor.recipes.some((index) => store.selected().has(String(index)))
    )
  );
  const [layout, setLayout] = createSignal(emptyTableLayout());
  const [page, setPage] = createSignal(0);
  const previewToken = createMemo(() => store.preview()?.token);
  createEffect(() => {
    props.onBusy(locked());
    props.onDirty(
      Boolean(
        store.preview()?.eligible ||
        store.choice() ||
        store.pending() ||
        sourceText().trim() ||
        folder.dirty()
      )
    );
  });
  createEffect(() => {
    if (store.result()) setSourceText("");
  });
  createEffect(
    on(previewToken, () => {
      setExcludeStock(false);
      setReviewRows(new Set<number>());
      setAddToStash(true);
      setAddToWishlist(false);
      setPage(0);
    })
  );
  onCleanup(() => {
    props.onBusy(false);
    props.onDirty(false);
    props.onReady(false);
  });
  createEffect(
    on(
      () => store.choice()?.token,
      () => setChoiceKind("")
    )
  );
  createEffect(() => {
    const conflicts = store.conflicts();
    if (conflicts.size) setReviewRows((previous) => new Set([...previous, ...conflicts]));
  });
  const templateCopy = (key: ImportTemplateTextKey) => importTemplateText(props.language)(key);
  const kindLabel = (kind: ExchangeKind) =>
    kind === "stash-template"
      ? templateCopy("ingredientTemplate")
      : kind === "recipe-template"
        ? templateCopy("recipeTemplate")
        : copy(
            kind === "recipe-file"
              ? "recipeFile"
              : kind === "stash-atf"
                ? "atfStash"
                : kind === "stash-elr"
                  ? "elrStash"
                  : "vccStash"
          );
  const recipe = () => isRecipeExchangeKind(store.preview()?.kind);
  const selectedIds = () => (selectionOnly() ? markedIds() : null);
  const qrId = createMemo(() => {
    const ids = markedIds();
    return format() === "qr" && ids.length === 1 ? ids[0] : undefined;
  });
  const exportReady = () => {
    if (format() === "qr") return Boolean(qrId());
    const ids = selectedIds();
    return format() === "vapicore-recipe" ? ids?.length === 1 : ids === null || ids.length > 0;
  };
  const [availableFields, setAvailableFields] = createSignal<IngredientQrField[]>([]);
  const [fieldChoice, setFieldChoice] = createSignal<{ id: string; fields: IngredientQrField[] }>();
  const noFields: IngredientQrField[] = [];
  const selectedFields = createMemo(() => {
    const choice = fieldChoice();
    return choice && choice.id === qrId() ? choice.fields : noFields;
  });
  createEffect(
    on(qrId, () => {
      setFieldChoice(undefined);
      setAvailableFields([]);
    })
  );
  const qrRequest = createMemo<QrExportRequest | undefined>(() => {
    const id = qrId();
    if (!id) return;
    return target.group === "ingredients"
      ? { id, group: target.group, fields: selectedFields() }
      : { id, group: target.group };
  });
  const [pendingQr, setPendingQr] = createSignal<QrExportRequest>();
  createEffect(
    on(qrRequest, (request) => {
      qr.clear();
      setPendingQr(request);
    })
  );
  createEffect(
    on([pendingQr, qr.busy], ([request, busy]) => {
      if (!request || busy) return;
      setPendingQr(undefined);
      void qr.load(request);
    })
  );
  createEffect(
    on(qr.preview, (view) => {
      if (view?.availableFields) setAvailableFields(view.availableFields);
    })
  );
  const ready = () =>
    !locked() &&
    (props.target.mode === "export"
      ? exportReady() && (format() !== "qr" || Boolean(qr.preview()))
      : source() === "folder"
        ? folder.ready()
        : Boolean(store.preview()?.eligible) &&
          !store.conflicts().size &&
          (!isRecipeExchangeKind(store.preview()?.kind) || store.selected().size > 0) &&
          (!store.preview()?.stockConfirmation || excludeStock()));
  createEffect(() => props.onReady(ready()));
  type Row = ExchangePreview["recipes"][number];
  const columns = createMemo<TableColumn<Row>[]>(() => [
    {
      id: "name",
      label: copy("name"),
      weight: 68,
      value: (row) => store.names()[row.index] ?? row.name,
      content: (row) => (
        <div class="exchange-recipe-name">
          <input
            data-import-name={row.index}
            aria-describedby={store.conflicts().has(row.index) ? "exchange-rename-" + row.index : undefined}
            aria-label={copy("name") + ": " + row.name}
            placeholder={props.workflow("ui.recipe.namePlaceholder")}
            aria-invalid={store.conflicts().has(row.index) || undefined}
            maxlength={512}
            value={store.names()[row.index] ?? row.name}
            disabled={store.locked()}
            onInput={(event) => store.updateName(row.index, event.currentTarget.value)}
          />
          <Show when={store.conflicts().has(row.index)}>
            <small id={"exchange-rename-" + row.index}>{copy("renameRecipe")}</small>
          </Show>
        </div>
      )
    },
    { id: "flavors", label: copy("flavors"), weight: 32, value: (row) => row.flavors }
  ]);
  const rows = createMemo(() =>
    sortTableRows(
      (store.preview()?.recipes ?? []).filter((row) => !linkImport() || reviewRows().has(row.index)),
      columns(),
      layout().sort,
      props.language
    )
  );
  const currentPage = () => Math.min(page(), Math.max(0, Math.ceil(rows().length / DRAWER_PAGE_SIZE) - 1));
  const focusConflict = () => {
    const position = rows().findIndex((row) => store.conflicts().has(row.index));
    const row = rows()[position];
    if (!row) return;
    if (layout().hidden.includes("name"))
      setLayout((current) => ({ ...current, hidden: current.hidden.filter((id) => id !== "name") }));
    setPage(Math.floor(position / DRAWER_PAGE_SIZE));
    queueMicrotask(() => {
      const input = form?.querySelector<HTMLInputElement>(`[data-import-name="${row.index}"]`);
      input?.focus();
      input?.select();
    });
  };
  return (
    <form
      ref={form}
      id="exchange-editor"
      class="exchange-panel"
      aria-busy={busy()}
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready()) return;
        if (props.target.mode === "import" && source() === "folder") {
          void folder.start();
          return;
        }
        if (props.target.mode === "import")
          void store.commit(
            excludeStock(),
            "recipe-only",
            recipe() ? { addToStash: addToStash(), addToWishlist: addToWishlist() } : undefined
          );
        else if (format() === "qr") void qr.finish("save");
        else
          void store.exportFile({
            group: props.target.group,
            ids: selectedIds(),
            format: format() as ExchangeExport["format"],
            includeStock: includeStock(),
            includeCosts: includeCosts(),
            includeNotes: includeNotes()
          });
      }}
    >
      <Show
        when={props.target.mode === "import"}
        fallback={
          <>
            <label>
              {copy("format")}
              <select
                name="exchange-format"
                disabled={store.locked()}
                ref={createSelectBinding(format, () => [props.target.group])}
                onChange={(event) => setFormat(event.currentTarget.value as ExchangeExport["format"] | "qr")}
              >
                <Show when={props.target.group !== "premixes"}>
                  <option value="atf-pair">ATF · JSON + CSV</option>
                  <option value="atf-json">ATF · JSON</option>
                  <option value="atf-csv">ATF · CSV</option>
                </Show>
                <Show when={props.target.group !== "ingredients"}>
                  <option value="vapicore-recipe">VapiCore · JSON</option>
                </Show>
                <option value="qr">VapiCore · QR (PNG)</option>
              </select>
            </label>
            <label>
              {copy("scope")}
              <Show
                when={format() === "qr"}
                fallback={
                  <select
                    name="exchange-scope"
                    aria-label={copy("scope")}
                    disabled={store.locked()}
                    ref={createSelectBinding(() => (selectionOnly() ? "selected" : "all"), markedIds)}
                    onChange={(event) => setSelectionOnly(event.currentTarget.value === "selected")}
                  >
                    <option value="all">{copy("all")}</option>
                    <option value="selected" disabled={!markedIds().length}>
                      {copy("selection")}
                    </option>
                  </select>
                }
              >
                <select name="exchange-scope" aria-label={copy("scope")} disabled>
                  <option value="single">
                    {qrCopy(target.group === "ingredients" ? "singleIngredient" : "singleRecipe")}
                  </option>
                </select>
              </Show>
            </label>
            <Show
              when={props.target.group === "ingredients" && format() !== "qr"}
              fallback={
                <Show when={format() === "qr"} fallback={<p>{copy("exportHint")}</p>}>
                  <p data-qr-scope-hint>
                    {target.group === "ingredients"
                      ? qrCopy(qrId() ? "singleIngredientHint" : "selectSingleIngredientHint")
                      : qrCopy(qrId() ? "singleRecipeHint" : "selectSingleRecipeHint")}
                  </p>
                  <Show when={target.group === "ingredients" && qrId()}>
                    <IngredientQrOptions
                      available={availableFields()}
                      selected={selectedFields()}
                      disabled={qr.finishing()}
                      language={props.language}
                      onChange={(fields) => {
                        const id = qrId();
                        if (id) setFieldChoice({ id, fields });
                      }}
                    />
                  </Show>
                </Show>
              }
            >
              <label class="exchange-toggle">
                <input
                  type="checkbox"
                  role="switch"
                  name="includeStock"
                  disabled={store.locked()}
                  checked={includeStock()}
                  onChange={(event) => setIncludeStock(event.currentTarget.checked)}
                />
                <span>{copy("ui.exportDialog.includeStock")}</span>
              </label>
              <label class="exchange-toggle">
                <input
                  type="checkbox"
                  role="switch"
                  name="includeCosts"
                  disabled={store.locked()}
                  checked={includeCosts()}
                  onChange={(event) => setIncludeCosts(event.currentTarget.checked)}
                />
                <span>{copy("ui.exportDialog.includeCosts")}</span>
              </label>
              <label class="exchange-toggle">
                <input
                  type="checkbox"
                  role="switch"
                  name="includeNotes"
                  disabled={store.locked()}
                  checked={includeNotes()}
                  onChange={(event) => setIncludeNotes(event.currentTarget.checked)}
                />
                <span>{copy("ui.exportDialog.includeNotes")}</span>
              </label>
              <p>{copy("ui.exportDialog.optionsHint")}</p>
              <p>{copy("ui.exportDialog.stashScopeHint")}</p>
            </Show>
            <Show when={format() === "qr" && exportReady()}>
              <Show when={qr.preview()}>
                {(value) => (
                  <>
                    <p
                      data-qr-recipe-name={target.group !== "ingredients" ? "" : undefined}
                      data-qr-ingredient-name={target.group === "ingredients" ? "" : undefined}
                    >
                      {value().name}
                    </p>
                    <RecipeQrCopyButton
                      preview={value()}
                      disabled={locked()}
                      copied={qr.completed() === "copy"}
                      label={qrCopy("ui.recipe.qrClickToCopy")}
                      copiedLabel={qrCopy("copied")}
                      mount={props.mount}
                      onCopy={() => void qr.finish("copy")}
                    />
                  </>
                )}
              </Show>
              <button
                type="button"
                data-qr-reload
                disabled={locked()}
                onClick={() => setPendingQr(qrRequest())}
              >
                {qrCopy("refresh")}
              </button>
            </Show>
            <Show when={format() === "vapicore-recipe" && !exportReady()}>
              <StatusMessage source="export-single" level="info">
                {copy("single")}
              </StatusMessage>
            </Show>
          </>
        }
      >
        <RecipeSourceInput
          language={props.language}
          source={source()}
          value={sourceText()}
          blocked={locked()}
          onSource={(value) => {
            store.clearPreview();
            folder.clear();
            setSource(value);
            setSourceText("");
          }}
          onInput={(value) => {
            store.clearPreview();
            setSourceText(value);
          }}
          onPaste={pasteRecipe}
          onPickQr={store.pickQr}
          onPrepare={store.prepare}
        />
        <Show when={source() === "folder"}>
          <RecipeFolderImport
            store={folder}
            language={props.language}
            text={props.text}
            workflow={props.workflow}
          />
        </Show>
        <Show when={source() === "file"}>
          <p>{copy("automaticHint")}</p>
          <button
            type="button"
            data-exchange-pick
            disabled={store.locked()}
            onClick={() => void store.pick()}
          >
            <Icon name="import" />
            {copy("chooseFile")}
          </button>
          <Show when={props.onTemplates}>
            <button
              type="button"
              data-import-templates
              disabled={locked()}
              onClick={() => props.onTemplates?.()}
            >
              {templateCopy("title")}
            </button>
          </Show>
        </Show>
        <Show when={store.choice()}>
          {(value) => (
            <>
              <p class="exchange-filename" title={value().filename}>
                {value().filename}
              </p>
              <label>
                {copy("format")}
                <select
                  ref={createSelectBinding(choiceKind, () => value().candidates)}
                  name="exchange-choice"
                  disabled={store.locked()}
                  value={choiceKind()}
                  onChange={(event) => setChoiceKind(event.currentTarget.value as ExchangeKind | "")}
                >
                  <option value="">{copy("chooseFormat")}</option>
                  <For each={value().candidates}>
                    {(kind) => <option value={kind}>{kindLabel(kind)}</option>}
                  </For>
                </select>
              </label>
              <button
                type="button"
                data-exchange-resolve
                disabled={store.locked() || !choiceKind()}
                onClick={() => {
                  const kind = choiceKind();
                  if (kind) void store.resolve(kind);
                }}
              >
                {copy("prepareFile")}
              </button>
              <StatusMessage source="exchange-format-choice" level="info">
                {copy("ambiguous")}
              </StatusMessage>
            </>
          )}
        </Show>
        <Show when={store.preview()}>
          {(view) => (
            <>
              <h3>{copy("preview")}</h3>
              <p data-exchange-detected>
                {view().kind === "stash-template" && view().source === "qr-image"
                  ? qrCopy("ingredientCard")
                  : kindLabel(view().kind)}
              </p>
              <p class="exchange-filename" title={view().filename}>
                {view().filename}
              </p>
              <Show when={view().ignoredColumns?.length}>
                <p data-import-ignored-columns>
                  {templateCopy("ignoredColumns")}: {view().ignoredColumns?.join(", ")}
                </p>
              </Show>
              <dl class="exchange-summary">
                <dt>{copy("total")}</dt>
                <dd>{view().total}</dd>
                <dt>{copy("eligible")}</dt>
                <dd>{view().eligible}</dd>
                <dt>{copy("existing")}</dt>
                <dd>{view().skippedExisting}</dd>
                <Show when={view().duplicates > 0 || !isRecipeExchangeKind(view().kind)}>
                  <dt>{copy("duplicates")}</dt>
                  <dd>{view().duplicates}</dd>
                </Show>
                <Show when={view().invalid > 0 || !isRecipeExchangeKind(view().kind)}>
                  <dt>{copy("invalid")}</dt>
                  <dd>{view().invalid}</dd>
                </Show>
                <Show when={["stash-elr", "stash-vcc", "stash-template"].includes(view().kind)}>
                  <dt>{copy("mapped")}</dt>
                  <dd>{view().matchedAtf}</dd>
                  <dt>{copy("unresolved")}</dt>
                  <dd>{view().unresolved}</dd>
                </Show>
              </dl>
              <Show when={isRecipeExchangeKind(view().kind) && !view().recipes.length}>
                <p>{copy("noNewRecipes")}</p>
              </Show>
              <Show when={isRecipeExchangeKind(view().kind) && view().recipes.length > 0}>
                <RecipeImportFlavors
                  rows={recipeFlavors()}
                  selected={store.selectedFlavors()}
                  onSelection={store.selectFlavors}
                  stash={addToStash()}
                  wishlist={addToWishlist()}
                  onStash={setAddToStash}
                  onWishlist={setAddToWishlist}
                  language={props.language}
                  text={props.text}
                  disabled={store.locked()}
                />
                <Show when={!linkImport() || reviewRows().size > 0}>
                  <Show when={linkImport()}>
                    <h3>{copy("conflictingRecipes")}</h3>
                  </Show>
                  <div class="exchange-table-tools">
                    <TableColumnsMenu
                      tableKey="recipe-import"
                      columns={columns()}
                      layout={layout()}
                      onLayout={setLayout}
                      text={props.text}
                      mount={props.mount}
                    />
                  </div>
                  <DataTable
                    rows={rows().slice(
                      currentPage() * DRAWER_PAGE_SIZE,
                      (currentPage() + 1) * DRAWER_PAGE_SIZE
                    )}
                    rowId={(row) => String(row.index)}
                    columns={columns()}
                    language={props.language}
                    text={props.text}
                    label={copy("preview")}
                    layout={layout()}
                    onLayout={setLayout}
                    selection={store.selected()}
                    onSelection={store.select}
                  />
                  <Show when={rows().length > DRAWER_PAGE_SIZE}>
                    <TablePagination
                      total={rows().length}
                      page={currentPage()}
                      pageSize={DRAWER_PAGE_SIZE}
                      onPage={setPage}
                      text={props.text}
                    />
                  </Show>
                </Show>
              </Show>
              <TemplateStoragePreview preview={view()} language={props.language} />
              <Show when={view().skippedCategoryNames?.length}>
                <p>
                  {recipeQrText(props.language)("skippedCategories", {
                    names: view().skippedCategoryNames!.join(", ")
                  })}
                </p>
              </Show>
              <Show when={view().skippedStorageLocation}>
                <p>{qrCopy("skippedStorage")}</p>
              </Show>
              <Show when={view().stockConfirmation}>
                <p>
                  {copy("ui.native.importStockDetail", { count: view().stockCount, amount: view().stockMl })}
                </p>
                <label class="exchange-toggle">
                  <input
                    type="checkbox"
                    role="switch"
                    name="excludeStock"
                    disabled={store.locked()}
                    checked={excludeStock()}
                    onChange={(event) => setExcludeStock(event.currentTarget.checked)}
                  />
                  <span>{copy("confirmStock")}</span>
                </label>
              </Show>
            </>
          )}
        </Show>
      </Show>
      <Show when={!store.busy() && store.preview()?.failures?.length}>
        <StatusMessage source="exchange-failed-sources" level="warning">
          {recipeInputText(props.language)("failedSources", {
            details: store
              .preview()!
              .failures!.map((failure) =>
                recipeInputText(props.language)("sourceFailure", {
                  index: failure.index + 1,
                  reason: exchangeError(failure.code, props.language, props.workflow, true)
                })
              )
              .join(" · ")
          })}
        </StatusMessage>
      </Show>
      <Show when={store.progress()}>
        {(progress) => (
          <StatusMessage
            source="exchange-progress"
            active={progress().phase !== "cancelled"}
            level="info"
            actions={[
              {
                id: "cancel-input",
                label: props.workflow("ui.setup.cancelAction"),
                disabled: progress().phase === "cancelled",
                run: () => void store.cancelInput()
              }
            ]}
          >
            {progress().source === "qr-image" && progress().phase !== "cancelled"
              ? qrCopy("progress")
              : recipeInputText(props.language)(
                  progress().phase === "cancelled"
                    ? "cancelling"
                    : progress().source === "elr-text"
                      ? "textProgress"
                      : "progress",
                  { completed: progress().completed, total: progress().total, failed: progress().failed }
                )}
          </StatusMessage>
        )}
      </Show>
      <Show when={store.controlError()}>
        <StatusMessage source="exchange-cancel-error" level="error">
          {props.workflow("genericError")}
        </StatusMessage>
      </Show>
      <Show when={store.busy() && !store.progress()}>
        <StatusMessage source="exchange-working" active level="info">
          {props.workflow("ui.common.loading")}
        </StatusMessage>
      </Show>
      <Show when={store.conflicts().size}>
        <StatusMessage
          source="exchange-conflict"
          level="warning"
          actions={[
            { id: "rename-recipe", label: copy("renameRecipe"), disabled: store.locked(), run: focusConflict }
          ]}
        >
          {copy("conflicts")}
        </StatusMessage>
      </Show>
      <Show when={store.error()}>
        {(code) => (
          <StatusMessage
            source="exchange-error"
            active={Boolean(store.pending())}
            level="error"
            actions={
              store.preview()
                ? [
                    {
                      id: "retry",
                      label: store.pending() ? props.workflow("ui.common.retry") : copy("refresh"),
                      disabled: store.busy(),
                      run: () => void store.retry()
                    }
                  ]
                : []
            }
          >
            {exchangeError(code(), props.language, props.workflow, recipe())}
          </StatusMessage>
        )}
      </Show>
      <Show when={store.result()}>
        {(result) => (
          <StatusMessage source="exchange-result" level="success">
            {copy("imported", { count: result().imported, skipped: result().skipped })}
          </StatusMessage>
        )}
      </Show>
      <Show when={store.exported()}>
        {(result) => (
          <StatusMessage source="exchange-exported" level="success">
            {copy("exported", {
              count: result().exported,
              skipped: result().skipped,
              unresolved: result().unresolved
            })}
          </StatusMessage>
        )}
      </Show>
      <Show when={qr.error()}>
        {(code) => (
          <StatusMessage source="qr-export-error" level="error">
            {exchangeError(code(), props.language, props.workflow, true)}
          </StatusMessage>
        )}
      </Show>
      <Show when={qr.completed()}>
        {(action) => (
          <StatusMessage source="qr-export-done" level="success">
            {qrCopy(action() === "copy" ? "status.qrCopySuccess" : "saved")}
          </StatusMessage>
        )}
      </Show>
      <Show when={store.refreshFailed()}>
        <StatusMessage
          source="exchange-refresh"
          level="warning"
          actions={[{ id: "refresh", label: props.workflow("refresh"), run: () => void store.refresh() }]}
        >
          {copy("status.savedRefreshFailed")}
        </StatusMessage>
      </Show>
    </form>
  );
}

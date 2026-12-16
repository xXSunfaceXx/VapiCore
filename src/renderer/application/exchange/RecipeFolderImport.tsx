import { DRAWER_PAGE_SIZE } from "../../../shared/constants";
import { createMemo, createSignal, Show } from "solid-js";
import type { Language, LabelKey } from "../../labels";
import type { WorkflowText } from "../text";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { TablePagination } from "../../components/TablePagination";
import { emptyTableLayout } from "../../table-layout";
import { StatusMessage } from "../../status/Status";
import { Icon } from "../../components/Icon";
import { exchangeText, exchangeError } from "./text";
import type { RecipeFolderStore } from "./folder-store";
import type { RecipeFolderState } from "../../../shared/application/recipe-folder-contract";
import { RECIPE_FOLDER_MAX_FILES } from "../../../shared/application/recipe-folder-contract";

export function RecipeFolderImport(props: {
  store: RecipeFolderStore;
  language: Language;
  text: (key: LabelKey) => string;
  workflow: WorkflowText;
}) {
  const copy = (
    key: Parameters<ReturnType<typeof exchangeText>>[0],
    values: Record<string, string | number> = {}
  ) => exchangeText(props.language)(key, values);
  const [page, setPage] = createSignal(0);
  const [layout, setLayout] = createSignal(emptyTableLayout());
  type Row = RecipeFolderState["files"][number];
  const columns = createMemo<TableColumn<Row>[]>(() => [
    { id: "name", label: copy("folderFile"), weight: 60, value: (row) => row.name },
    {
      id: "status",
      label: copy("folderStatus"),
      weight: 40,
      value: (row) =>
        copy(
          row.status === "failed"
            ? "folderFailed"
            : row.status === "done"
              ? "folderDone"
              : row.status === "running"
                ? "folderRunning"
                : "folderPending"
        ),
      content: (row) => (
        <span title={row.error ? exchangeError(row.error, props.language, props.workflow, true) : undefined}>
          {row.error
            ? exchangeError(row.error, props.language, props.workflow, true)
            : copy(
                row.status === "done"
                  ? "folderDone"
                  : row.status === "running"
                    ? "folderRunning"
                    : "folderPending"
              )}
        </span>
      )
    }
  ]);
  return (
    <div class="recipe-folder-import">
      <p>{copy("folderHint")}</p>
      <button
        type="button"
        data-recipe-folder-pick
        disabled={props.store.locked()}
        onClick={() => {
          setPage(0);
          void props.store.pick();
        }}
      >
        <Icon name="import" />
        {copy("chooseRecipeFolder")}
      </button>
      <Show when={props.store.state()}>
        {(state) => (
          <>
            <p class="exchange-filename">{state().folder}</p>
            <dl class="exchange-summary">
              <dt>{copy("folderFiles")}</dt>
              <dd>{state().files.length}</dd>
              <dt>{copy("folderImported")}</dt>
              <dd>{state().imported}</dd>
              <dt>{copy("folderSkipped")}</dt>
              <dd>{state().skipped}</dd>
              <dt>{copy("folderRenamed")}</dt>
              <dd>{state().renamed}</dd>
            </dl>
            <Show when={state().phase === "ready"}>
              <div class="exchange-flavors-options">
                <label class="check-field">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={props.store.options().addToStash}
                    disabled={props.store.locked()}
                    onChange={(event) =>
                      props.store.setOptions({
                        ...props.store.options(),
                        addToStash: event.currentTarget.checked
                      })
                    }
                  />
                  {copy("folderStash")}
                </label>
                <label class="check-field">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={props.store.options().addToWishlist}
                    disabled={props.store.locked()}
                    onChange={(event) =>
                      props.store.setOptions({
                        ...props.store.options(),
                        addToWishlist: event.currentTarget.checked
                      })
                    }
                  />
                  {copy("folderWishlist")}
                </label>
              </div>
            </Show>
            <DataTable
              rows={state().files.slice(page() * DRAWER_PAGE_SIZE, (page() + 1) * DRAWER_PAGE_SIZE)}
              rowId={(row) => row.name}
              columns={columns()}
              language={props.language}
              text={props.text}
              label={copy("folderFiles")}
              layout={layout()}
              onLayout={setLayout}
            />
            <Show when={state().files.length > DRAWER_PAGE_SIZE}>
              <TablePagination
                total={state().files.length}
                page={page()}
                pageSize={DRAWER_PAGE_SIZE}
                onPage={setPage}
                text={props.text}
              />
            </Show>
            <Show when={state().phase === "running" || props.store.busy()}>
              <StatusMessage
                source="recipe-folder-progress"
                active
                level="info"
                actions={[
                  {
                    id: "cancel",
                    label: props.workflow("ui.setup.cancelAction"),
                    run: () => void props.store.cancel()
                  }
                ]}
              >
                {copy("folderProgress", {
                  completed: state().files.filter((row) => ["done", "failed"].includes(row.status)).length,
                  total: state().files.length,
                  count: state().imported
                })}
              </StatusMessage>
            </Show>
            <Show when={state().phase === "complete" || state().phase === "cancelled"}>
              <StatusMessage
                source="recipe-folder-result"
                level={
                  state().phase === "cancelled" || state().files.some((row) => row.status === "failed")
                    ? "warning"
                    : "success"
                }
              >
                {copy(state().phase === "cancelled" ? "folderCancelled" : "folderFinished", {
                  count: state().imported,
                  skipped: state().skipped,
                  failed: state().files.filter((row) => row.status === "failed").length
                })}
              </StatusMessage>
            </Show>
          </>
        )}
      </Show>
      <Show when={props.store.error()}>
        {(code) => (
          <StatusMessage
            source="recipe-folder-error"
            active={Boolean(props.store.pending())}
            level="error"
            actions={
              props.store.state()
                ? [
                    {
                      id: "retry",
                      label: props.workflow("ui.common.retry"),
                      disabled: props.store.busy(),
                      run: () => void props.store.retry()
                    }
                  ]
                : []
            }
          >
            {code() === "EXCHANGE_BATCH_TOO_LARGE"
              ? copy("folderLimit", { count: RECIPE_FOLDER_MAX_FILES })
              : exchangeError(code(), props.language, props.workflow, true)}
          </StatusMessage>
        )}
      </Show>
      <Show when={props.store.refreshFailed()}>
        <StatusMessage
          source="recipe-folder-refresh"
          level="warning"
          actions={[
            { id: "refresh", label: props.workflow("refresh"), run: () => void props.store.refresh() }
          ]}
        >
          {copy("status.savedRefreshFailed")}
        </StatusMessage>
      </Show>
    </div>
  );
}

import { For, Show } from "solid-js";
import { listPageSizeOptions, type ListPageSize } from "../../shared/application/list-state-contract";
import type { LabelKey } from "../labels";

export function TablePagination(props: {
  total: number;
  page: number;
  pageSize: number;
  onPage: (page: number) => void;
  onPageSize?: (size: ListPageSize) => void;
  disabled?: boolean;
  text: (key: LabelKey) => string;
}) {
  const pages = () => Math.max(1, Math.ceil(props.total / props.pageSize));
  const current = () => Math.max(0, Math.min(props.page, pages() - 1));
  const navigate = (page: number) => {
    const next = Math.max(0, Math.min(page, pages() - 1));
    if (!props.disabled && next !== current()) props.onPage(next);
  };
  return (
    <footer class="table-pagination">
      <nav class="table-pagination-actions" aria-label={props.text("pagination")}>
        <button
          type="button"
          title={props.text("firstPage")}
          aria-label={props.text("firstPage")}
          disabled={props.disabled || current() === 0}
          onClick={() => navigate(0)}
        >
          <span aria-hidden="true">«</span>
        </button>
        <button
          type="button"
          title={props.text("previous")}
          aria-label={props.text("previous")}
          disabled={props.disabled || current() === 0}
          onClick={() => navigate(current() - 1)}
        >
          <span aria-hidden="true">‹</span>
        </button>
        <span class="table-pagination-current">
          {current() + 1} / {pages()}
        </span>
        <button
          type="button"
          title={props.text("next")}
          aria-label={props.text("next")}
          disabled={props.disabled || current() + 1 >= pages()}
          onClick={() => navigate(current() + 1)}
        >
          <span aria-hidden="true">›</span>
        </button>
        <button
          type="button"
          title={props.text("lastPage")}
          aria-label={props.text("lastPage")}
          disabled={props.disabled || current() + 1 >= pages()}
          onClick={() => navigate(pages() - 1)}
        >
          <span aria-hidden="true">»</span>
        </button>
      </nav>
      <div class="table-pagination-info">
        <span class="table-pagination-range">
          {props.total ? current() * props.pageSize + 1 : 0}–
          {Math.min((current() + 1) * props.pageSize, props.total)} / {props.total}
        </span>
        <Show when={props.onPageSize}>
          <select
            aria-label={props.text("pageSize")}
            value={props.pageSize}
            disabled={props.disabled}
            onChange={(event) => {
              const size = listPageSizeOptions.find((value) => String(value) === event.currentTarget.value);
              if (!props.disabled && size !== undefined) props.onPageSize?.(size);
            }}
          >
            <For each={listPageSizeOptions}>{(size) => <option value={size}>{size}</option>}</For>
          </select>
        </Show>
      </div>
    </footer>
  );
}

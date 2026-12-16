import { createMemo, createSignal, For, Show } from "solid-js";
import type { AromaMapData } from "../../../shared/application/aroma-map-contract";
import { DataTable, type TableColumn } from "../../components/DataTable";
import { BackArrow } from "../../components/Icon";
import { TablePagination } from "../../components/TablePagination";
import { StarIcons } from "../../components/StarIcon";
import { emptyTableLayout } from "../../table-layout";
import { messages, type Language } from "../../labels";
import type { AromaMapStore } from "./store";
import type { AromaMapText } from "./text";
import "./aroma-map.css";

export function AromaMapDetails(props: {
  store: AromaMapStore;
  text: AromaMapText;
  language: Language;
  onCenter: (id: string) => void;
}) {
  const data = () => props.store.ready();
  const selected = () => props.store.selection();
  const detail = () => props.store.details();
  const names = () =>
    [...new Set([...selected().combinationIds, ...selected().selectedIds])]
      .map((id) => props.store.nodeById(id))
      .filter((n) => !!n);
  const [layout, setLayout] = createSignal(emptyTableLayout());
  type Recipe = AromaMapData["recipes"][number];
  const columns = createMemo<TableColumn<Recipe>[]>(() => [
    { id: "name", label: props.text("recipes"), weight: 3, sortable: false, value: (row) => row.name },
    {
      id: "rating",
      label: props.text("rating"),
      weight: 2,
      sortable: false,
      value: (row) => row.rating,
      initialSortDirection: -1,
      content: (row) => (
        <span class="aroma-map-stars" aria-label={`${row.rating} / 5`}>
          <StarIcons value={row.rating} />
        </span>
      )
    }
  ]);
  const partners = () =>
    !selected().combinationIds.length && props.store.view() !== "table" && selected().selectedIds.length === 1
      ? (data()?.edges ?? []).filter(
          (e) => e.source === selected().selectedIds[0] || e.target === selected().selectedIds[0]
        )
      : [];
  return (
    <div class="aroma-map-details" aria-busy={props.store.pending()}>
      <Show when={props.store.canGoBack()}>
        <button
          type="button"
          class="aroma-map-back icon-button"
          aria-label={props.text("back")}
          title={props.text("back")}
          onClick={() => props.store.back()}
        >
          <BackArrow />
        </button>
      </Show>
      <h3>
        {names()
          .map((n) => (n.manufacturer ? n.manufacturer + " · " : "") + n.name)
          .join(" + ")}
      </h3>
      <Show
        when={
          !selected().combinationIds.length &&
          props.store.view() !== "table" &&
          selected().selectedIds.length === 1 &&
          names().length
        }
      >
        <button type="button" data-aroma-center onClick={() => props.onCenter(selected().selectedIds[0]!)}>
          {props.text("center")}
        </button>
      </Show>
      <Show
        when={
          selected().combinationIds.length > 0 &&
          selected().selectedIds.length === 1 &&
          !selected().combinationIds.includes(selected().selectedIds[0]!) &&
          props.store.nodeById(selected().selectedIds[0]!)?.kind === "Flavor"
        }
      >
        <button
          type="button"
          data-aroma-combination-add
          disabled={props.store.pending() || props.store.loading()}
          onClick={() => props.store.addToCombination(selected().selectedIds[0]!)}
        >
          {props.text("combinationAdd")}
        </button>
      </Show>
      <div class="aroma-map-recipes" inert={props.store.pending()}>
        <DataTable
          label={props.text("recipes")}
          rows={detail()?.recipes ?? []}
          columns={columns()}
          rowId={(row) => row.id}
          language={props.language}
          text={(key) => messages[props.language][key]}
          layout={layout()}
          onLayout={setLayout}
          emptyText={props.text(props.store.pending() ? "loading" : "noRecipes")}
        />
      </div>
      <Show when={detail() && detail()!.totalRecipes > detail()!.pageSize}>
        <div class="aroma-map-detail-pagination" data-aroma-detail-pagination>
          <TablePagination
            total={detail()!.totalRecipes}
            page={detail()!.page - 1}
            pageSize={detail()!.pageSize}
            onPage={(page) => props.store.setDetailPage(page + 1)}
            disabled={props.store.pending()}
            text={(key) => messages[props.language][key]}
          />
        </div>
      </Show>
      <Show when={partners().length && !props.store.pending()}>
        <h3>{props.text("partners")}</h3>
        <ul class="aroma-map-partner-list">
          <For each={partners()}>
            {(edge) => {
              const other = () =>
                data()?.nodes.find(
                  (n) => n.id === (edge.source === selected().selectedIds[0] ? edge.target : edge.source)
                );
              return (
                <li>
                  <button type="button" onClick={() => props.store.openDetails([edge.source, edge.target])}>
                    <span>
                      {other()?.manufacturer} · {other()?.name}
                    </span>
                    <strong>{edge.recipes}</strong>
                  </button>
                </li>
              );
            }}
          </For>
        </ul>
      </Show>
    </div>
  );
}

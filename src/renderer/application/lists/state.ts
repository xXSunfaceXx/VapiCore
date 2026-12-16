import { batch, createMemo, createSignal, untrack, type Accessor } from "solid-js";
import { createTableScrollState } from "../../table-scroll";
import {
  defaultListFilters,
  type ListFilters,
  type ListGroup
} from "../../../shared/application/list-state-contract";
import type { WorkspacePreferences } from "../../../shared/application/workspace-contract";

const createEntry = () => {
  const [page, setPage] = createSignal(0);
  const [selected, setSelected] = createSignal<Set<string>>(new Set());
  const [query, setQuery] = createSignal("");
  const scroll = createTableScrollState();
  return {
    page,
    setPage,
    selected,
    setSelected,
    scroll,
    query,
    setQuery,
    clearSearch: () =>
      batch(() => {
        if (!untrack(query)) return;
        setQuery("");
        setPage(0);
        scroll.reset();
      })
  };
};
export const createListSession = () => ({
  ingredients: createEntry(),
  recipes: createEntry(),
  premixes: createEntry(),
  liquids: createEntry(),
  storage: createEntry(),
  shopping: createEntry()
});
export type ListSession = ReturnType<typeof createListSession>;
export function createListState<Group extends ListGroup>(
  group: Accessor<Group>,
  props: {
    preferences: WorkspacePreferences;
    onPreferences: (value: WorkspacePreferences) => void;
    session?: ListSession;
  }
) {
  const session = props.session ?? createListSession();
  const filters = createMemo<ListFilters[Group]>(
    () =>
      ({
        ...(props.preferences.listFilters?.[group()] ?? defaultListFilters[group()]),
        query: session[group()].query()
      }) as ListFilters[Group]
  );
  return {
    page: () => session[group()].page(),
    setPage: (value: number) => {
      const entry = session[group()];
      const next = Math.max(0, Math.floor(value));
      if (next !== untrack(entry.page)) entry.scroll.reset();
      entry.setPage(next);
    },
    scroll: () => session[group()].scroll,
    resetScroll: () => session[group()].scroll.reset(),
    selected: () => session[group()].selected(),
    setSelected: (value: Set<string> | ((previous: Set<string>) => Set<string>)) =>
      session[group()].setSelected(value),
    filters,
    update: (patch: Partial<ListFilters[Group]>) =>
      batch(() => {
        session[group()].scroll.reset();
        session[group()].setPage(0);
        const { query, ...choices } = patch;
        if (typeof query === "string") session[group()].setQuery(() => query);
        if (!Object.keys(choices).length) return;
        props.onPreferences({
          ...props.preferences,
          listFilters: {
            ...props.preferences.listFilters,
            [group()]: {
              ...(props.preferences.listFilters?.[group()] ?? defaultListFilters[group()]),
              ...choices,
              query: ""
            }
          }
        });
      })
  };
}

import type Database from "better-sqlite3-multiple-ciphers";
import {
  AROMA_MAP_BASE_FILTERS,
  aromaMapSelectionSchema,
  aromaMapFocusIds,
  type AromaMapData,
  type AromaMapNode,
  type AromaMapSelection,
  type AromaMapChoices,
  type AromaMapDetails
} from "../shared/application/aroma-map-contract";
import { recipeIngredientSource } from "./recipe-flavor-source";
import { readRecipeBaseMembers } from "./aroma-map-bases";

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const split = (value: string | null) => [
  ...new Set(
    (value ?? "")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean)
  )
];
type Member = {
  recipeId: string;
  recipeName: string;
  recipeRating: number;
  id: string;
  name: string;
  manufacturer: string;
  kind: string | null;
};
type Recipe = {
  id: string;
  name: string;
  rating: number;
  tags_csv: string | null;
  categories_csv: string | null;
};
const indexedFocusRecipes = `SELECT recipe_id FROM recipe_lines WHERE ingredient_id=@focus AND percent>0`;
function focusRecipeQuery(db: Database.Database, focus: string | null) {
  const kind = focus
    ? (db.prepare("SELECT kind FROM ingredients WHERE id=?").get(focus) as { kind: string } | undefined)?.kind
    : undefined;
  if (!kind || kind === "Flavor") return indexedFocusRecipes;
  return `${indexedFocusRecipes} UNION SELECT id FROM recipes WHERE is_premix=0 AND json_valid(payload_json)
    AND (@focus=json_extract(payload_json,'$.target.selectedPgIngredientId') OR @focus=json_extract(payload_json,'$.target.selectedVgIngredientId')
      OR @focus=json_extract(payload_json,'$.target.selectedNicIngredientId') OR @focus=json_extract(payload_json,'$.target.selectedVpgIngredientId'))`;
}
const combinationRecipes = `SELECT l.recipe_id FROM json_each(@combination) selected
  JOIN recipe_lines l ON l.ingredient_id=selected.value
  WHERE l.percent>0 GROUP BY l.recipe_id
  HAVING COUNT(DISTINCT l.ingredient_id)=json_array_length(@combination)`;
// Restrict candidates through recipe_lines before decoding snapshots. The full
// resolved type/membership check below remains authoritative for every seed.
function analysisSource(db: Database.Database, selection: AromaMapSelection) {
  const query = selection.combinationIds.length
    ? combinationRecipes
    : selection.focusId
      ? focusRecipeQuery(db, selection.focusId)
      : null;
  const params = selection.combinationIds.length
    ? [{ combination: JSON.stringify(selection.combinationIds) }]
    : selection.focusId
      ? [{ focus: selection.focusId }]
      : [];
  const source = query
    ? recipeIngredientSource.replace(
        "FROM recipes r JOIN recipe_lines",
        `FROM (SELECT * FROM recipes WHERE id IN (${query})) r JOIN recipe_lines`
      )
    : recipeIngredientSource;
  return { query, params, source };
}
const recipeMatches = (recipe: Recipe, selection: AromaMapSelection) =>
  (!selection.recipeRating ||
    (selection.recipeRating === "zero"
      ? recipe.rating === 0
      : recipe.rating >= Number(selection.recipeRating))) &&
  (!selection.tags.length || split(recipe.tags_csv).some((tag) => selection.tags.includes(tag))) &&
  (!selection.recipeCategories.length ||
    split(recipe.categories_csv).some((category) => selection.recipeCategories.includes(category)));

export function readAromaMapChoices(db: Database.Database): AromaMapChoices {
  // Current ingredients use the ingredient index, without loading recipe payloads.
  const rows = db
    .prepare(
      `SELECT i.id, i.name, i.manufacturer, i.kind FROM ingredients i
    WHERE i.kind='Flavor' AND EXISTS (SELECT 1 FROM recipe_lines l JOIN recipes r ON r.id=l.recipe_id
      WHERE l.ingredient_id=i.id AND l.percent>0 AND r.is_premix=0)`
    )
    .all() as AromaMapChoices["rows"];
  const byId = new Map(rows.map((row) => [row.id, row]));
  const missing = recipeIngredientSource.replace(
    "WHERE r.is_premix = 0",
    "WHERE i.id IS NULL AND r.is_premix = 0"
  );
  for (const row of db.prepare(`${missing} SELECT * FROM resolved`).iterate() as Iterable<Member>)
    if (row.kind === "Flavor" && !byId.has(row.id))
      byId.set(row.id, { id: row.id, name: row.name, manufacturer: row.manufacturer, kind: "Flavor" });
  const tags = new Set<string>();
  for (const row of db
    .prepare("SELECT tags_csv FROM recipes WHERE is_premix=0 AND tags_csv IS NOT NULL")
    .iterate() as Iterable<{ tags_csv: string }>)
    for (const tag of split(row.tags_csv)) tags.add(tag);
  return {
    enabled: true,
    rows: [...byId.values()].sort((a, b) => compare(a.name, b.name) || compare(a.id, b.id)),
    tags: [...tags].sort(compare).slice(0, 5000),
    tagsLimited: tags.size > 5000
  };
}

// The generator is drained cooperatively by the application. No temporary DB
// tables or writes, and no pair statistics outside the requested neighborhood.
export type AromaMapDetailsIndex = { recipes: Map<string, Recipe>; members: Map<string, Set<string>> };
type PreparedAromaAnalysis = {
  selection: AromaMapSelection;
  recipes: Map<string, Recipe>;
  filtered: Map<string, Member[]>;
  labels: Map<string, Member>;
  categories: Map<string, string[]>;
  counts: Map<string, number>;
  degrees: Map<string, number>;
  primary: Set<string>;
  ordered: string[];
  qualifyingEdges: number;
  referenceMax: number;
};
function* prepareAromaAnalysis(
  db: Database.Database,
  input: AromaMapSelection
): Generator<void, PreparedAromaAnalysis> {
  const selection = aromaMapSelectionSchema.parse(input);
  const excluded = new Set(selection.excludedIds);
  const centers = new Set(aromaMapFocusIds(selection));
  const { query, params, source } = analysisSource(db, selection);
  const recipes = new Map<string, Recipe>();
  let ticks = 0;
  for (const row of db
    .prepare(
      `SELECT id,name,rating,tags_csv,categories_csv FROM recipes WHERE is_premix=0 ${query ? `AND id IN (${query})` : ""}`
    )
    .iterate(...params) as Iterable<Recipe>) {
    recipes.set(row.id, row);
    if (++ticks % 256 === 0) yield;
  }
  const members = new Map<string, Map<string, Member>>();
  const add = (row: Member) => {
    if (excluded.has(row.id)) return;
    const group = members.get(row.recipeId) ?? new Map<string, Member>();
    const previous = group.get(row.id);
    group.set(row.id, previous && previous.kind !== row.kind ? { ...row, kind: null } : (previous ?? row));
    members.set(row.recipeId, group);
  };
  for (const row of db.prepare(`${source} SELECT * FROM resolved`).iterate(...params) as Iterable<Member>) {
    add(row);
    if (++ticks % 256 === 0) yield;
  }
  const baseKinds = AROMA_MAP_BASE_FILTERS.filter(({ key }) => selection[key]).map(({ kind }) => kind);
  if (baseKinds.length) {
    for (const rows of readRecipeBaseMembers(db, [...recipes.keys()])) {
      for (const row of rows) {
        const recipe = recipes.get(row.recipeId);
        if (recipe) add({ ...row, recipeName: recipe.name, recipeRating: recipe.rating });
      }
      yield;
    }
  }
  const allowed = new Set<string>(["Flavor", ...baseKinds]);
  const categories = new Map<string, string[]>();
  for (const row of db
    .prepare(
      "SELECT id,category,categories_csv FROM ingredients WHERE category IS NOT NULL OR categories_csv IS NOT NULL"
    )
    .iterate() as Iterable<{ id: string; category: string | null; categories_csv: string | null }>) {
    categories.set(row.id, split(row.categories_csv ?? row.category));
    if (++ticks % 256 === 0) yield;
  }
  const labels = new Map<string, Member>();
  const unfiltered = new Map<string, number>();
  const counts = new Map<string, number>();
  const filtered = new Map<string, Member[]>();
  for (const [recipeId, group] of members) {
    const rows = [...group.values()].filter((row) => row.kind && allowed.has(row.kind));
    for (const row of rows) {
      unfiltered.set(row.id, (unfiltered.get(row.id) ?? 0) + 1);
      const previous = labels.get(row.id);
      if (!previous || compare(row.recipeId, previous.recipeId) < 0) labels.set(row.id, row);
    }
    const recipe = recipes.get(recipeId);
    if (
      recipe &&
      recipeMatches(recipe, selection) &&
      [...centers].every((id) =>
        rows.some((row) => row.id === id && (!selection.combinationIds.length || row.kind === "Flavor"))
      )
    ) {
      filtered.set(recipeId, rows);
      for (const row of rows) counts.set(row.id, (counts.get(row.id) ?? 0) + 1);
    }
    if (++ticks % 128 === 0) yield;
  }
  const primary = new Set(
    [...counts.keys()].filter(
      (id) =>
        centers.has(id) ||
        !selection.categories.length ||
        (categories.get(id) ?? []).some((c) => selection.categories.includes(c))
    )
  );
  const visible = new Set(primary);
  if (selection.partners || baseKinds.length)
    for (const rows of filtered.values()) {
      if (rows.some((row) => primary.has(row.id)))
        for (const row of rows) if (selection.partners || row.kind !== "Flavor") visible.add(row.id);
      if (++ticks % 128 === 0) yield;
    }
  // Count qualifying partners for the shared graph and table analysis.
  // A focused source contains only recipes shared with its center already.
  const degrees = new Map<string, number>();
  let qualifyingEdges = 0;
  if (centers.size) {
    const activeCenters = [...centers].filter((id) => visible.has(id));
    let partners = 0;
    for (const id of visible) {
      if (centers.has(id)) continue;
      if ((counts.get(id) ?? 0) >= selection.minSharedRecipes) {
        degrees.set(id, activeCenters.length);
        partners++;
      } else visible.delete(id);
      if (++ticks % 128 === 0) yield;
    }
    qualifyingEdges =
      partners * activeCenters.length + (activeCenters.length * (activeCenters.length - 1)) / 2;
    for (const id of activeCenters) degrees.set(id, partners + activeCenters.length - 1);
  } else {
    // Invert membership once, retaining only one partner-count map at a time.
    const groups = new Map<string, string[][]>();
    for (const rows of filtered.values()) {
      const ids = rows.map((row) => row.id).filter((id) => visible.has(id));
      for (const id of ids) {
        const list = groups.get(id) ?? [];
        list.push(ids);
        groups.set(id, list);
      }
      if (++ticks % 128 === 0) yield;
    }
    for (const [id, recipes] of groups) {
      const neighbors = new Map<string, number>();
      for (const ids of recipes)
        for (const other of ids) {
          if (other !== id && (primary.has(id) || primary.has(other)))
            neighbors.set(other, (neighbors.get(other) ?? 0) + 1);
          if (++ticks % 2048 === 0) yield;
        }
      let degree = 0;
      for (const recipes of neighbors.values()) {
        if (recipes >= selection.minSharedRecipes) degree++;
        if (++ticks % 2048 === 0) yield;
      }
      degrees.set(id, degree);
      qualifyingEdges += degree;
    }
    qualifyingEdges /= 2;
    if (selection.minSharedRecipes > 0) for (const id of visible) if (!degrees.get(id)) visible.delete(id);
  }
  const ordered = [...visible].sort(
    (a, b) =>
      Number(centers.has(b)) - Number(centers.has(a)) ||
      (counts.get(b) ?? 0) - (counts.get(a) ?? 0) ||
      compare(a, b)
  );
  return {
    selection,
    recipes,
    filtered,
    labels,
    categories,
    counts,
    degrees,
    primary,
    ordered,
    qualifyingEdges,
    referenceMax: selection.combinationIds.length
      ? ordered.reduce((max, id) => (centers.has(id) ? max : Math.max(max, counts.get(id) ?? 0)), 0)
      : [...unfiltered.values()].reduce((max, value) => Math.max(max, value), 0)
  };
}
const analysisNode = (id: string, source: PreparedAromaAnalysis): AromaMapNode => {
  const label = source.labels.get(id)!;
  return {
    id,
    name: label.name,
    manufacturer: label.manufacturer,
    kind: label.kind as AromaMapNode["kind"],
    categories: source.categories.get(id) ?? [],
    recipes: source.counts.get(id) ?? 0,
    connections: source.degrees.get(id) ?? 0,
    context: !source.primary.has(id)
  };
};

export function* buildAromaMap(
  db: Database.Database,
  input: AromaMapSelection,
  indexReady?: (index: AromaMapDetailsIndex) => void
): Generator<void, AromaMapData> {
  const source = yield* prepareAromaAnalysis(db, input);
  const { selection, recipes, filtered, labels, primary, ordered, qualifyingEdges } = source;
  const visible = new Set(ordered);
  const centers = new Set(aromaMapFocusIds(selection));
  let ticks = 0,
    matchedRecipes = 0;
  const nodes = ordered.map((id) => analysisNode(id, source));
  const pairs = new Map<string, AromaMapData["edges"][number]>();
  const selectedRecipes: AromaMapData["recipes"] = [];
  const index: AromaMapDetailsIndex = { recipes: new Map(), members: new Map() };
  for (const [recipeId, rows] of filtered) {
    if (rows.some((row) => visible.has(row.id))) matchedRecipes++;
    const ids = rows
      .map((row) => row.id)
      .filter((id) => visible.has(id))
      .sort(compare);
    if (ids.length) index.recipes.set(recipeId, recipes.get(recipeId)!);
    for (const id of ids) {
      const group = index.members.get(id) ?? new Set<string>();
      group.add(recipeId);
      index.members.set(id, group);
    }
    const starts = centers.size ? [...centers] : ids;
    for (let a = 0; a < starts.length; a++)
      for (let b = centers.size ? 0 : a + 1; b < ids.length; b++) {
        const left = starts[a]!,
          right = ids[b]!;
        if (left === right || !visible.has(left)) continue;
        if (centers.size && centers.has(right) && compare(left, right) > 0) continue;
        const [source, target] = compare(left, right) < 0 ? [left, right] : [right, left];
        if (!primary.has(source) && !primary.has(target)) continue;
        const id = JSON.stringify([source, target]);
        const edge = pairs.get(id);
        if (edge) edge.recipes++;
        else pairs.set(id, { id, source, target, recipes: 1 });
        if (++ticks % 2048 === 0) yield;
      }
    if (selection.selectedIds.length && selection.selectedIds.every((id) => ids.includes(id))) {
      const recipe = recipes.get(recipeId)!;
      selectedRecipes.push({ id: recipeId, name: recipe.name, rating: recipe.rating });
    }
    if (++ticks % 64 === 0) yield;
  }
  const tags = new Set<string>();
  for (const recipe of recipes.values()) for (const tag of split(recipe.tags_csv)) tags.add(tag);
  const edges = [...pairs.values()]
    .filter(
      (edge) =>
        (centers.has(edge.source) && centers.has(edge.target)) || edge.recipes >= selection.minSharedRecipes
    )
    .sort((a, b) => b.recipes - a.recipes || compare(a.source, b.source) || compare(a.target, b.target));
  selectedRecipes.sort(
    (a, b) =>
      b.rating - a.rating || compare(a.name.toLowerCase(), b.name.toLowerCase()) || compare(a.id, b.id)
  );
  indexReady?.(index);
  return {
    status: "ready",
    selection,
    nodes,
    edges,
    tags: [...tags].sort(compare).slice(0, 5000),
    tagsLimited: tags.size > 5000,
    totalNodes: visible.size,
    totalEdges: qualifyingEdges,
    matchedRecipes,
    displayedRecipes: index.recipes.size,
    totalFlavors: ordered.filter((id) => labels.get(id)!.kind === "Flavor").length,
    displayedFlavors: nodes.filter((node) => node.kind === "Flavor").length,
    referenceMax: source.referenceMax,
    recipes: selectedRecipes.slice(0, 1000),
    totalRecipes: selectedRecipes.length
  };
}
export type AromaTableSummary = {
  nodes: AromaMapNode[];
  focus: AromaMapNode | null;
  focusNodes?: AromaMapNode[];
  totalRecipes: number;
  totalFlavors: number;
  totalEdges: number;
  referenceMax: number;
};

// A table needs complete aggregate rows and detail membership, never a global
// edge list or graph layout. Paging uses this summary without rebuilding pairs.
export function* buildAromaTable(
  db: Database.Database,
  input: AromaMapSelection,
  indexReady?: (index: AromaMapDetailsIndex) => void
): Generator<void, AromaTableSummary> {
  const source = yield* prepareAromaAnalysis(db, input);
  const { selection, ordered, filtered, recipes } = source;
  const centers = new Set(aromaMapFocusIds(selection));
  const visible = new Set(ordered);
  const index: AromaMapDetailsIndex = { recipes: new Map(), members: new Map() };
  let ticks = 0;
  for (const [recipeId, rows] of filtered) {
    let included = false;
    for (const row of rows) {
      if (!visible.has(row.id)) continue;
      included = true;
      const group = index.members.get(row.id) ?? new Set<string>();
      group.add(recipeId);
      index.members.set(row.id, group);
      if (++ticks % 2048 === 0) yield;
    }
    if (included) index.recipes.set(recipeId, recipes.get(recipeId)!);
    if (++ticks % 128 === 0) yield;
  }
  const nodes: AromaMapNode[] = [];
  const focusNodes: AromaMapNode[] = [];
  let focus: AromaMapNode | null = null,
    referenceMax = 0,
    totalFlavors = 0;
  for (const id of ordered) {
    const node = analysisNode(id, source);
    if (node.kind === "Flavor") totalFlavors++;
    if (centers.has(id)) {
      focusNodes.push(node);
      if (id === selection.focusId) focus = node;
    } else {
      nodes.push(node);
      referenceMax = Math.max(referenceMax, centers.size ? node.recipes : (node.connections ?? 0));
    }
    if (++ticks % 128 === 0) yield;
  }
  indexReady?.(index);
  return {
    nodes,
    focus,
    focusNodes,
    totalRecipes: index.recipes.size,
    totalFlavors,
    totalEdges: source.qualifyingEdges,
    referenceMax
  };
}

export function readAromaMap(db: Database.Database, selection: AromaMapSelection) {
  const task = buildAromaMap(db, selection);
  let next = task.next();
  while (!next.done) next = task.next();
  return next.value;
}

export function readAromaMapDetails(
  index: AromaMapDetailsIndex,
  selectedIds: string[],
  requestedPage = 1,
  requestedPageSize = 50
): AromaMapDetails {
  const pageSize = requestedPageSize === 25 || requestedPageSize === 100 ? requestedPageSize : 50;
  const requested = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const groups = selectedIds
    .map((id) => index.members.get(id) ?? new Set<string>())
    .sort((a, b) => a.size - b.size);
  const rows = [...(groups[0] ?? [])]
    .filter((id) => groups.every((group) => group.has(id)))
    .map((id) => index.recipes.get(id)!)
    .sort(
      (a, b) =>
        b.rating - a.rating || compare(a.name.toLowerCase(), b.name.toLowerCase()) || compare(a.id, b.id)
    );
  const page = Math.min(requested, Math.max(1, Math.ceil(rows.length / pageSize)));
  return {
    enabled: true,
    stale: false,
    recipes: rows
      .slice((page - 1) * pageSize, page * pageSize)
      .map(({ id, name, rating }) => ({ id, name, rating })),
    totalRecipes: rows.length,
    page,
    pageSize
  };
}

import type Database from "better-sqlite3-multiple-ciphers";
import {
  flavorAnalysisSelectionSchema,
  type FlavorAnalysis,
  type FlavorAnalysisSelection
} from "../shared/application/flavor-analysis-contract";

const limit = 5000;
import { recipeFlavorSource as source } from "./recipe-flavor-source";

export function readRecipeFlavorAnalysis(
  db: Database.Database,
  input?: FlavorAnalysisSelection
): FlavorAnalysis {
  const selection = flavorAnalysisSelectionSchema.parse(input ?? {});
  const pairs = selection.view === "pairs";
  const candidates = `${source}, candidates AS (
    SELECT a.*, ${pairs ? "b.id" : "NULL"} AS partnerId
    FROM flavors a ${pairs ? "JOIN flavors b ON a.recipeId = b.recipeId AND a.id < b.id" : ""}
    WHERE (@recipeFilter = '' OR (@recipeFilter = 'zero' AND a.recipeRating = 0)
      OR (@recipeFilter NOT IN ('', 'zero') AND a.recipeRating >= @recipeStars))
    AND (@ingredientId IS NULL OR a.id = @ingredientId ${pairs ? "OR b.id = @ingredientId" : ""})
  )`;
  const params = {
    recipeFilter: selection.recipeRating,
    recipeStars: Number(selection.recipeRating) || 0,
    ingredientId: selection.ingredientId
  };
  const labels = `${source}, labels AS (
    SELECT *, ROW_NUMBER() OVER (PARTITION BY id ORDER BY recipeId) AS choice FROM flavors
  )`;
  const flavors = db
    .prepare(
      `${labels}
    SELECT id, name, manufacturer FROM labels WHERE choice = 1
    ORDER BY name COLLATE NOCASE, manufacturer COLLATE NOCASE, id LIMIT ${limit + 1}`
    )
    .all() as FlavorAnalysis["flavors"];
  const ordering = {
    name: "name COLLATE NOCASE",
    recipes: "recipes",
    average: "average",
    unrated: "unrated"
  }[selection.sort];
  const aggregates = db
    .prepare(
      `${candidates}
    SELECT id, partnerId, MIN(name) AS name, COUNT(*) AS recipes,
      COUNT(CASE WHEN recipeRating > 0 THEN 1 END) AS rated,
      COUNT(CASE WHEN recipeRating = 0 THEN 1 END) AS unrated,
      AVG(NULLIF(recipeRating, 0)) AS average
    FROM candidates GROUP BY id, partnerId
    ORDER BY ${selection.sort === "average" ? "average IS NULL ASC," : ""}
      ${ordering} ${selection.direction === -1 ? "DESC" : "ASC"}, recipes DESC, id, partnerId LIMIT ${limit + 1}`
    )
    .all(params) as Array<{
    id: string;
    partnerId: string | null;
    recipes: number;
    rated: number;
    unrated: number;
    average: number | null;
  }>;
  // Retrieve only the identities needed by the bounded rankings, even when an
  // ingredient is beyond the first 5,000 entries of the chooser.
  const ids = [
    ...new Set(aggregates.flatMap((row) => (row.partnerId === null ? [row.id] : [row.id, row.partnerId])))
  ];
  const rankedFlavors = ids.length
    ? (db
        .prepare(
          `${labels}
    SELECT id, name, manufacturer FROM labels
    WHERE choice = 1 AND id IN (SELECT value FROM json_each(?))`
        )
        .all(JSON.stringify(ids)) as FlavorAnalysis["flavors"])
    : [];
  const lookup = new Map(rankedFlavors.map((flavor) => [flavor.id, flavor]));
  const selected = selection.selectedIds;
  const recipes = selected.length
    ? (db
        .prepare(
          `${candidates}
    SELECT recipeId AS id, recipeName AS name, recipeRating AS rating FROM candidates
    WHERE ${pairs ? "((id = @first AND partnerId = @second) OR (id = @second AND partnerId = @first))" : "id = @first AND partnerId IS NULL"}
    GROUP BY recipeId ORDER BY recipeRating DESC, recipeName COLLATE NOCASE, recipeId LIMIT ${limit + 1}`
        )
        .all({
          ...params,
          first: selected[0],
          ...(pairs ? { second: selected[1] } : {})
        }) as FlavorAnalysis["recipes"])
    : [];
  return {
    selection,
    flavors: flavors.slice(0, limit),
    rows: aggregates.slice(0, limit).map((row) => {
      const keys = row.partnerId === null ? [row.id] : [row.id, row.partnerId];
      return {
        id: JSON.stringify(keys),
        flavors: keys.map((id) => lookup.get(id)!),
        recipes: row.recipes,
        rated: row.rated,
        unrated: row.unrated,
        average: row.average
      };
    }),
    recipes: recipes.slice(0, limit),
    truncated: flavors.length > limit || aggregates.length > limit || recipes.length > limit
  };
}

// Current ingredient identity/type wins. Snapshots preserve typed recipe entries
// after ingredient deletion, without reclassifying an existing base as a flavor.
export const recipeIngredientSource = `WITH resolved AS (
  SELECT r.id AS recipeId, r.name AS recipeName, r.rating AS recipeRating,
    l.ingredient_id AS id,
    COALESCE(i.name, json_extract(CASE WHEN json_valid(l.ingredient_snapshot_json) THEN l.ingredient_snapshot_json ELSE '{}' END, '$.name'), json_extract(CASE WHEN json_valid(p.value) THEN p.value ELSE '{}' END, '$.name'), l.ingredient_id) AS name,
    COALESCE(i.manufacturer, json_extract(CASE WHEN json_valid(l.ingredient_snapshot_json) THEN l.ingredient_snapshot_json ELSE '{}' END, '$.manufacturer'), json_extract(CASE WHEN json_valid(p.value) THEN p.value ELSE '{}' END, '$.manufacturer'), '') AS manufacturer,
    CASE WHEN i.id IS NOT NULL THEN i.kind ELSE COALESCE(
      json_extract(CASE WHEN json_valid(l.ingredient_snapshot_json) THEN l.ingredient_snapshot_json ELSE '{}' END, '$.kind'),
      json_extract(CASE WHEN json_valid(p.value) THEN p.value ELSE '{}' END, '$.kind')) END AS kind
  FROM recipes r JOIN recipe_lines l ON l.recipe_id = r.id
  LEFT JOIN ingredients i ON i.id = l.ingredient_id
  LEFT JOIN json_each(CASE WHEN json_valid(r.payload_json) THEN
    CASE WHEN json_type(r.payload_json, '$.lines') = 'array' THEN json_extract(r.payload_json, '$.lines') ELSE '[]' END
    ELSE '[]' END) p ON i.id IS NULL AND json_valid(p.value) AND json_extract(CASE WHEN json_valid(p.value) THEN p.value ELSE '{}' END, '$.ingredientId') = l.ingredient_id
  WHERE r.is_premix = 0 AND l.percent > 0
)`;
export const recipeFlavorSource = `${recipeIngredientSource}, flavors AS (
  SELECT recipeId, recipeName, recipeRating, id, MIN(name) AS name, MIN(manufacturer) AS manufacturer
  FROM resolved GROUP BY recipeId, id
  HAVING MIN(kind) = 'Flavor' AND MAX(kind) = 'Flavor'
)`;

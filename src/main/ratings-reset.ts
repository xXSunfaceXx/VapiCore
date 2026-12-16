import type Database from "better-sqlite3-multiple-ciphers";

// Formula metadata can still hold an older rating after a bulk edit.
const payloadRating = `CASE WHEN json_valid(payload_json)
  THEN CASE WHEN json_type(payload_json, '$.recipe.rating') IN ('integer', 'real')
    THEN json_extract(payload_json, '$.recipe.rating') ELSE 0 END
  ELSE 0 END`;
const ratedRecipe = `(ABS(rating) > 0.0001 OR ABS(${payloadRating}) > 0.0001)`;

export function ratingsResetSnapshot(database: Database.Database) {
  return database
    .prepare(
      `
    SELECT 'ingredient' AS source, id, row_revision, rating, NULL AS payload_rating
    FROM ingredients WHERE ABS(rating) > 0.0001
    UNION ALL
    SELECT 'recipe' AS source, id, row_revision, rating, ${payloadRating} AS payload_rating
    FROM recipes WHERE ${ratedRecipe}
    ORDER BY source, id
  `
    )
    .all();
}

export function resetRatings(database: Database.Database): number {
  return database
    .transaction(() => {
      const ingredients = database
        .prepare("UPDATE ingredients SET rating = 0 WHERE ABS(rating) > 0.0001")
        .run().changes;
      const recipes = database
        .prepare(
          `
      UPDATE recipes SET rating = 0,
        payload_json = CASE WHEN json_valid(payload_json) THEN
          CASE WHEN json_type(payload_json, '$.recipe') = 'object'
            THEN json_set(payload_json, '$.recipe.rating', 0) ELSE payload_json END
          ELSE payload_json END
      WHERE ${ratedRecipe}
    `
        )
        .run().changes;
      return ingredients + recipes;
    })
    .immediate();
}

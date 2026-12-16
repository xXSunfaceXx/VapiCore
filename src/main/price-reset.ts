import type Database from "better-sqlite3-multiple-ciphers";

const pricedIngredient = "purchase_cost IS NOT NULL OR cost_per_ml IS NOT NULL";
const unitCost = "json_extract(profile_json, '$.unitCostMicros')";
const pricedProfile = `${unitCost} IS NOT NULL`;

export function pricesResetSnapshot(database: Database.Database) {
  return database
    .prepare(
      `SELECT 'ingredient' AS source, id, row_revision, json_array(purchase_cost, cost_per_ml) AS prices
       FROM ingredients WHERE ${pricedIngredient}
       UNION ALL
       SELECT 'premix' AS source, r.id, r.row_revision,
              json_group_array(json_array(scope_id, ${unitCost}, json_extract(profile_json, '$.currency'))
                               ORDER BY scope_id) AS prices
       FROM premix_inventory_profiles JOIN recipes r ON r.id = recipe_id
       WHERE ${pricedProfile} GROUP BY r.id
       ORDER BY source, id`
    )
    .all();
}

export function resetPrices(database: Database.Database): number {
  return database
    .transaction(() => {
      const ingredients = database
        .prepare(`UPDATE ingredients SET purchase_cost = NULL, cost_per_ml = NULL WHERE ${pricedIngredient}`)
        .run().changes;
      // Several packages can share a recipe. Invalidate pending stock edits and count the owner once.
      const premixes = database
        .prepare(
          `UPDATE recipes SET package_inventory_revision = package_inventory_revision + 1
         WHERE id IN (SELECT recipe_id FROM premix_inventory_profiles WHERE ${pricedProfile})`
        )
        .run().changes;
      database
        .prepare(
          `UPDATE premix_inventory_profiles
         SET profile_json = json_set(profile_json, '$.unitCostMicros', NULL, '$.currency', NULL)
         WHERE ${pricedProfile}`
        )
        .run();
      return ingredients + premixes;
    })
    .immediate();
}

import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { VapiDB } from "../db";
import type { IngredientKind } from "../../shared/types";
import {
  resetRequestSchema,
  resetTokenSchema,
  resetPreviewSchema,
  resetResultSchema,
  resetActions,
  type ResetAction,
  type ResetPreview,
  settingsFaultSchema
} from "../../shared/application/settings-contract";

export class SettingsError extends Error {
  constructor(readonly code: z.infer<typeof settingsFaultSchema>) {
    super(code);
  }
}
const kinds: Partial<Record<ResetAction, IngredientKind[]>> = {
  flavors: ["Flavor"],
  nicotine: ["Nicotine"],
  bases: ["PG", "VG", "Other"]
};
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const recipesFor = (database: VapiDB, action: ResetAction) =>
  database.listRecipes().filter((row) => Boolean(row.is_premix) === (action === "premixes"));
const snapshot = (database: VapiDB, action: ResetAction) => {
  if (action === "ratings" || action === "prices") {
    const rows = action === "ratings" ? database.ratingsResetSnapshot() : database.pricesResetSnapshot();
    return { count: rows.length, packages: 0, revision: digest(rows) };
  }
  if (action === "statistics") {
    const rows = database.statisticsResetSnapshot();
    return { count: rows.batches.length + rows.ledger.length, packages: 0, revision: digest(rows) };
  }
  const rows =
    action === "liquids"
      ? database.listLiquids()
      : action === "recipes" || action === "premixes"
        ? recipesFor(database, action)
        : database.listIngredients().filter((row) => kinds[action]?.includes(row.kind));
  const revisions = rows.map((row) => [
    row.id,
    row.row_revision,
    "package_inventory_revision" in row ? row.package_inventory_revision : 0
  ]);
  revisions.sort(([left], [right]) => String(left).localeCompare(String(right)));
  return {
    count: rows.length,
    packages: rows.reduce(
      (total, row) =>
        total +
        ("package_count" in row
          ? (row.package_count ?? 0)
          : "primary_package_count" in row
            ? (row.primary_package_count ?? 0) + (row.finished_package_count ?? 0)
            : 0),
      0
    ),
    revision: digest(revisions)
  };
};
const resetOrder: readonly ResetAction[] = [
  "prices",
  "ratings",
  "statistics",
  "liquids",
  "recipes",
  "premixes",
  "flavors",
  "nicotine",
  "bases"
];
const applyReset = (database: VapiDB, action: ResetAction) => {
  const ingredientKinds = kinds[action];
  if (ingredientKinds) return database.deleteIngredientsByKinds(ingredientKinds);
  if (action === "prices") return database.resetPrices();
  if (action === "ratings") return database.resetRatings();
  if (action === "statistics") return database.resetStatistics();
  if (action === "liquids")
    return database.deleteLiquids(
      database.listLiquids().map((row) => ({
        id: row.id,
        expectedRevision: row.row_revision
      }))
    );
  return database.deleteRecipes(recipesFor(database, action).map((row) => row.id));
};
export function createResetService(onApply: (action: ResetAction) => void) {
  const previews = new Map<
    string,
    { ownerId: number; preview: ResetPreview; revisions: Partial<Record<ResetAction, string>> }
  >();
  return {
    reset: () => previews.clear(),
    preview: (database: VapiDB, ownerId: number, input: unknown) => {
      z.number().int().positive().parse(ownerId);
      const { actions } = resetRequestSchema.parse(input);
      const selected = resetActions.filter((action) => actions.includes(action));
      const snapshots = selected.map((action) => ({ action, ...snapshot(database, action) }));
      const preview = resetPreviewSchema.parse({
        token: randomUUID(),
        areas: snapshots.map(({ action, count, packages }) => ({ action, count, packages }))
      });
      previews.set(preview.token, {
        ownerId,
        preview,
        revisions: Object.fromEntries(snapshots.map(({ action, revision }) => [action, revision]))
      });
      while (previews.size > 16) previews.delete(previews.keys().next().value!);
      return preview;
    },
    commit: (database: VapiDB, ownerId: number, input: unknown) => {
      z.number().int().positive().parse(ownerId);
      const { token } = resetTokenSchema.parse(input);
      const entry = previews.get(token);
      if (!entry || entry.ownerId !== ownerId) throw new SettingsError("RESET_EXPIRED");
      return database.runIdempotentMutation("flat-settings-reset", token, entry, () => {
        const areas = entry.preview.areas;
        // Validate the whole selection before any mutation. Areas may share ingredient rows.
        for (const { action } of areas)
          if (snapshot(database, action).revision !== entry.revisions[action])
            throw new SettingsError("RESET_CHANGED");
        for (const { action } of areas) onApply(action);
        // Clear shared prices, ratings and history first. Delete liquids before their source formulas.
        const ordered = [...areas].sort(
          (a, b) => resetOrder.indexOf(a.action) - resetOrder.indexOf(b.action)
        );
        for (const { action, count } of ordered) {
          const changed = applyReset(database, action);
          if (changed !== count) throw new SettingsError("RESET_CHANGED");
        }
        return resetResultSchema.parse({
          areas: areas.map(({ action, count }) => ({ action, changed: count }))
        });
      });
    }
  };
}

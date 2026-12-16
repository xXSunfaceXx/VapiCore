import { randomUUID } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import type { VapiDB } from "../db";
import type { ShoppingListRow } from "../../shared/types";
import { encodeUserError } from "../../shared/user-error";
import { resolveStorageAssignment } from "../../shared/storage-location";
import { parseShoppingIngredientSnapshot } from "../shopping-ingredient";
import {
  shoppingMissingCommandSchema,
  shoppingMissingRowsSchema,
  shoppingMissingResultSchema,
  type ShoppingMissingResult
} from "../../shared/application/shopping-missing-contract";

export class ShoppingMissingCancelled extends Error {
  constructor() {
    super("Shopping scan cancelled.");
  }
}

export async function prepareMissingShoppingFlavors(
  db: VapiDB,
  options: {
    active?: () => boolean;
    progress?: (value: { completed: number; total: number }) => void;
  } = {}
) {
  const revision = db.readRevision();
  const work = db.scanShoppingMissingSource();
  const verify = () => {
    if (options.active && !options.active()) throw new ShoppingMissingCancelled();
    if (revision !== db.readRevision()) throw new Error(encodeUserError({ code: "WRITE_CONFLICT" }));
  };
  try {
    while (true) {
      verify();
      const deadline = performance.now() + 8;
      do {
        const next = work.next();
        if (next.done) {
          verify();
          return next.value;
        }
        options.progress?.(next.value);
      } while (performance.now() < deadline);
      await setImmediate();
    }
  } finally {
    work.return(undefined as never);
  }
}

export async function scanMissingShoppingFlavors(
  db: VapiDB,
  options?: Parameters<typeof prepareMissingShoppingFlavors>[1]
) {
  return shoppingMissingRowsSchema.parse(
    [...(await prepareMissingShoppingFlavors(db, options)).values()].map((entry) => entry.row)
  );
}

export async function addMissingShoppingFlavors(
  db: VapiDB,
  input: unknown,
  active: () => boolean = () => true
) {
  const command = shoppingMissingCommandSchema.parse(input);
  const receipt = db.readIdempotentMutation<ShoppingMissingResult>(
    "flat-shopping-missing",
    command.operationId,
    command
  );
  if (receipt)
    return db.runIdempotentMutation("flat-shopping-missing", command.operationId, command, () => {
      throw new Error("Mutation receipt disappeared.");
    });
  const revision = db.readRevision();
  const candidates = await prepareMissingShoppingFlavors(db, { active });
  return db.runIdempotentMutation("flat-shopping-missing", command.operationId, command, () => {
    if (!active() || revision !== db.readRevision())
      throw new Error(encodeUserError({ code: "WRITE_CONFLICT" }));
    const additions = command.targets.map((target): ShoppingListRow => {
      const candidate = candidates.get(target.id);
      if (!candidate || candidate.row.revision !== target.revision)
        throw new Error(encodeUserError({ code: "WRITE_CONFLICT" }));
      const linked = candidate.linkedId ? db.getIngredient(candidate.linkedId) : null;
      if (candidate.linkedId && !linked) throw new Error(encodeUserError({ code: "WRITE_CONFLICT" }));
      const location = linked ? resolveStorageAssignment(linked) : null;
      const timestamp = new Date().toISOString();
      const row: ShoppingListRow = {
        id: "shopping:" + randomUUID(),
        row_revision: 0,
        name: candidate.row.name,
        manufacturer: candidate.row.manufacturer,
        linked_ingredient_id: linked?.id ?? null,
        atf_flavor_id: null,
        atf_slug: null,
        shop_url: linked?.shop_url ?? null,
        stock_ml: linked?.stock_ml ?? 0,
        storage_container_id: location?.storage_container_id ?? null,
        storage_position: location?.storage_position ?? null,
        ingredient_snapshot_json: "{}",
        created_at: timestamp,
        updated_at: timestamp
      };
      row.ingredient_snapshot_json = JSON.stringify({
        ...(linked ?? parseShoppingIngredientSnapshot(row)),
        name: row.name,
        manufacturer: row.manufacturer,
        is_active: 1,
        is_stashed: 1,
        storage_container_id: row.storage_container_id,
        storage_position: row.storage_position
      });
      return row;
    });
    db.upsertShoppingListItems(additions);
    return shoppingMissingResultSchema.parse({ added: additions.length });
  });
}

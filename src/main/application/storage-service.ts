import { createHash } from "node:crypto";
import type { VapiDB } from "../db";
import { encodeUserError } from "../../shared/user-error";
import {
  storageCommandSchema,
  storageContextSchema,
  storageCommitSchema,
  storageCommittedSchema,
  type StorageCommand
} from "../../shared/application/storage-contract";
export const storageConflict = () => new Error(encodeUserError({ code: "WRITE_CONFLICT" }));
export function getStorageContext(db: VapiDB) {
  const containers = db.listStorageContainers("insertion");
  const revision = createHash("sha256").update(JSON.stringify(containers)).digest("hex");
  return storageContextSchema.parse({ revision, containers });
}
export function changeStorage(db: VapiDB, input: unknown) {
  const command = storageCommandSchema.parse(input);
  return db.runIdempotentMutation("flat-storage", command.operationId, command, () =>
    applyStorage(db, command)
  );
}

function applyStorage(db: VapiDB, command: StorageCommand) {
  const current = getStorageContext(db);
  if (current.revision !== command.revision) throw storageConflict();
  if (command.change.action === "delete") {
    const id = command.change.id;
    if (!current.containers.some((row) => row.id === id)) throw storageConflict();
    if (db.deleteStorageContainer(command.change.id) !== 1) throw storageConflict();
  } else {
    const row = command.change.container;
    if (current.containers.some((other) => other.id !== row.id && other.code === row.code))
      throw new Error("STORAGE_CODE_EXISTS");
    db.upsertStorageContainer(row);
  }
  return getStorageContext(db);
}

export function commitStorageChange(db: VapiDB, input: unknown) {
  const command = storageCommitSchema.parse(input);
  // Same namespace prevents a lost v1 answer from being rebooked using the same ID as v2.
  return db.runIdempotentMutation("flat-storage", command.operationId, command, () => {
    const result = applyStorage(db, command);
    const change = command.change;
    return storageCommittedSchema.parse({
      version: 2,
      operationId: command.operationId,
      revision: result.revision,
      change:
        change.action === "delete"
          ? change
          : {
              action: "save",
              container: result.containers.find((row) => row.id === change.container.id)
            }
    });
  });
}

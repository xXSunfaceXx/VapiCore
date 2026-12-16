import type {
  StorageCommit,
  StorageCommitted,
  StorageContext
} from "../../../shared/application/storage-contract";
import { ApplicationError } from "../operation";

/** Confirm just the submitted edit. Current lists are read separately after the write. */
export function applyStorageReceipt(
  context: StorageContext,
  command: StorageCommit,
  receipt: StorageCommitted
): StorageContext {
  if (
    receipt.version !== 2 ||
    receipt.operationId !== command.operationId ||
    receipt.change.action !== command.change.action
  )
    throw new ApplicationError("IPC_PROTOCOL_ERROR");
  if (receipt.change.action === "delete" && command.change.action === "delete") {
    if (receipt.change.id !== command.change.id) throw new ApplicationError("IPC_PROTOCOL_ERROR");
    const id = receipt.change.id;
    return { revision: receipt.revision, containers: context.containers.filter((row) => row.id !== id) };
  }
  if (receipt.change.action !== "save" || command.change.action !== "save")
    throw new ApplicationError("IPC_PROTOCOL_ERROR");
  const submitted = command.change.container;
  const saved = receipt.change.container;
  for (const key of ["id", "name", "code", "color", "text_color"] as const)
    if ((saved[key] ?? null) !== (submitted[key] ?? null)) throw new ApplicationError("IPC_PROTOCOL_ERROR");
  const containers = context.containers.filter((row) => row.id !== saved.id);
  containers.push(saved);
  return { revision: receipt.revision, containers };
}

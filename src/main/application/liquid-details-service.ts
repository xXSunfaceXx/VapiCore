import type { VapiDB } from "../db";
import { encodeUserError } from "../../shared/user-error";
import { liquidDetailsCommandSchema } from "../../shared/application/liquid-details-contract";
import { liquidSnapshotSchema } from "../../shared/liquid-inventory";

export function saveLiquidDetails(db: VapiDB, input: unknown) {
  const command = liquidDetailsCommandSchema.parse(input);
  return db.runIdempotentMutation("flat-liquid-details", command.operationId, command, () => {
    const current = db.getLiquidSnapshot(command.id);
    if (
      !current ||
      current.liquid.row_revision !== command.expectedRevision ||
      current.package_management_enabled !== command.expectedPackageManagement
    )
      throw new Error(encodeUserError({ code: "WRITE_CONFLICT" }));
    const container = command.patch.storage_container_id;
    if (
      command.patch.storage_position &&
      !(container === undefined ? current.liquid.storage_container_id : container)
    )
      throw new Error(encodeUserError({ code: "WRITE_CONFLICT" }));
    if (container && !db.listStorageContainers().some((row) => row.id === container))
      throw new Error(encodeUserError({ code: "WRITE_CONFLICT" }));
    db.editLiquid({ id: command.id, expectedRevision: command.expectedRevision, patch: command.patch });
    return liquidSnapshotSchema.parse(db.getLiquidSnapshot(command.id));
  });
}

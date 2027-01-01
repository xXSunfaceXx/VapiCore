import { createHash } from "node:crypto";
import {
  labelTemplatesSchema,
  changeLabelTemplateSchema,
  templateKey
} from "../../shared/application/label-templates";
import type { VapiDB } from "../db";
import { parseInput } from "./profile-command-context";
import { storageConflict } from "./storage-service";

const key = "label_templates_v1";
export function getLabelTemplates(db: VapiDB) {
  const raw = db.getAppState(key) ?? "[]";
  return labelTemplatesSchema.parse({
    templates: JSON.parse(raw),
    revision: createHash("sha256").update(raw).digest("hex")
  });
}
export function changeLabelTemplate(db: VapiDB, input: unknown) {
  const command = parseInput(changeLabelTemplateSchema, input);
  // Only a receipt is needed for replay. Deleted text and QR data must not accumulate in receipts.
  db.runIdempotentMutation("label-templates", command.operationId, command, () => {
    const { revision, templates } = getLabelTemplates(db);
    if (command.revision !== revision) throw storageConflict();
    const change = command.change;
    const name = templateKey(change.kind === "delete" ? change.title : change.template.title);
    const index = templates.findIndex((t) => templateKey(t.title) === name);
    if (change.kind === "delete") {
      if (index < 0) throw storageConflict();
      templates.splice(index, 1);
    } else {
      if (index >= 0 !== change.overwrite) throw storageConflict();
      templates[index < 0 ? templates.length : index] = change.template;
    }
    const next = parseInput(labelTemplatesSchema, { revision, templates });
    db.setAppState(key, JSON.stringify(next.templates));
    return true;
  });
  return getLabelTemplates(db);
}

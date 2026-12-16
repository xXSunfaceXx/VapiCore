import {
  productionPackageSchema,
  type ProductionPackage,
  type OutputPackageContext
} from "../../../shared/application/output-package-contract";
export type OutputDraft = {
  id: string;
  label: string;
  capacity: string;
  autoCapacity: boolean;
  containerId: string;
  position: string;
};
export const inputNumber = (text: string) => {
  const value = text.trim();
  return /^\d+(?:[.,]\d*)?$/.test(value) ? Number(value.replace(",", ".")) : NaN;
};
export const newOutputDraft = (amount: number, id: string, label = ""): OutputDraft => ({
  id,
  label: label.slice(0, 24),
  capacity: String(Math.ceil(amount)),
  autoCapacity: true,
  containerId: "",
  position: ""
});
export const outputTarget = (
  output: OutputDraft,
  context: OutputPackageContext,
  amount: number
): ProductionPackage | null => {
  if (!context.enabled) return null;
  const parsed = productionPackageSchema.safeParse({
    mode: "new",
    inventory_kind: context.inventoryKind,
    package_id: output.id,
    amount_ml: amount,
    expected_remaining_ml: null,
    capacity_ml: inputNumber(output.capacity),
    label: output.label,
    storage_container_id: output.containerId || null,
    storage_position: output.containerId ? output.position.trim() || null : null
  });
  return parsed.success ? parsed.data : null;
};

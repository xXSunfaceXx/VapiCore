export function parseDecimalInput(raw: string): number | null {
  const token = raw.trim();
  if (!token) return null;
  if (!/^-?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(token)) return Number.NaN;
  const value = Number(token.replace(",", "."));
  return Number.isFinite(value) ? value : Number.NaN;
}

const limit = (raw: string | null) => (raw === null || raw === "" ? undefined : Number(raw));
const precision = (value: string) => {
  const [base, exponent = "0"] = value.toLowerCase().replace(",", ".").split("e");
  return Math.max(0, (base!.split(".")[1]?.length ?? 0) - Number(exponent));
};

export function stepNumericInput(
  event: WheelEvent & { currentTarget: HTMLInputElement },
  uneditedValue?: string
) {
  const field = event.currentTarget;
  if (
    document.activeElement !== field ||
    field.matches(":disabled") ||
    field.readOnly ||
    event.defaultPrevented ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey ||
    !Number.isFinite(event.deltaY) ||
    event.deltaY === 0 ||
    Math.abs(event.deltaX) > Math.abs(event.deltaY)
  )
    return;
  // Native number controls must not apply a second or implicit step after this handler.
  if (field.type === "number") event.preventDefault();
  const raw = field.value || uneditedValue || "";
  const value = parseDecimalInput(raw);
  if (value === null || !Number.isFinite(value)) return;
  const min = limit(field.getAttribute("min")),
    max = limit(field.getAttribute("max"));
  if ((min !== undefined && value < min) || (max !== undefined && value > max)) return;
  const stepText = field.dataset.wheelStep ?? (field.step !== "any" && field.step ? field.step : "1");
  const step = Number(stepText);
  if (!Number.isFinite(step) || step <= 0) return;
  const digits = Math.min(12, Math.max(precision(raw), precision(stepText)));
  const stepped = Number((value + (event.deltaY < 0 ? step : -step)).toFixed(digits));
  const next = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, stepped));
  event.preventDefault();
  if (!Number.isFinite(next) || next === value) return;
  field.value = field.type !== "number" && raw.includes(",") ? String(next).replace(".", ",") : String(next);
  field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertReplacementText" }));
}

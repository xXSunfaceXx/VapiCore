import { describe, expect, it } from "vitest";
import { fromMoneyMicros, multiplyMoneyMicros, toMoneyMicros } from "./fixed-point";

describe("fixed-point money", () => {
  it("stores sub-cent unit prices without floating-point drift", () => {
    const unitCostMicros = toMoneyMicros(0.123456);

    expect(unitCostMicros).toBe(123_456);
    expect(multiplyMoneyMicros(unitCostMicros, 12.5)).toBe(1_543_200);
    expect(fromMoneyMicros(1_543_200)).toBe(1.5432);
  });

  it("rejects invalid and unsafe monetary values", () => {
    expect(toMoneyMicros(null)).toBeNull();
    expect(toMoneyMicros("")).toBeNull();
    expect(toMoneyMicros(-1)).toBeNull();
    expect(toMoneyMicros(Number.POSITIVE_INFINITY)).toBeNull();
    expect(multiplyMoneyMicros(null, 2)).toBeNull();
    expect(multiplyMoneyMicros(100_000, null)).toBeNull();
    expect(multiplyMoneyMicros(Number.MAX_SAFE_INTEGER, 2)).toBeNull();
    expect(fromMoneyMicros(null)).toBeNull();
  });
});

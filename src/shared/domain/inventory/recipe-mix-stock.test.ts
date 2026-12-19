import { describe, expect, it } from "vitest";
import {
  createRecipeMixStockShortageError,
  findRecipeMixStockShortages,
  parseRecipeMixStockShortages
} from "./recipe-mix-stock";

describe("recipe mix stock validation", () => {
  it("compares the total at booking precision, even for one millionth of a ml", () => {
    const requirement = {
      key: "line",
      ingredientId: "shared",
      ingredientName: "Shared flavor",
      manufacturer: "Test",
      requiredMl: 0.00025,
      availableMl: 0.0005
    };
    expect(findRecipeMixStockShortages([requirement, requirement])).toEqual([]);
    expect(findRecipeMixStockShortages([requirement, { ...requirement, availableMl: 0.000499 }])).toEqual([
      expect.objectContaining({ reason: "insufficient-stock", shortfallMl: 0.000001 })
    ]);
  });

  it("aggregates duplicate ingredient requirements before comparing stock", () => {
    const shortages = findRecipeMixStockShortages([
      {
        key: "line-1",
        ingredientId: "shared",
        ingredientName: "Shared base",
        manufacturer: "Test",
        requiredMl: 6,
        availableMl: 10
      },
      {
        key: "pg-base",
        ingredientId: "shared",
        ingredientName: "Shared base",
        manufacturer: "Test",
        requiredMl: 5,
        availableMl: 10
      }
    ]);

    expect(shortages).toEqual([
      {
        ingredientId: "shared",
        ingredientName: "Shared base",
        manufacturer: "Test",
        requiredMl: 11,
        availableMl: 10,
        shortfallMl: 1,
        reason: "insufficient-stock"
      }
    ]);
  });

  it("distinguishes missing selections and missing stock values", () => {
    expect(
      findRecipeMixStockShortages([
        {
          key: "vg-base",
          ingredientId: null,
          ingredientName: "VG base",
          manufacturer: "",
          requiredMl: 40,
          availableMl: null
        },
        {
          key: "line-1",
          ingredientId: "flavor",
          ingredientName: "Flavor",
          manufacturer: "Test",
          requiredMl: 5,
          availableMl: null
        }
      ])
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          requirementKey: "vg-base",
          ingredientId: null,
          reason: "missing-selection",
          shortfallMl: 40
        }),
        expect.objectContaining({ ingredientId: "flavor", reason: "missing-stock", shortfallMl: 5 })
      ])
    );
  });

  it("round-trips structured shortages through an IPC-safe error message", () => {
    const shortages = findRecipeMixStockShortages([
      {
        key: "line-1",
        ingredientId: "flavor",
        ingredientName: "Crème Brûlée",
        manufacturer: "Test & Co.",
        requiredMl: 5,
        availableMl: 2
      }
    ]);

    const error = createRecipeMixStockShortageError(shortages);
    expect(parseRecipeMixStockShortages(new Error(`IPC failed: ${error.message}`))).toEqual(shortages);
  });
});

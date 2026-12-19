import { describe, expect, it } from "vitest";
import type { IngredientMergeLookupRow } from "./db";
import { buildExternalImportRows } from "./import-merge";
import type { ImportFlavorCandidate } from "./stash-import";

const candidate = (overrides: Partial<ImportFlavorCandidate> = {}): ImportFlavorCandidate => ({
  source: "ELR",
  sourceId: "42",
  name: "Vanilla Custard",
  manufacturer: "CAP",
  url: null,
  density_g_ml: null,
  purchase_cost: null,
  purchase_volume_ml: null,
  cost_per_ml: null,
  stock_ml: null,
  notes: null,
  is_stashed: 1,
  ...overrides
});

describe("external ingredient import matching", () => {
  it("keeps canonical name and manufacturer matching as the fixed import rule", () => {
    const existingRows: IngredientMergeLookupRow[] = [
      {
        id: "atf:123",
        name: "Vanilla Custard",
        manufacturer: "CAP",
        url: "https://alltheflavors.com/flavors/cap-vanilla-custard"
      }
    ];

    const result = buildExternalImportRows(existingRows, [
      candidate({ manufacturer: "Capella", name: " Vanilla Custard " })
    ]);

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.id).toBe("atf:123");
    expect(result.matchedAtf).toBe(1);
    expect(result.unresolved).toBe(0);
  });

  it("deduplicates equal manufacturer and name pairs inside one import batch", () => {
    const result = buildExternalImportRows(
      [],
      [candidate({ sourceId: "first" }), candidate({ sourceId: "second", notes: "Imported note" })]
    );

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.id).toMatch(/^import:/);
    expect(result.rows[0]?.notes).toBe("Imported note");
    expect(result.deduplicated).toBe(1);
  });

  it.each(["Vanilla", "Vanilla Custard (DX)", "Vanilla Custard V2", "Vanilla Custard (Concentrate)"])(
    "does not silently substitute %s",
    (name) => {
      const result = buildExternalImportRows(
        [{ id: "atf:123", name: "Vanilla Custard", manufacturer: "CAP", url: null }],
        [candidate({ name })]
      );
      expect(result.rows[0]?.id).not.toBe("atf:123");
      expect(result.rows[0]?.name).toBe(name);
      expect(result.matchedAtf).toBe(0);
    }
  );

  it("does not merge reused source IDs, Unicode names or different manufacturers", () => {
    const result = buildExternalImportRows(
      [],
      [candidate({ name: "茶" }), candidate({ name: "奶" }), candidate({ name: "奶", manufacturer: "TPA" })]
    );
    expect(new Set(result.rows.map((row) => row.id)).size).toBe(3);
    expect(result.rows.map((row) => row.name)).toEqual(["茶", "奶", "奶"]);
  });

  it("matches the local catalog without overwriting a conflicting occupied ID", () => {
    const catalog = {
      flavor_id: 7,
      name: "Vanilla Custard",
      slug: "cap-vanilla-custard",
      vendor_name: "Capella",
      vendor_abbr: "CAP",
      recipes: 0,
      average_percent: 0,
      rec_min_percent: 0,
      rec_max_percent: 0,
      usage_json: null,
      updated_at: "2026-10-14T00:00:00Z"
    };
    const matched = buildExternalImportRows([], [candidate()], [catalog]);
    expect(matched.rows[0]).toMatchObject({ id: "atf:7", url: "https://alltheflavors.com/flavor/cap-vanilla-custard" });
    expect(matched.matchedAtf).toBe(1);
    const conflict = buildExternalImportRows(
      [{ id: "atf:7", name: "Different", manufacturer: "CAP", url: null }],
      [candidate()],
      [catalog]
    );
    expect(conflict.rows[0]?.id).toMatch(/^import:/);
    expect(conflict.rows[0]?.name).toBe("Vanilla Custard");
  });
});

import { describe, expect, it } from "vitest";
import { parseAtfRecipeResponse, parseRecipeImportText } from "./recipe-import-parsers";
import type { RecipeExportPayload, RecipeFileImportResult } from "../shared/contracts/recipe-exchange";

const single = (result: RecipeFileImportResult): RecipeExportPayload => {
  if (Array.isArray(result) || result.formatVersion !== 1) throw new Error("Expected one exchange recipe");
  return result;
};

describe("recipe parsers without filesystem or transport dependencies", () => {
  it("reads a literal ATF file with millipercent and conditioning time without merging vendor identities", () => {
    const recipe = single(
      parseRecipeImportText(
        `{
      "id": 901, "name": "Independent ATF file", "conditioningTime": "7 Days",
      "description": "Keep recipe notes", "recipeFlavors": [
        {"id": 11, "name": "Vanilla", "vendor": "Capella", "millipercent": 1250},
        {"id": 12, "name": "Vanilla", "vendor": "Other QA", "millipercent": 2750}
      ]
    }`,
        ".JSON"
      )
    );
    expect(recipe.recipe).toMatchObject({ id: "atf-recipe:901", steepDays: 7, notes: "Keep recipe notes" });
    expect(recipe.target).toEqual({});
    expect(recipe.lines.map((line) => [line.ingredientId, line.manufacturer, line.percent])).toEqual([
      ["atf:11", "CAP", 1.25],
      ["atf:12", "Other QA", 2.75]
    ]);
  });

  it("preserves VCC's separate header and row delimiters in a literal file", () => {
    const recipe = single(
      parseRecipeImportText(
        '"Recipe ID","Recipe Name",Flavours,Notes,"Steep Time",Description\n' +
          '19;"Literal VCC";"9569, Bourbon, Vape Train Australia, 2\n9742, Vanilla Ice Cream, Vape Train Australia, 0.75";"Own note";9;"Description"',
        ".csv"
      )
    );
    expect(recipe.recipe).toMatchObject({
      id: "vcc-recipe:19",
      name: "Literal VCC",
      steepDays: 9,
      notes: "Description\n\nOwn note"
    });
    expect(recipe.lines.map((line) => [line.ingredientId, line.manufacturer, line.percent])).toEqual([
      ["ext:vcc:9569", "VT", 2],
      ["ext:vcc:9742", "VT", 0.75]
    ]);
  });

  it("uses the same flavor mapping in ATF JSON and multiline CSV without commas between objects", () => {
    const flavors = [
      { id: 11, name: "Vanilla", vendor: "Capella", millipercent: 1250 },
      { id: 12, name: "Vanilla", vendor: "Other QA", millipercent: 2750 },
      { id: 13, name: "Zero", vendor: "CAP", millipercent: 0 },
      { id: 14, name: "", vendor: "CAP", millipercent: 500 }
    ];
    const cell = flavors.map((row) => JSON.stringify(row).replaceAll('"', '""')).join("\n");
    const csv = single(parseRecipeImportText('id,name,recipeFlavors\n901,Example,"[' + cell + ']"', ".csv"));
    const json = single(
      parseRecipeImportText(JSON.stringify({ id: 901, name: "Example", recipeFlavors: flavors }), ".json")
    );
    expect(csv.lines).toEqual(json.lines);
    expect(csv.lines.map((line) => [line.ingredientId, line.manufacturer, line.percent])).toEqual([
      ["atf:11", "CAP", 1.25],
      ["atf:12", "Other QA", 2.75]
    ]);
  });

  it("keeps ATF API percentages separate from the file millipercent format and falls back only when absent", () => {
    const recipe = parseAtfRecipeResponse(
      {
        data: {
          recipe: {
            id: 902,
            name: "API reference",
            steepDays: 5,
            RecipeFlavor: [
              {
                percent: "1,5",
                millipercent: 150,
                Flavor: { id: 11, name: "Vanilla", Vendor: { abbreviation: "CAP" } }
              },
              { millipercent: 2250, Flavor: { id: 12, name: "Cream", Vendor: { name: "Capella" } } }
            ]
          }
        }
      },
      "fallback-slug"
    );
    expect(recipe.recipe).toMatchObject({ id: "atf-recipe:902", steepDays: 5 });
    expect(recipe.lines.map((line) => line.percent)).toEqual([1.5, 2.25]);
  });

  it("retains recipe versus stash rejection before parsing ingredient values as a formula", () => {
    expect(() => parseRecipeImportText("id,name,vendor,stockLevel\n1,Vanilla,CAP,10", ".csv")).toThrow(
      "VAPICORE_IMPORT_KIND_MISMATCH"
    );
    expect(() =>
      parseRecipeImportText('[{"id":1,"name":"Vanilla","vendor":"CAP","stockLevel":10}]', ".json")
    ).toThrow("VAPICORE_IMPORT_KIND_MISMATCH");
  });
});

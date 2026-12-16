import type { IngredientStore } from "./ingredients/store";
import type { CalculatorStore } from "./calculator/store";
import type { ShoppingStore } from "./shopping/store";
import type { CatalogStore } from "./catalog/store";
import type { ListActionResult } from "../../shared/application/list-actions-contract";
import { ApplicationError } from "./operation";

type RefreshEffect =
  | "mix"
  | "storage-context"
  | "storage-assignments"
  | "categories"
  | "shopping"
  | "shopping-details"
  | "exchange";

export function createWorkspaceDataRefresh(ports: {
  ingredients: Pick<IngredientStore, "busy" | "load" | "error" | "refreshContext" | "context">;
  calculator: Pick<CalculatorStore, "busy" | "refreshLists" | "draft" | "update">;
  shopping: Pick<ShoppingStore, "load" | "error" | "loaded">;
  catalog: Pick<CatalogStore, "reload" | "readError">;
  refreshAnalyses: () => void;
  catalogOpen: () => boolean;
}) {
  const { ingredients, calculator, shopping, catalog } = ports;
  const refreshShopping = async () => {
    await shopping.load();
    if (shopping.error()) throw new ApplicationError(shopping.error()!);
  };
  const refreshMix = async () => {
    ports.refreshAnalyses();
    if (ingredients.busy() || calculator.busy()) throw new ApplicationError("DB_BUSY");
    await Promise.all([calculator.refreshLists(), ingredients.load()]);
    if (ingredients.error()) throw new ApplicationError(ingredients.error()!);
    if (shopping.loaded()) await refreshShopping();
  };
  const refreshAfter = async (effect: RefreshEffect) => {
    switch (effect) {
      case "shopping":
        return refreshShopping();
      case "storage-context":
        if (ingredients.busy()) throw new ApplicationError("DB_BUSY");
        return ingredients.refreshContext();
      case "mix":
      case "storage-assignments":
        return refreshMix();
      case "categories": {
        await refreshMix();
        const allowed = new Set(ingredients.context()?.categories.entries.map((row) => row.id) ?? []);
        const draft = calculator.draft();
        const categories = draft.categories.filter((id) => allowed.has(id));
        if (categories.length !== draft.categories.length) calculator.update({ ...draft, categories });
        return;
      }
      case "shopping-details":
        await ingredients.load();
        if (ingredients.error()) throw new ApplicationError(ingredients.error()!);
        await refreshShopping();
        await catalog.reload();
        return;
      case "exchange":
        await refreshMix();
        if (!shopping.loaded()) await refreshShopping();
        await catalog.reload();
    }
  };
  const afterListAction = async (result: ListActionResult) => {
    if (result.action === "shopping" || result.action === "recipe-shopping") {
      if (shopping.loaded()) await refreshShopping();
    } else await refreshMix();
    if (ports.catalogOpen()) {
      await catalog.reload();
      if (catalog.readError()) throw new ApplicationError(catalog.readError()!);
    }
  };
  return { refreshAfter, afterListAction };
}

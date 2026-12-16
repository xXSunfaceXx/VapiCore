import type { VapiDB } from "../db";
import { savedLinkSchema } from "../../shared/application/exchange-contract";
import { ExchangeError } from "./exchange-error";
import { NetworkError, readNetworkPermission } from "./network-service";
import { storageConflict } from "./storage-service";

export async function openSavedLink(
  database: VapiDB,
  input: unknown,
  source: "ingredient" | "shopping",
  openExternal: (url: string) => Promise<void>
) {
  const command = savedLinkSchema.parse(input);
  if (!readNetworkPermission(database).enabled) throw new NetworkError("NETWORK_DISABLED");
  const row =
    source === "ingredient" ? database.getIngredient(command.id) : database.getShoppingListItem(command.id);
  if (!row || (row.row_revision ?? 0) !== command.revision) throw storageConflict();
  const invalid = source === "ingredient" ? "INGREDIENT_LINK_INVALID" : "SHOP_LINK_INVALID";
  let address: URL;
  try {
    const savedUrl = source === "ingredient" ? ("url" in row ? row.url : null) : row.shop_url;
    address = new URL(savedUrl ?? "");
  } catch {
    throw new ExchangeError(invalid);
  }
  if (
    !["https:", "http:"].includes(address.protocol) ||
    address.username ||
    address.password ||
    address.toString().length > 2000
  )
    throw new ExchangeError(invalid);
  try {
    await openExternal(address.toString());
  } catch (error) {
    if (error instanceof ExchangeError) throw error;
    throw new ExchangeError(source === "ingredient" ? "INGREDIENT_LINK_FAILED" : "SHOP_LINK_FAILED");
  }
  return true;
}

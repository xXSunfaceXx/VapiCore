import { MAX_RECIPE_TEXT_LENGTH } from "../../shared/application/recipe-input-contract";
import { ExchangeError } from "./exchange-error";

export async function readRecipeClipboard(read: (() => string | Promise<string>) | undefined) {
  if (!read) throw new ExchangeError("EXCHANGE_UNAVAILABLE");
  let text: string;
  try {
    text = await read();
  } catch {
    throw new ExchangeError("RECIPE_CLIPBOARD_FAILED");
  }
  if (typeof text !== "string") throw new ExchangeError("RECIPE_CLIPBOARD_FAILED");
  if (text.length > MAX_RECIPE_TEXT_LENGTH) throw new ExchangeError("RECIPE_CLIPBOARD_LIMIT");
  if (!text.trim()) throw new ExchangeError("RECIPE_CLIPBOARD_EMPTY");
  return text.trim();
}

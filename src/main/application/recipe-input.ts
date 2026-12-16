import { AtfRequestError } from "../atf-http";
import { NetworkError } from "./network-service";
import { ExchangeError } from "./exchange-error";
import { recipeExportPayloadSchema, type RecipeImportPayload } from "../../shared/contracts/recipe-exchange";
import type {
  TextRecipeInput,
  RecipeInputFailure,
  RecipeInputProgress
} from "../../shared/application/recipe-input-contract";
import { waitAtfDelay } from "./atf-update-scheduler";

export function recipeInputError(error: unknown): RecipeInputFailure["code"] {
  if (error instanceof AtfRequestError) {
    if (error.status === 429) return "EXCHANGE_ATF_RATE_LIMIT";
    if (error.kind === "timeout") return "EXCHANGE_ATF_TIMEOUT";
  }
  return "EXCHANGE_ATF_FAILED";
}

export async function readRecipeInput(deps: {
  request: TextRecipeInput;
  signal: AbortSignal;
  readAtf: (url: string, signal: AbortSignal) => Promise<RecipeImportPayload>;
  readText: (text: string) => Promise<unknown>;
  progress: (progress: Pick<RecipeInputProgress, "completed" | "failed">) => void;
  wait?: typeof waitAtfDelay;
}) {
  const recipes: RecipeImportPayload[] = [];
  const failures: RecipeInputFailure[] = [];
  if (deps.signal.aborted) return { recipes, failures };
  let bytes = 0;
  let lines = 0;
  if (deps.request.source === "elr-text") {
    try {
      recipes.push(recipeExportPayloadSchema.parse(await deps.readText(deps.request.text)));
      deps.progress({ completed: 1, failed: 0 });
    } catch {
      if (!deps.signal.aborted) throw new ExchangeError("EXCHANGE_FORMAT_INVALID");
    }
  } else {
    for (const [index, address] of deps.request.urls.entries()) {
      if (deps.signal.aborted) break;
      try {
        const result = recipeExportPayloadSchema.parse(await deps.readAtf(address, deps.signal));
        recipes.push(result);
        bytes += Buffer.byteLength(JSON.stringify(result), "utf8");
        lines += result.lines.length;
      } catch (error) {
        if (deps.signal.aborted) break;
        if (error instanceof NetworkError) throw error;
        failures.push({ index, code: recipeInputError(error) });
      }
      if (bytes > 8 * 1024 * 1024 || lines > 5000) throw new ExchangeError("EXCHANGE_BATCH_TOO_LARGE");
      deps.progress({ completed: index + 1, failed: failures.length });
      if (index >= 9 && index < deps.request.urls.length - 1)
        await (deps.wait ?? waitAtfDelay)(3000, deps.signal);
    }
  }
  if (!deps.signal.aborted && recipes.length === 0)
    throw new ExchangeError(failures[0]?.code ?? "EXCHANGE_EMPTY");
  return { recipes, failures };
}

import type { UtilityProcess } from "electron";
import type { ZodType } from "zod";
import { ExchangeError } from "./exchange-error";

// Callers validate their respective inputs before a child process can be started.
export function runExchangeUtility<Result>(
  input: string,
  fork: () => UtilityProcess,
  timeoutMs: number,
  resultSchema: ZodType<Result>
) {
  return new Promise<Result>((resolve, reject) => {
    const child = fork();
    let settled = false;
    const finish = (result?: Result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      if (result !== undefined) resolve(result);
      else reject(new ExchangeError("EXCHANGE_FORMAT_INVALID"));
    };
    const timer = setTimeout(() => finish(), timeoutMs);
    child.once("spawn", () => {
      if (settled) return;
      try {
        child.postMessage(input);
      } catch {
        finish();
      }
    });
    child.once("message", (message: unknown) => {
      if (
        !message ||
        typeof message !== "object" ||
        !("ok" in message) ||
        message.ok !== true ||
        !("result" in message)
      ) {
        finish();
        return;
      }
      const parsed = resultSchema.safeParse(message.result);
      finish(parsed.success ? parsed.data : undefined);
    });
    child.once("exit", () => finish());
    child.once("error", () => finish());
  });
}

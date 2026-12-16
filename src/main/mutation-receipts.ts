import { createHash } from "node:crypto";
import type Database from "better-sqlite3-multiple-ciphers";

export function readRecordedMutation<Result>(
  get: (key: string) => string | null,
  kind: string,
  operationId: string,
  command: unknown
): { result: Result } | null {
  const stored = get(`mutation-receipt:${kind}:${operationId}`);
  if (!stored) return null;
  const receipt = JSON.parse(stored) as { fingerprint: string; result: Result };
  const fingerprint = createHash("sha256").update(JSON.stringify(command)).digest("hex");
  if (receipt.fingerprint !== fingerprint)
    throw new Error("Mutation operation ID was reused for a different command.");
  return { result: receipt.result };
}

/** Receipt lookup and mutation stay in the same owning database transaction. */
export function runRecordedMutation<Result>(
  db: Database.Database,
  state: { get: (key: string) => string | null; set: (key: string, value: string) => void },
  kind: string,
  operationId: string | undefined,
  command: unknown,
  perform: () => Result
): Result {
  if (!operationId) throw new Error("A mutation operation ID is required.");
  const key = `mutation-receipt:${kind}:${operationId}`;
  const fingerprint = createHash("sha256").update(JSON.stringify(command)).digest("hex");
  return db
    .transaction(() => {
      const stored = readRecordedMutation<Result>(state.get, kind, operationId, command);
      if (stored) {
        return stored.result;
      }
      const result = perform();
      state.set(key, JSON.stringify({ fingerprint, result }));
      return result;
    })
    .immediate();
}

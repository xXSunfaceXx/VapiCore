import { anonymizePathLike, anonymizeSensitiveTokens, anonymizeUrls } from "./anonymize";

const SENSITIVE_LOG_KEY_PARTS = ["password", "passphrase", "token", "secret", "authorization", "cookie"] as const;

export const sanitizeLogText = (value: string, maxLen = 24000): string =>
  anonymizeSensitiveTokens(anonymizeUrls(anonymizePathLike(String(value ?? "").slice(0, Math.max(1000, maxLen * 2)))))
    .replace(/\r?\n+/g, " ")
    .trim()
    .slice(0, maxLen);

export const sanitizeLogMetaValue = (
  value: unknown,
  options: { text?: typeof sanitizeLogText; sensitiveKeys?: readonly string[] } = {},
): unknown => {
  const seen = new WeakSet<object>();
  let remainingNodes = 250;
  let remainingChars = 6000;
  const text = (input: unknown, limit = 8000) => {
    const bounded = String(input ?? "").slice(0, Math.min(limit, remainingChars));
    const sanitized = (options.text ?? sanitizeLogText)(bounded, bounded.length);
    remainingChars -= bounded.length;
    return sanitized;
  };
  const visit = (entry: unknown, depth: number): unknown => {
    remainingNodes -= 1;
    if (remainingNodes < 0 || remainingChars <= 0) return "[size-limit]";
    if (entry === null || entry === undefined) return entry;
    if (depth >= 5) return "[depth-limit]";
    if (typeof entry === "string") return text(entry);
    if (typeof entry === "number" || typeof entry === "boolean") return entry;
    if (typeof entry === "bigint") return Number(entry);
    if (typeof entry === "function") return "[function]";
    if (typeof entry !== "object") return text(entry, 2000);
    if (seen.has(entry)) return "[circular]";
    seen.add(entry);
    if (Array.isArray(entry)) {
      const output: unknown[] = [];
      for (const item of entry.slice(0, 120)) {
        if (remainingNodes <= 0 || remainingChars <= 0) break;
        output.push(visit(item, depth + 1));
      }
      return output;
    }
    const output: Record<string, unknown> = {};
    const skipped = new Set<string>();
    if (entry instanceof Error) {
      const error = entry as Error & { code?: unknown; cause?: unknown };
      Object.assign(output, {
        name: text(error.name || "Error", 120),
        message: text(error.message, 2000),
        code: text(error.code, 200),
        stack: text(error.stack, 12000)
      });
      for (const key of ["name", "message", "code", "stack", "cause"]) skipped.add(key);
      if (error.cause !== undefined) output.cause = visit(error.cause, depth + 1);
    }
    let entries = 0;
    for (const rawKey in entry) {
      if (!Object.hasOwn(entry, rawKey) || skipped.has(rawKey)) continue;
      if (entries >= 120 || remainingNodes <= 0 || remainingChars <= 0) break;
      entries += 1;
      const key = text(rawKey, 160);
      const normalized = rawKey.toLowerCase().replace(/[^a-z0-9]/g, "");
      const descriptor = Object.getOwnPropertyDescriptor(entry, rawKey);
      const sensitive = SENSITIVE_LOG_KEY_PARTS.some((part) => normalized.includes(part)) || options.sensitiveKeys?.includes(normalized);
      const sanitized = sensitive
        ? "[redacted]"
        : descriptor && "value" in descriptor
          ? visit(descriptor.value, depth + 1)
          : "[accessor]";
      Object.defineProperty(output, key, { value: sanitized, enumerable: true, configurable: true });
    }
    return output;
  };
  try {
    return visit(value, 0);
  } catch {
    return "[metadata unavailable]";
  }
};

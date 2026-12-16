export type AtfRequestOptions = {
  ensureNetworkEnabled: (label: string) => void;
  waitForAtfRequestSlot: () => Promise<void>;
  deferAtfRequestsUntil?: (timestamp: number) => void;
  fetchImpl: typeof fetch;
  signal?: AbortSignal;
};

type AtfRequestErrorKind =
  | "offline"
  | "cancelled"
  | "timeout"
  | "transport"
  | "response-too-large"
  | "http"
  | "redirect"
  | "graphql"
  | "sort-unsupported"
  | "invalid-response";

export class AtfRequestError extends Error {
  constructor(
    readonly kind: AtfRequestErrorKind,
    message: string,
    readonly status?: number,
    readonly retryAfterAt?: number,
    readonly transportCode?: string
  ) {
    super(message);
    this.name = "AtfRequestError";
  }
}

export const ATF_JSON_RESPONSE_MAX_BYTES = 2 * 1024 * 1024;
export const ATF_HTML_RESPONSE_MAX_BYTES = 4 * 1024 * 1024;
export const ATF_MAX_AUTOMATIC_WAIT_MS = 120_000;

const SAFE_TRANSPORT_CODES = new Set([
  "ERR_NAME_NOT_RESOLVED",
  "ERR_DNS_TIMED_OUT",
  "ERR_NETWORK_CHANGED",
  "ERR_INTERNET_DISCONNECTED",
  "ERR_NETWORK_ACCESS_DENIED",
  "ERR_ADDRESS_UNREACHABLE",
  "ERR_CONNECTION_CLOSED",
  "ERR_CONNECTION_RESET",
  "ERR_CONNECTION_REFUSED",
  "ERR_CONNECTION_ABORTED",
  "ERR_CONNECTION_FAILED",
  "ERR_CONNECTION_TIMED_OUT",
  "ERR_TIMED_OUT",
  "ERR_PROXY_CONNECTION_FAILED",
  "ERR_TUNNEL_CONNECTION_FAILED",
  "ERR_CERT_DATE_INVALID",
  "ERR_CERT_AUTHORITY_INVALID",
  "ERR_CERT_COMMON_NAME_INVALID",
  "ERR_CERT_REVOKED",
  "ERR_CERT_INVALID",
  "ERR_SSL_PROTOCOL_ERROR",
  "ERR_SSL_VERSION_OR_CIPHER_MISMATCH",
  "ERR_HTTP2_PROTOCOL_ERROR",
  "ERR_QUIC_PROTOCOL_ERROR",
  "ERR_BLOCKED_BY_CLIENT",
  "ERR_BLOCKED_BY_ADMINISTRATOR",
  "ERR_FAILED",
  "ERR_ABORTED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNRESET",
  "ECONNREFUSED",
  "ECONNABORTED",
  "ETIMEDOUT",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "UND_ERR_SOCKET",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT"
]);

const readTransportCode = (error: unknown): string | undefined => {
  let current = error;
  for (let depth = 0; depth < 4 && current !== null && typeof current === "object"; depth += 1) {
    try {
      const code: unknown = Object.getOwnPropertyDescriptor(current, "code")?.value;
      if (typeof code === "string" && SAFE_TRANSPORT_CODES.has(code)) return code;
      const message: unknown = Object.getOwnPropertyDescriptor(current, "message")?.value;
      const match = typeof message === "string" ? message.slice(0, 1024).match(/\bnet::(ERR_[A-Z0-9_]+)/) : null;
      if (match?.[1] && SAFE_TRANSPORT_CODES.has(match[1])) return match[1];
      current = Object.getOwnPropertyDescriptor(current, "cause")?.value;
    } catch {
      return undefined;
    }
  }
  return undefined;
};

export const parseRetryAfter = (value: string | null, now = Date.now()): number | undefined => {
  if (!value?.trim()) return undefined;
  const trimmed = value.trim();
  const timestamp = /^\d+$/.test(trimmed) ? now + Number(trimmed) * 1000 : Date.parse(trimmed);
  return Number.isSafeInteger(timestamp) && timestamp >= now ? timestamp : undefined;
};

export const isRetryableAtfError = (error: unknown) =>
  error instanceof AtfRequestError &&
  (error.kind === "timeout" ||
    error.kind === "transport" ||
    (error.kind === "http" &&
      (error.status === 408 ||
        error.status === 409 ||
        error.status === 425 ||
        error.status === 429 ||
        (error.status ?? 0) >= 500)));

export const throwAtfHttpError = (response: Response, label: string, retryAfterAt?: number) => {
  throw new AtfRequestError("http", `${label}: HTTP ${response.status}.`, response.status, retryAfterAt);
};

export const parseAtfGraphqlResponse = (text: string, label: string): Record<string, unknown> => {
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new AtfRequestError("invalid-response", `${label}: response is not valid JSON.`);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new AtfRequestError("invalid-response", `${label}: invalid GraphQL response.`);
  }
  const envelope = payload as Record<string, unknown>;
  if (envelope.errors !== undefined) {
    if (!Array.isArray(envelope.errors) || envelope.errors.length > 100) {
      throw new AtfRequestError("invalid-response", `${label}: invalid GraphQL errors.`);
    }
    const messages: string[] = [];
    let rateLimited = false;
    for (const error of envelope.errors) {
      if (!error || typeof error !== "object" || typeof error.message !== "string") {
        throw new AtfRequestError("invalid-response", `${label}: invalid GraphQL error.`);
      }
      messages.push(error.message.slice(0, 1000));
      rateLimited ||= ["RATE_LIMITED", "TOO_MANY_REQUESTS"].includes(error.extensions?.code);
    }
    if (messages.length > 0) {
      const message = messages.join(" | ");
      const sortUnsupported = messages.every(
        (entry) => /\bsort(?:multiple|ing)?\b/i.test(entry) && /unknown|not supported|invalid|unsupported/i.test(entry)
      );
      throw new AtfRequestError(
        rateLimited ? "http" : sortUnsupported ? "sort-unsupported" : "graphql",
        `${label}: GraphQL error: ${message}`,
        rateLimited ? 429 : undefined
      );
    }
  }
  return envelope;
};

export const fetchAtfText = async (
  url: string,
  init: RequestInit,
  options: AtfRequestOptions & { label: string; timeoutMs: number; maxBytes: number; allowRedirects?: boolean }
): Promise<{ response: Response; text: string; retryAfterAt?: number }> => {
  const callerSignals = [
    ...new Set([options.signal, init.signal].filter((signal): signal is AbortSignal => Boolean(signal)))
  ];
  const assertAllowed = () => {
    if (callerSignals.some((signal) => signal.aborted))
      throw new AtfRequestError("cancelled", `${options.label}: cancelled.`);
    try {
      options.ensureNetworkEnabled(options.label);
    } catch {
      throw new AtfRequestError("offline", `${options.label}: network is disabled in settings.`);
    }
  };
  assertAllowed();
  await options.waitForAtfRequestSlot();
  assertAllowed();

  const controller = new AbortController();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const cancelReader = () => {
    void reader?.cancel().catch(() => undefined);
  };
  const abortFromCaller = () => controller.abort(new AtfRequestError("cancelled", `${options.label}: cancelled.`));
  for (const signal of callerSignals) signal.addEventListener("abort", abortFromCaller, { once: true });
  const timeoutId = setTimeout(
    () => controller.abort(new AtfRequestError("timeout", `${options.label}: request timed out.`)),
    options.timeoutMs
  );
  let onAbort = () => {};
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      cancelReader();
      reject(controller.signal.reason);
    };
    controller.signal.addEventListener("abort", onAbort, { once: true });
  });
  const receive = async () => {
    const response = await options.fetchImpl(url, { ...init, redirect: "manual", signal: controller.signal });
    if (controller.signal.aborted) {
      void response.body?.cancel().catch(() => undefined);
      throw controller.signal.reason;
    }
    const retryAfterAt = parseRetryAfter(response.headers.get("retry-after"));
    if (retryAfterAt !== undefined) options.deferAtfRequestsUntil?.(retryAfterAt);
    if (response.status >= 300 && response.status < 400) {
      void response.body?.cancel().catch(() => undefined);
      if (!options.allowRedirects) {
        throw new AtfRequestError("redirect", `${options.label}: API redirect rejected (HTTP ${response.status}).`);
      }
      return { response, text: "", retryAfterAt };
    }
    // Keep HTTP status and Retry-After authoritative even with an unusable error body.
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      return { response, text: "", retryAfterAt };
    }
    const tooLarge = () => {
      const error = new AtfRequestError("response-too-large", `${options.label}: response exceeds byte limit.`);
      controller.abort(error);
      return error;
    };
    const declaredLength = Number(response.headers.get("content-length"));
    if (declaredLength > options.maxBytes) {
      void response.body?.cancel().catch(() => undefined);
      throw tooLarge();
    }
    if (!response.body) return { response, text: "", retryAfterAt };
    reader = response.body.getReader();
    const decoder = new TextDecoder();
    const chunks: string[] = [];
    let receivedBytes = 0;
    while (true) {
      const chunk = await reader.read();
      controller.signal.throwIfAborted();
      if (chunk.done) break;
      receivedBytes += chunk.value.byteLength;
      if (receivedBytes > options.maxBytes) throw tooLarge();
      chunks.push(decoder.decode(chunk.value, { stream: true }));
    }
    chunks.push(decoder.decode());
    return { response, text: chunks.join(""), retryAfterAt };
  };
  try {
    return await Promise.race([receive(), aborted]);
  } catch (error) {
    cancelReader();
    if (error instanceof AtfRequestError) throw error;
    throw new AtfRequestError(
      "transport",
      `${options.label}: request failed.`,
      undefined,
      undefined,
      readTransportCode(error)
    );
  } finally {
    clearTimeout(timeoutId);
    for (const signal of callerSignals) signal.removeEventListener("abort", abortFromCaller);
    controller.signal.removeEventListener("abort", onAbort);
    if (!controller.signal.aborted) reader?.releaseLock();
  }
};

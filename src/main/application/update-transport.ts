import {
  UPDATE_MANIFEST_MAX_BYTES,
  updateTargetSchema,
  type UpdateManifest,
  type UpdateTarget
} from "../../shared/application/update-contract";
import {
  selectUpdateArtifact,
  UpdateVerificationError,
  type createUpdateVerifier
} from "./update-verification";
import {
  updateSourceSchema,
  updateAssetUrl,
  updateListingUrl,
  updateRedirectUrl,
  UPDATE_MANIFEST_ASSET,
  UPDATE_RELEASE_PAGE_SIZE,
  type UpdateSource
} from "./update-source";
export {
  updateSourceSchema,
  UPDATE_MANIFEST_ASSET,
  UPDATE_RELEASE_PAGE_SIZE,
  type UpdateSource
} from "./update-source";
export const UPDATE_IDLE_TIMEOUT_MS = 30_000;
export const UPDATE_DOWNLOAD_TIMEOUT_MS = 30 * 60_000;
export const UPDATE_RELEASE_PAGE_MAX_BYTES = 2 * 1024 * 1024;
const redirectStatuses = new Set([301, 302, 303, 307, 308]);
export const isUpdateRedirect = (status: number) => redirectStatuses.has(status);

type TransportCode =
  | "UPDATE_SOURCE_INVALID"
  | "UPDATE_NETWORK_DISABLED"
  | "UPDATE_CANCELLED"
  | "UPDATE_TIMEOUT"
  | "UPDATE_TRANSPORT_FAILED"
  | "UPDATE_HTTP_FAILED"
  | "UPDATE_REDIRECT_REJECTED"
  | "UPDATE_RESPONSE_INVALID"
  | "UPDATE_SIZE_INVALID"
  | "UPDATE_NOT_APPLICABLE";

export class UpdateTransportError extends Error {
  constructor(
    readonly code: TransportCode,
    readonly status?: number
  ) {
    super(code);
  }
}

export class UpdateRateLimitError extends UpdateTransportError {
  constructor(
    readonly provider: UpdateSource["provider"],
    readonly retryAt: number
  ) {
    super("UPDATE_HTTP_FAILED", 429);
  }
}

function retryDeadline(header: string | null) {
  const now = Date.now();
  const value = header?.trim() ?? "";
  let delay = 0;
  if (/^\d+$/.test(value)) delay = Number(value) * 1000;
  else if (value.length === 29) {
    const time = new Date(value);
    if (time.toUTCString() === value) delay = time.getTime() - now;
  }
  // Keep a malformed or excessive server hint from disabling a source indefinitely.
  return now + (delay > 0 ? Math.min(delay, 86_400_000) : 60_000);
}

const cancelBody = (response: Response) => {
  void response.body?.cancel().catch(() => undefined);
};

function gitlabSinglePageTotal(headers: Headers) {
  const total = headers.get("x-total");
  if (
    !total ||
    !/^[1-9]\d?$/.test(total) ||
    Number(total) > UPDATE_RELEASE_PAGE_SIZE ||
    headers.get("x-page") !== "1" ||
    headers.get("x-total-pages") !== "1" ||
    headers.get("x-per-page") !== String(UPDATE_RELEASE_PAGE_SIZE) ||
    headers.get("x-next-page") !== "" ||
    headers.get("x-prev-page")
  )
    return null;
  // Only recognize first/last links to page 1. Never request a URL from a response header.
  const links = headers.get("link");
  if (links !== null) {
    for (const entry of links.split(",")) {
      const match = /^<(https:\/\/gitlab\.com\/[^<>\s]+)>;\s*rel="(?:first|last)"$/i.exec(entry.trim());
      const pages = match && URL.parse(match[1]!)?.searchParams.getAll("page");
      if (pages?.length !== 1 || pages[0] !== "1") return null;
    }
  }
  return Number(total);
}

export function createUpdateTransport(options: {
  source: UpdateSource;
  fetchImpl: typeof fetch;
  ensureAllowed: () => void;
  retryAtByProvider?: Map<UpdateSource["provider"], number>;
}) {
  const parsed = updateSourceSchema.safeParse(options.source);
  if (!parsed.success) throw new UpdateTransportError("UPDATE_SOURCE_INVALID");
  const source = parsed.data;
  const retryAtByProvider = options.retryAtByProvider ?? new Map<UpdateSource["provider"], number>();
  const assertAllowed = (signal: AbortSignal) => {
    if (signal.aborted) throw new UpdateTransportError("UPDATE_CANCELLED");
    try {
      options.ensureAllowed();
    } catch {
      throw new UpdateTransportError("UPDATE_NETWORK_DISABLED");
    }
  };
  const address = (version: string, name: string) => {
    const url = updateAssetUrl(source, version, name);
    if (!url) throw new UpdateTransportError("UPDATE_SOURCE_INVALID");
    return url;
  };
  const redirect = (location: string | null, current: string) => {
    const next = updateRedirectUrl(source, location, current);
    if (!next) throw new UpdateTransportError("UPDATE_REDIRECT_REJECTED");
    return next;
  };

  const receive = async (
    url: string,
    limit: number,
    exactSize: boolean,
    signal: AbortSignal,
    consume: (chunk: Uint8Array) => Promise<void>,
    listing = false
  ) => {
    assertAllowed(signal);
    const retryAt = retryAtByProvider.get(source.provider);
    if (retryAt && retryAt > Date.now()) throw new UpdateRateLimitError(source.provider, retryAt);
    const controller = new AbortController();
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    const abort = (code: TransportCode) => controller.abort(new UpdateTransportError(code));
    const cancel = () => abort("UPDATE_CANCELLED");
    const guard = () => {
      controller.signal.throwIfAborted();
      assertAllowed(signal);
    };
    const aborted = new Promise<never>((_resolve, reject) => {
      controller.signal.addEventListener(
        "abort",
        () => {
          void reader?.cancel().catch(() => undefined);
          reject(controller.signal.reason);
        },
        { once: true }
      );
    });
    void aborted.catch(() => undefined);
    const deadline = setTimeout(
      () => abort("UPDATE_TIMEOUT"),
      exactSize ? UPDATE_DOWNLOAD_TIMEOUT_MS : UPDATE_IDLE_TIMEOUT_MS
    );
    signal.addEventListener("abort", cancel, { once: true });
    const wait = async <Value>(operation: () => Promise<Value>): Promise<Value> => {
      guard();
      idleTimer = setTimeout(() => abort("UPDATE_TIMEOUT"), UPDATE_IDLE_TIMEOUT_MS);
      try {
        const value = await Promise.race([operation(), aborted]);
        guard();
        return value;
      } catch (error) {
        if (error instanceof UpdateTransportError) throw error;
        throw new UpdateTransportError("UPDATE_TRANSPORT_FAILED");
      } finally {
        clearTimeout(idleTimer);
      }
    };
    const visited = new Set<string>();
    let response: Response | undefined;
    try {
      for (let hop = 0; ; hop += 1) {
        guard();
        if (hop > 3 || visited.has(url)) throw new UpdateTransportError("UPDATE_REDIRECT_REJECTED");
        visited.add(url);
        response = await wait<Response>(() =>
          Promise.resolve()
            .then(() => {
              guard();
              return options.fetchImpl(url, {
                method: "GET",
                redirect: "manual",
                credentials: "omit",
                cache: "no-store",
                referrerPolicy: "no-referrer",
                headers: {
                  "user-agent": "VapiCore Desktop",
                  accept: listing ? "application/json" : "application/octet-stream",
                  "accept-encoding": "identity"
                },
                signal: controller.signal
              });
            })
            .then((received) => {
              response = received;
              if (controller.signal.aborted) cancelBody(received);
              return received;
            })
        );
        if (response.redirected) throw new UpdateTransportError("UPDATE_REDIRECT_REJECTED");
        if (!isUpdateRedirect(response.status)) break;
        if (listing) throw new UpdateTransportError("UPDATE_REDIRECT_REJECTED");
        cancelBody(response);
        url = redirect(response.headers.get("location"), url);
      }
      if (response.status === 429) {
        const nextAttempt = retryDeadline(response.headers.get("retry-after"));
        retryAtByProvider.set(source.provider, nextAttempt);
        throw new UpdateRateLimitError(source.provider, nextAttempt);
      }
      if (response.status !== 200) throw new UpdateTransportError("UPDATE_HTTP_FAILED", response.status);
      const encoding = response.headers.get("content-encoding");
      if (
        (encoding && encoding.toLowerCase() !== "identity") ||
        response.headers.has("content-range") ||
        !response.body
      )
        throw new UpdateTransportError("UPDATE_RESPONSE_INVALID");
      const length = response.headers.get("content-length");
      const declared = length === null ? undefined : Number(length);
      if (
        length !== null &&
        (!/^\d+$/.test(length) ||
          !Number.isSafeInteger(declared) ||
          declared! > limit ||
          (exactSize && declared !== limit))
      )
        throw new UpdateTransportError("UPDATE_SIZE_INVALID");
      reader = response.body.getReader();
      let receivedBytes = 0;
      while (true) {
        guard();
        const chunk = await wait(() => reader!.read());
        if (chunk.done) break;
        receivedBytes += chunk.value.byteLength;
        if (receivedBytes > limit) throw new UpdateTransportError("UPDATE_SIZE_INVALID");
        if (chunk.value.byteLength) await consume(chunk.value);
        guard();
      }
      if ((declared !== undefined && receivedBytes !== declared) || (exactSize && receivedBytes !== limit))
        throw new UpdateTransportError("UPDATE_SIZE_INVALID");
      return response.headers;
    } finally {
      clearTimeout(deadline);
      clearTimeout(idleTimer);
      signal.removeEventListener("abort", cancel);
      controller.abort(new UpdateTransportError("UPDATE_CANCELLED"));
      if (!reader && response) cancelBody(response);
      try {
        reader?.releaseLock();
      } catch {
        void reader?.cancel().catch(() => undefined);
      }
    }
  };

  const readManifestBytes = async (version: string, signal: AbortSignal) => {
    const chunks: Buffer[] = [];
    await receive(
      address(version, UPDATE_MANIFEST_ASSET),
      UPDATE_MANIFEST_MAX_BYTES,
      false,
      signal,
      async (chunk) => {
        chunks.push(Buffer.from(chunk));
      }
    );
    return Buffer.concat(chunks);
  };

  return Object.freeze({
    provider: source.provider,
    assertAllowed,
    readManifestBytes,
    async readReleasePage(page: number, signal: AbortSignal) {
      const url = updateListingUrl(source, page);
      if (!url) throw new UpdateTransportError("UPDATE_SOURCE_INVALID");
      const chunks: Buffer[] = [];
      const headers = await receive(
        url,
        UPDATE_RELEASE_PAGE_MAX_BYTES,
        false,
        signal,
        async (chunk) => {
          chunks.push(Buffer.from(chunk));
        },
        true
      );
      return {
        bytes: Buffer.concat(chunks),
        singlePageTotal: source.provider === "gitlab" && page === 1 ? gitlabSinglePageTotal(headers) : null
      };
    },
    async checkRelease(
      version: string,
      target: UpdateTarget,
      verifyManifest: ReturnType<typeof createUpdateVerifier>,
      signal: AbortSignal
    ) {
      const parsedTarget = updateTargetSchema.safeParse(target);
      if (!parsedTarget.success) throw new UpdateVerificationError("UPDATE_METADATA_INVALID");
      const snapshot = Object.freeze(parsedTarget.data);
      const proof = Buffer.from(await readManifestBytes(version, signal));
      const manifest = verifyManifest(proof);
      if (manifest.version !== version) throw new UpdateVerificationError("UPDATE_METADATA_INVALID");
      assertAllowed(signal);
      const artifact = selectUpdateArtifact(manifest, snapshot);
      return artifact
        ? Object.freeze({ manifest, target: snapshot, artifact, envelope: () => Buffer.from(proof) })
        : null;
    },
    async streamArtifact(
      manifest: UpdateManifest,
      target: UpdateTarget,
      signal: AbortSignal,
      consume: (chunk: Uint8Array) => Promise<void>
    ) {
      const selectedTarget = Object.freeze({ ...target });
      const artifact = selectUpdateArtifact(manifest, selectedTarget);
      if (!artifact) throw new UpdateTransportError("UPDATE_NOT_APPLICABLE");
      await receive(address(manifest.version, artifact.name), artifact.size, true, signal, consume);
      selectUpdateArtifact(manifest, selectedTarget);
      return artifact;
    }
  });
}

export type UpdateTransport = ReturnType<typeof createUpdateTransport>;

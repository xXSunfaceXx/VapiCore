import { randomUUID } from "node:crypto";
import type {
  App,
  Session,
  OnBeforeRequestListenerDetails,
  WebContents,
  Certificate,
  Event,
  AuthenticationResponseDetails,
  AuthInfo
} from "electron";
import { createUpdateRequestPolicy, type UpdateSource } from "./update-source";
import { isUpdateRedirect, UpdateTransportError } from "./update-transport";

type RequestDetails = Pick<
  OnBeforeRequestListenerDetails,
  "id" | "url" | "method" | "webContentsId" | "webContents" | "frame" | "initiatorOrigin"
>;
type Lease = {
  url: string;
  kind: "listing" | "asset";
  controller: AbortController;
  id?: number;
  redirect?: Response | null;
  release: () => void;
};
const requestHeaders = (kind: Lease["kind"]) => ({
  "User-Agent": "VapiCore Desktop",
  Accept: kind === "listing" ? "application/json" : "application/octet-stream",
  "Accept-Encoding": "identity",
  "Cache-Control": "no-store"
});
const fromMain = (details: RequestDetails) =>
  !details.webContents && !details.webContentsId && !details.frame && !details.initiatorOrigin;

export function createUpdateSession(options: {
  fromPartition: (partition: string, options: { cache: boolean }) => Session;
  app: Pick<App, "on" | "removeListener">;
  sources: readonly UpdateSource[];
}) {
  let policy: ReturnType<typeof createUpdateRequestPolicy>;
  try {
    policy = createUpdateRequestPolicy(options.sources);
  } catch {
    throw new UpdateTransportError("UPDATE_SOURCE_INVALID");
  }
  const session = options.fromPartition(`vapicore-updates-${randomUUID()}`, { cache: false });
  if (session.isPersistent()) throw new UpdateTransportError("UPDATE_SOURCE_INVALID");
  const leases = new Set<Lease>();
  const requests = new Map<number, Lease>();
  let disposed = false;
  let closing: Promise<void> | undefined;
  const authorized = (details: RequestDetails) => {
    const lease = requests.get(details.id);
    return !disposed &&
      fromMain(details) &&
      details.method === "GET" &&
      lease &&
      leases.has(lease) &&
      !lease.controller.signal.aborted &&
      lease.url === details.url
      ? lease
      : undefined;
  };
  session.setUserAgent("VapiCore Desktop", "en");
  session.allowNTLMCredentialsForDomains("");
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
  session.setDevicePermissionHandler(() => false);
  session.on("will-download", (event) => event.preventDefault());
  session.webRequest.onBeforeRequest((details, callback) => {
    const lease =
      !disposed && fromMain(details) && policy(details.url, details.method)
        ? [...leases].find(
            (candidate) =>
              candidate.id === undefined &&
              candidate.url === details.url &&
              !candidate.controller.signal.aborted
          )
        : undefined;
    if (lease && !requests.has(details.id)) {
      lease.id = details.id;
      requests.set(details.id, lease);
      callback({ cancel: false });
    } else callback({ cancel: true });
  });
  session.webRequest.onBeforeSendHeaders((details, callback) => {
    const lease = authorized(details);
    callback(lease ? { requestHeaders: requestHeaders(lease.kind) } : { cancel: true });
  });
  session.webRequest.onHeadersReceived((details, callback) => {
    const lease = authorized(details);
    if (!lease) {
      callback({ cancel: true });
      return;
    }
    // Electron rejects manual redirects instead of returning the 3xx response.
    // Stop Chromium here. Only the transport may validate and request the next URL.
    if (isUpdateRedirect(details.statusCode)) {
      const locations = Object.entries(details.responseHeaders ?? {})
        .filter(([name]) => name.toLowerCase() === "location")
        .flatMap(([, values]) => values);
      const location = locations[0];
      lease.redirect =
        lease.kind === "asset" &&
        lease.redirect === undefined &&
        locations.length === 1 &&
        location &&
        location.length <= 8192 &&
        /^[!-~]+$/.test(location)
          ? new Response(null, { status: details.statusCode, headers: { location } })
          : null;
      callback({ cancel: true });
      return;
    }
    const headers = Object.fromEntries(
      Object.entries(details.responseHeaders ?? {}).filter(
        ([name]) => !["set-cookie", "set-cookie2", "clear-site-data"].includes(name.toLowerCase())
      )
    );
    callback({ responseHeaders: headers });
  });
  session.webRequest.onCompleted((details) => requests.get(details.id)?.release());
  session.webRequest.onErrorOccurred((details) => requests.get(details.id)?.release());
  const certificate = (
    event: Event,
    contents: WebContents | null,
    url: string,
    _certificates: Certificate[],
    callback: (value?: Certificate) => void
  ) => {
    if (!contents && policy(url, "GET")) {
      event.preventDefault();
      callback();
    }
  };
  const login = (
    event: Event,
    contents: WebContents | null,
    details: AuthenticationResponseDetails,
    _auth: AuthInfo,
    callback: (username?: string, password?: string) => void
  ) => {
    if (!contents && policy(details.url, "GET")) {
      event.preventDefault();
      callback();
    }
  };
  options.app.on("select-client-certificate", certificate);
  options.app.on("login", login);

  const fetchImpl: typeof fetch = async (input, init) => {
    const kind = typeof input === "string" ? policy(input, init?.method ?? "") : null;
    if (
      disposed ||
      !kind ||
      typeof input !== "string" ||
      init?.body != null ||
      !(init?.signal instanceof AbortSignal) ||
      leases.size >= 4
    )
      throw new UpdateTransportError("UPDATE_SOURCE_INVALID");
    const signal = init.signal;
    if (signal.aborted) throw new UpdateTransportError("UPDATE_CANCELLED");
    const controller = new AbortController();
    const lease: Lease = {
      url: input,
      kind,
      controller,
      release: () => {
        signal.removeEventListener("abort", cancel);
        leases.delete(lease);
        if (lease.id !== undefined && requests.get(lease.id) === lease) requests.delete(lease.id);
      }
    };
    const cancel = () => {
      controller.abort(new UpdateTransportError("UPDATE_CANCELLED"));
      lease.release();
    };
    leases.add(lease);
    signal.addEventListener("abort", cancel, { once: true });
    try {
      const response = await session.fetch(input, {
        method: "GET",
        redirect: "manual",
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        bypassCustomProtocolHandlers: true,
        headers: requestHeaders(kind),
        signal: controller.signal
      });
      if (controller.signal.aborted || signal.aborted || disposed) {
        void response.body?.cancel().catch(() => undefined);
        throw new UpdateTransportError("UPDATE_CANCELLED");
      }
      return response;
    } catch {
      const cancelled = controller.signal.aborted || signal.aborted || disposed;
      controller.abort();
      lease.release();
      if (!cancelled && lease.redirect !== undefined) {
        if (!lease.redirect) throw new UpdateTransportError("UPDATE_REDIRECT_REJECTED");
        return lease.redirect;
      }
      throw new UpdateTransportError(cancelled ? "UPDATE_CANCELLED" : "UPDATE_TRANSPORT_FAILED");
    }
  };
  const dispose = () => {
    if (closing) return closing;
    disposed = true;
    for (const lease of leases) {
      lease.controller.abort(new UpdateTransportError("UPDATE_CANCELLED"));
      lease.release();
    }
    closing = (async () => {
      try {
        await session.closeAllConnections();
        await session.clearAuthCache();
        await session.clearStorageData();
        await session.clearCache();
      } catch {
        throw new UpdateTransportError("UPDATE_TRANSPORT_FAILED");
      } finally {
        options.app.removeListener("select-client-certificate", certificate);
        options.app.removeListener("login", login);
      }
    })();
    return closing;
  };
  return Object.freeze({ fetchImpl, dispose });
}

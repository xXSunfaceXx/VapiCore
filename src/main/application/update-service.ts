import type { UpdateSettings } from "../../shared/application/update-settings-contract";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { saveUpdateArchive } from "./update-archive-save";
import { setTimeout as delay } from "node:timers/promises";
import { emptyUpdateState, type UpdateState } from "../../shared/application/update-state-contract";
import { updateTargetSchema, type UpdateTarget } from "../../shared/application/update-contract";
import { createUpdateVerifier, selectUpdateArtifact, UpdateVerificationError } from "./update-verification";
import {
  createUpdateTransport,
  updateSourceSchema,
  UpdateRateLimitError,
  UpdateTransportError,
  type UpdateSource
} from "./update-transport";
import {
  discoverUpdate,
  mayUseUpdateMirror,
  UpdateDiscoveryError,
  type UpdateOffer
} from "./update-discovery";
import { downloadUpdate, UpdateDownloadError, type UpdateStagingGuard } from "./update-download";
import { updateAssetUrl } from "./update-source";
import type { UpdateInstallSource, OwnedUpdateDownload } from "./update-installation";

export type UpdateConfiguration = {
  primary: UpdateSource;
  mirror?: UpdateSource;
  keys: Parameters<typeof createUpdateVerifier>[0];
  target: UpdateTarget;
  stagingDirectory: string;
  stagingGuard?: UpdateStagingGuard;
  verifyRuntime?: () => void;
  dispose?: () => Promise<void>;
  fetchImpl: typeof fetch;
};
type Access = Readonly<{ allowed: boolean; revision: string }>;
type Job = { controller: AbortController; revision: string };
type Download = Awaited<ReturnType<typeof downloadUpdate>>;
type Offer = { value: UpdateOffer; source: UpdateSource };

async function openFlatpak(
  selected: Offer,
  open: ((address: string) => Promise<void>) | undefined,
  signal: AbortSignal
) {
  const { manifest, target, artifact } = selected.value;
  if (
    target.platform !== "linux" ||
    target.format !== "flatpak" ||
    selectUpdateArtifact(manifest, target) !== artifact
  )
    throw new UpdateVerificationError("UPDATE_ARTIFACT_INVALID");
  const url = updateAssetUrl(selected.source, manifest.version, artifact.name);
  if (!url || !open) throw new UpdateVerificationError("UPDATE_NOT_CONFIGURED");
  // The browser owns the download. Profile shutdown can stop waiting for the handoff.
  try {
    return await Promise.race([open(url).then(() => true), delay(30_000, false, { signal })]);
  } catch {
    return false;
  }
}

export class UpdateServiceError extends Error {
  constructor(readonly code: "UPDATE_NOT_CONFIGURED" | "UPDATE_BUSY" | "UPDATE_CHANGED" | "UPDATE_CLOSED") {
    super(code);
  }
}

const failure = (error: unknown): NonNullable<UpdateState["error"]> => {
  if (error instanceof UpdateDownloadError)
    return error.code === "UPDATE_CLEANUP_FAILED" ? "cleanup" : "storage";
  if (error instanceof UpdateDiscoveryError)
    return error.code === "UPDATE_DISCOVERY_LIMIT" ? "incomplete" : "metadata";
  if (error instanceof UpdateVerificationError) {
    if (error.code === "UPDATE_CLOCK_INVALID") return "clock";
    if (["UPDATE_SIGNATURE_INVALID", "UPDATE_KEY_UNKNOWN", "UPDATE_ARTIFACT_INVALID"].includes(error.code))
      return "integrity";
    return error.code === "UPDATE_NOT_CONFIGURED" ? "configuration" : "metadata";
  }
  if (error instanceof UpdateTransportError) {
    if (error.code === "UPDATE_TIMEOUT") return "timeout";
    if (error.code === "UPDATE_HTTP_FAILED") return "http";
    if (["UPDATE_NETWORK_DISABLED", "UPDATE_TRANSPORT_FAILED", "UPDATE_CANCELLED"].includes(error.code))
      return "network";
    return error.code === "UPDATE_SOURCE_INVALID" ? "configuration" : "metadata";
  }
  return "internal";
};

export function createUpdateService(options: {
  configuration?: UpdateConfiguration;
  access: () => Access;
  openFlatpakDownload?: (address: string) => Promise<void>;
  pickUpdateArchive?: (name: string) => Promise<string | null>;
  onChange?: (state: UpdateState) => void;
}) {
  let configuration: UpdateConfiguration | undefined;
  let verifier: ReturnType<typeof createUpdateVerifier> | undefined;
  try {
    if (options.configuration) {
      const supplied = options.configuration;
      if (
        supplied.primary.provider !== "github" ||
        (supplied.mirror && supplied.mirror.provider !== "gitlab") ||
        !path.isAbsolute(supplied.stagingDirectory) ||
        path.parse(supplied.stagingDirectory).root === supplied.stagingDirectory ||
        (supplied.stagingGuard !== undefined &&
          (!supplied.stagingGuard ||
            typeof supplied.stagingGuard.prepare !== "function" ||
            typeof supplied.stagingGuard.verify !== "function")) ||
        (supplied.verifyRuntime !== undefined && typeof supplied.verifyRuntime !== "function") ||
        (supplied.dispose !== undefined && typeof supplied.dispose !== "function")
      )
        throw new UpdateServiceError("UPDATE_NOT_CONFIGURED");
      verifier = createUpdateVerifier(supplied.keys);
      configuration = {
        ...supplied,
        primary: Object.freeze(updateSourceSchema.parse(supplied.primary)),
        mirror: supplied.mirror ? Object.freeze(updateSourceSchema.parse(supplied.mirror)) : undefined,
        target: Object.freeze(updateTargetSchema.parse(supplied.target))
      };
      if (supplied.stagingGuard)
        configuration.stagingGuard = Object.freeze({
          prepare: supplied.stagingGuard.prepare,
          verify: supplied.stagingGuard.verify
        });
    }
  } catch {
    configuration = undefined;
    verifier = undefined;
  }
  let state = emptyUpdateState(configuration ? "idle" : "unconfigured");
  let active: Job | null = null;
  let offer: Offer | null = null;
  let downloaded: Download | null = null;
  let lastAccess: Access | null = null;
  let disposed = false;
  let closing: Promise<void> | undefined;
  let cleanupFailed = false;
  let readingDownload: Promise<unknown> | undefined;
  const pending = new Set<Promise<void>>();
  const retryAtByProvider = new Map<UpdateSource["provider"], number>();
  let notification = "";
  const publish = (next: UpdateState) => {
    state = Object.freeze(next);
    const percent = next.totalBytes ? Math.floor((100 * next.receivedBytes) / next.totalBytes) : 0;
    const key = JSON.stringify([next.phase, next.offerId, next.error, next.checkedAt, percent]);
    if (!disposed && key !== notification) {
      notification = key;
      try {
        options.onChange?.(state);
      } catch {
        return;
      }
    }
  };
  const access = (): Access => {
    try {
      const value = options.access();
      if (
        typeof value.allowed === "boolean" &&
        typeof value.revision === "string" &&
        value.revision.length > 0 &&
        value.revision.length <= 256
      )
        return { ...value };
    } catch {
      return { allowed: false, revision: "unavailable" };
    }
    return { allowed: false, revision: "unavailable" };
  };
  const track = (work: Promise<void>) => {
    pending.add(work);
    void work.finally(() => pending.delete(work)).catch(() => undefined);
  };
  const discard = async (value: Download) => {
    try {
      await value.discard();
    } catch {
      cleanupFailed = true;
      publish({ ...emptyUpdateState("failed"), error: "cleanup" });
    }
  };
  const reset = (phase: UpdateState["phase"] = "idle") => {
    active?.controller.abort();
    offer = null;
    const previous = downloaded;
    downloaded = null;
    publish(
      cleanupFailed
        ? { ...emptyUpdateState("failed"), error: "cleanup" }
        : emptyUpdateState(configuration ? phase : "unconfigured")
    );
    if (previous) {
      const reading = readingDownload;
      track(
        (async () => {
          await reading?.catch(() => undefined);
          await discard(previous);
        })()
      );
    }
  };
  const synchronize = () => {
    const current = access();
    const previous = lastAccess;
    lastAccess = current;
    if (
      configuration &&
      (!previous || current.allowed !== previous.allowed || current.revision !== previous.revision)
    )
      reset(current.allowed ? "idle" : "disabled");
    if (offer) {
      try {
        selectUpdateArtifact(offer.value.manifest, offer.value.target);
      } catch (error) {
        reset("failed");
        publish({ ...state, error: failure(error) });
      }
    }
    return current;
  };
  const guard = (job: Job) => {
    if (disposed || active !== job || job.controller.signal.aborted)
      throw new UpdateTransportError("UPDATE_CANCELLED");
    const current = access();
    if (!current.allowed) throw new UpdateTransportError("UPDATE_NETWORK_DISABLED");
    if (current.revision !== job.revision) throw new UpdateTransportError("UPDATE_CANCELLED");
  };
  const begin = (expectedOffer?: Offer) => {
    if (disposed) throw new UpdateServiceError("UPDATE_CLOSED");
    if (!configuration || !verifier) throw new UpdateServiceError("UPDATE_NOT_CONFIGURED");
    const current = synchronize();
    if (!current.allowed) throw new UpdateTransportError("UPDATE_NETWORK_DISABLED");
    if (expectedOffer && offer !== expectedOffer) throw new UpdateServiceError("UPDATE_CHANGED");
    if (cleanupFailed) throw new UpdateDownloadError("UPDATE_CLEANUP_FAILED");
    if (active || pending.size) throw new UpdateServiceError("UPDATE_BUSY");
    const job = { controller: new AbortController(), revision: current.revision };
    active = job;
    return job;
  };
  const transport = (source: UpdateSource, job: Job) =>
    createUpdateTransport({
      source,
      retryAtByProvider,
      fetchImpl: configuration!.fetchImpl,
      ensureAllowed: () => guard(job)
    });
  const launch = (job: Job, action: () => Promise<void>) => {
    const work = Promise.resolve()
      .then(() => {
        guard(job);
        configuration?.verifyRuntime?.();
        return action();
      })
      .catch((error: unknown) => {
        if (error instanceof UpdateDownloadError && error.code === "UPDATE_CLEANUP_FAILED") {
          cleanupFailed = true;
          publish({ ...emptyUpdateState("failed"), error: "cleanup" });
          return;
        }
        if (active !== job || job.controller.signal.aborted) return;
        const current = synchronize();
        if (!current.allowed || job.controller.signal.aborted) return;
        offer = null;
        if (error instanceof UpdateRateLimitError) {
          publish({
            ...emptyUpdateState("failed"),
            error: "rateLimited",
            source: error.provider,
            retryAt: new Date(error.retryAt).toISOString()
          });
          return;
        }
        publish({ ...emptyUpdateState("failed"), error: failure(error) });
      })
      .finally(() => {
        if (active === job) active = null;
        job.controller.abort();
      });
    track(work);
  };
  const getState = () => {
    if (!disposed) synchronize();
    return state;
  };
  const waitForIdle = async () => {
    while (pending.size) await Promise.all([...pending]);
    if (cleanupFailed) throw new UpdateDownloadError("UPDATE_CLEANUP_FAILED");
  };

  return {
    getState,
    reset,
    waitForIdle,
    startCheck(preferred: UpdateSettings["source"] = "auto") {
      getState();
      if (active && !active.controller.signal.aborted && state.phase === "checking") return state;
      if (downloaded) return state;
      const selected =
        preferred === "auto"
          ? configuration?.primary
          : [configuration?.primary, configuration?.mirror].find((source) => source?.provider === preferred);
      if (!selected) throw new UpdateServiceError("UPDATE_NOT_CONFIGURED");
      const job = begin();
      offer = null;
      publish(emptyUpdateState("checking"));
      launch(job, async () => {
        const find = (source: UpdateSource) =>
          discoverUpdate({
            transport: transport(source, job),
            target: configuration!.target,
            verifyManifest: verifier!,
            signal: job.controller.signal
          });
        let source = selected;
        let result: Awaited<ReturnType<typeof find>>;
        try {
          result = await find(source);
        } catch (error) {
          guard(job);
          if (preferred !== "auto" || !configuration!.mirror || !mayUseUpdateMirror(error)) throw error;
          source = configuration!.mirror;
          result = await find(source);
        }
        guard(job);
        configuration!.verifyRuntime?.();
        if (result.offer) {
          offer = { value: result.offer, source };
          const { format } = result.offer.target;
          publish({
            ...emptyUpdateState("available"),
            ...(format === "flatpak" || format === "tar" ? { manualDownload: format } : {}),
            offerId: randomUUID(),
            version: result.offer.manifest.version,
            source: source.provider,
            totalBytes: result.offer.artifact.size,
            checkedAt: new Date().toISOString(),
            searchComplete: result.complete
          });
        } else
          publish({
            ...emptyUpdateState("current"),
            checkedAt: new Date().toISOString(),
            searchComplete: true
          });
      });
      return state;
    },
    startDownload(offerId: string) {
      getState();
      if (offerId !== state.offerId || !offer) throw new UpdateServiceError("UPDATE_CHANGED");
      if (
        downloaded ||
        (active &&
          !active.controller.signal.aborted &&
          ["openingBrowser", "downloading", "verifying", "savingArchive"].includes(state.phase))
      )
        return state;
      const selected = offer;
      const job = begin(selected);
      if (selected.value.target.format === "flatpak") {
        publish({ ...state, phase: "openingBrowser" });
        launch(job, async () => {
          guard(job);
          const opened = await openFlatpak(selected, options.openFlatpakDownload, job.controller.signal);
          guard(job);
          offer = null;
          publish({
            ...emptyUpdateState(opened ? "browserOpened" : "failed"),
            checkedAt: state.checkedAt,
            error: opened ? null : "browser"
          });
        });
        return state;
      }
      publish({ ...state, phase: "downloading", receivedBytes: 0, error: null });
      launch(job, async () => {
        const result = await downloadUpdate({
          transport: transport(selected.source, job),
          manifest: selected.value.manifest,
          target: selected.value.target,
          stagingDirectory: configuration!.stagingDirectory,
          stagingGuard: configuration!.stagingGuard,
          signal: job.controller.signal,
          onProgress: ({ receivedBytes, totalBytes }) => {
            guard(job);
            publish({ ...state, receivedBytes, totalBytes });
          },
          onVerifying: () => {
            guard(job);
            configuration!.verifyRuntime?.();
            publish({ ...state, phase: "verifying" });
          }
        });
        try {
          guard(job);
          configuration!.verifyRuntime?.();
        } catch (error) {
          await discard(result);
          throw error;
        }
        if (selected.value.target.format === "tar") {
          let saved = false;
          try {
            const { signal } = job.controller;
            const verify = () => {
              guard(job);
              configuration!.verifyRuntime?.();
              if (selectUpdateArtifact(selected.value.manifest, selected.value.target) !== result.artifact)
                throw new UpdateVerificationError("UPDATE_ARTIFACT_INVALID");
            };
            publish({ ...state, phase: "savingArchive" });
            saved = await saveUpdateArchive(result, options.pickUpdateArchive, signal, verify);
          } finally {
            await result.discard();
          }
          guard(job);
          offer = null;
          publish({ ...emptyUpdateState(saved ? "archiveSaved" : "cancelled"), checkedAt: state.checkedAt });
          return;
        }
        downloaded = result;
        publish({ ...state, phase: "downloaded" });
      });
      return state;
    },
    handoff(
      offerId: string,
      prepare: (source: UpdateInstallSource, signal: AbortSignal) => Promise<void>
    ): Promise<OwnedUpdateDownload> {
      getState();
      if (typeof prepare !== "function") throw new UpdateServiceError("UPDATE_NOT_CONFIGURED");
      if (offerId !== state.offerId || !offer || !downloaded || state.phase !== "downloaded")
        throw new UpdateServiceError("UPDATE_CHANGED");
      const selected = offer.value;
      const file = downloaded;
      const job = begin();
      const source: UpdateInstallSource = Object.freeze({
        filename: file.filename,
        version: selected.manifest.version,
        target: selected.target,
        artifact: selected.artifact,
        envelope: selected.envelope
      });
      const verify = async (signal?: AbortSignal) => {
        configuration!.verifyRuntime?.();
        const manifest = verifier!(selected.envelope());
        const artifact = selectUpdateArtifact(manifest, selected.target);
        if (
          manifest.version !== selected.manifest.version ||
          !artifact ||
          JSON.stringify(artifact) !== JSON.stringify(file.artifact)
        )
          throw new UpdateVerificationError("UPDATE_ARTIFACT_INVALID");
        await file.verify(signal);
        configuration!.verifyRuntime?.();
        selectUpdateArtifact(manifest, selected.target);
      };
      const work = Promise.resolve().then(async () => {
        guard(job);
        await verify(job.controller.signal);
        guard(job);
        await prepare(source, job.controller.signal);
        guard(job);
        await verify(job.controller.signal);
        guard(job);
        if (downloaded !== file) throw new UpdateServiceError("UPDATE_CHANGED");
        downloaded = null;
        offer = null;
        publish(emptyUpdateState("idle"));
        return Object.freeze({ ...source, verify: () => verify(), discard: file.discard });
      });
      readingDownload = work;
      track(
        work.then(
          () => undefined,
          () => undefined
        )
      );
      return work
        .catch((error: unknown) => {
          const cancelled = job.controller.signal.aborted;
          if (
            !cancelled &&
            active === job &&
            downloaded === file &&
            (error instanceof UpdateDownloadError || error instanceof UpdateVerificationError)
          ) {
            reset("failed");
            publish({ ...state, error: failure(error) });
          }
          if (cancelled) throw new UpdateTransportError("UPDATE_CANCELLED");
          throw error;
        })
        .finally(() => {
          if (readingDownload === work) readingDownload = undefined;
          if (active === job) active = null;
          job.controller.abort();
        });
    },
    cancel() {
      reset("cancelled");
      return state;
    },
    dispose() {
      if (closing) return closing;
      disposed = true;
      reset("disabled");
      closing = (async () => {
        try {
          await waitForIdle();
        } finally {
          await configuration?.dispose?.();
        }
      })();
      return closing;
    }
  };
}

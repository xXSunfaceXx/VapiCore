import semver from "semver";
import { z } from "zod";
import {
  updateTargetSchema,
  updateVersionSchema,
  type UpdateTarget
} from "../../shared/application/update-contract";
import { UPDATE_RELEASE_PAGE_SIZE, UpdateTransportError, type UpdateTransport } from "./update-transport";
import type { createUpdateVerifier } from "./update-verification";

export const UPDATE_SEARCH_TIMEOUT_MS = 120_000;
const githubPageSchema = z
  .array(
    z.object({
      tag_name: z.string().max(200),
      draft: z.boolean(),
      prerelease: z.boolean()
    })
  )
  .max(UPDATE_RELEASE_PAGE_SIZE);

const gitlabPageSchema = z
  .array(
    z
      .object({
        tag_name: z.string().max(200),
        released_at: z.iso.datetime({ offset: true }),
        upcoming_release: z.boolean().optional()
      })
      .transform((release) => ({
        tag_name: release.tag_name,
        draft: release.upcoming_release === true || Date.parse(release.released_at) > Date.now(),
        prerelease: false
      }))
  )
  .max(UPDATE_RELEASE_PAGE_SIZE);

export class UpdateDiscoveryError extends Error {
  constructor(readonly code: "UPDATE_RELEASES_INVALID" | "UPDATE_DISCOVERY_LIMIT") {
    super(code);
  }
}
export type UpdateOffer = NonNullable<Awaited<ReturnType<UpdateTransport["checkRelease"]>>>;

export async function discoverUpdate(options: {
  transport: UpdateTransport;
  target: UpdateTarget;
  verifyManifest: ReturnType<typeof createUpdateVerifier>;
  signal: AbortSignal;
}): Promise<Readonly<{ offer: UpdateOffer | null; complete: boolean }>> {
  const { transport, verifyManifest } = options;
  const parsedTarget = updateTargetSchema.safeParse(options.target);
  if (!parsedTarget.success) throw new UpdateDiscoveryError("UPDATE_RELEASES_INVALID");
  const target = Object.freeze(parsedTarget.data);
  transport.assertAllowed(options.signal);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  let expired = false;
  const timer = setTimeout(() => {
    expired = true;
    controller.abort();
  }, UPDATE_SEARCH_TIMEOUT_MS);
  options.signal.addEventListener("abort", cancel, { once: true });
  let complete = false;
  try {
    const candidates = new Set<string>();
    for (let page = 1; page <= 5; page += 1) {
      const { bytes, singlePageTotal } = await transport.readReleasePage(page, controller.signal);
      transport.assertAllowed(controller.signal);
      let releases: z.infer<typeof githubPageSchema>;
      try {
        const pageSchema = transport.provider === "github" ? githubPageSchema : gitlabPageSchema;
        releases = pageSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
      } catch {
        throw new UpdateDiscoveryError("UPDATE_RELEASES_INVALID");
      }
      for (const release of releases) {
        if (release.draft || !release.tag_name.startsWith("v")) continue;
        const parsed = updateVersionSchema.safeParse(release.tag_name.slice(1));
        if (!parsed.success || !semver.gt(parsed.data, target.currentVersion)) continue;
        if (target.channel === "stable" && (release.prerelease || semver.prerelease(parsed.data))) continue;
        candidates.add(parsed.data);
      }
      if (!releases.length || releases.length === singlePageTotal) {
        complete = true;
        break;
      }
    }
    const versions = [...candidates].sort(
      (left, right) => semver.rcompare(left, right) || (left < right ? -1 : left > right ? 1 : 0)
    );
    for (const version of versions.slice(0, 5)) {
      transport.assertAllowed(controller.signal);
      const offer = await transport.checkRelease(version, target, verifyManifest, controller.signal);
      transport.assertAllowed(controller.signal);
      if (offer) return Object.freeze({ offer, complete });
    }
    if (!complete || versions.length > 5) throw new UpdateDiscoveryError("UPDATE_DISCOVERY_LIMIT");
    return Object.freeze({ offer: null, complete: true });
  } catch (error) {
    if (expired) throw new UpdateTransportError("UPDATE_TIMEOUT");
    throw error;
  } finally {
    clearTimeout(timer);
    options.signal.removeEventListener("abort", cancel);
    controller.abort();
  }
}

export const mayUseUpdateMirror = (error: unknown) =>
  error instanceof UpdateTransportError &&
  (error.code === "UPDATE_TIMEOUT" ||
    error.code === "UPDATE_TRANSPORT_FAILED" ||
    (error.code === "UPDATE_HTTP_FAILED" &&
      (error.status === 408 ||
        error.status === 429 ||
        (error.status !== undefined && error.status >= 500 && error.status <= 599))));

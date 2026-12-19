import { z } from "zod";
import { updateVersionSchema } from "./update-contract";

import { updateProviderSchema } from "./update-settings-contract";

export const updateStateSchema = z
  .strictObject({
    phase: z.enum([
      "unconfigured",
      "disabled",
      "idle",
      "checking",
      "current",
      "available",
      "openingBrowser",
      "browserOpened",
      "downloading",
      "verifying",
      "savingArchive",
      "archiveSaved",
      "downloaded",
      "cancelled",
      "failed"
    ]),
    manualDownload: z.enum(["flatpak", "tar"]).optional(),
    offerId: z.uuid().nullable(),
    version: updateVersionSchema.nullable(),
    source: updateProviderSchema.nullable(),
    receivedBytes: z
      .number()
      .int()
      .nonnegative()
      .max(8 * 1024 ** 3),
    totalBytes: z
      .number()
      .int()
      .positive()
      .max(8 * 1024 ** 3)
      .nullable(),
    checkedAt: z.iso.datetime().nullable(),
    retryAt: z.iso.datetime().optional(),
    searchComplete: z.boolean().nullable(),
    error: z
      .enum([
        "network",
        "timeout",
        "http",
        "rateLimited",
        "metadata",
        "integrity",
        "clock",
        "storage",
        "cleanup",
        "incomplete",
        "configuration",
        "browser",
        "internal"
      ])
      .nullable()
  })
  .refine(
    (state) =>
      (state.error === "rateLimited"
        ? state.phase === "failed" &&
          state.source !== null &&
          state.retryAt !== undefined &&
          state.offerId === null
        : state.retryAt === undefined) &&
      (!state.manualDownload || state.offerId !== null) &&
      (state.manualDownload !== "flatpak" ||
        (state.receivedBytes === 0 && ["available", "openingBrowser"].includes(state.phase))) &&
      (state.manualDownload !== "tar" ||
        ["available", "downloading", "verifying", "savingArchive"].includes(state.phase)) &&
      (state.phase !== "openingBrowser" || state.manualDownload === "flatpak") &&
      (state.phase !== "savingArchive" || state.manualDownload === "tar") &&
      (!["browserOpened", "archiveSaved"].includes(state.phase) ||
        (state.offerId === null && state.totalBytes === null)) &&
      (state.totalBytes === null ? state.receivedBytes === 0 : state.receivedBytes <= state.totalBytes) &&
      (state.offerId === null
        ? state.version === null
        : state.version !== null && state.source !== null && state.totalBytes !== null)
  );
export type UpdateState = Readonly<z.infer<typeof updateStateSchema>>;
export const updateRunning = (state: UpdateState | null) =>
  Boolean(
    state && ["checking", "openingBrowser", "downloading", "verifying", "savingArchive"].includes(state.phase)
  );

export const emptyUpdateState = (phase: UpdateState["phase"]): UpdateState =>
  Object.freeze({
    phase,
    offerId: null,
    version: null,
    source: null,
    receivedBytes: 0,
    totalBytes: null,
    checkedAt: null,
    searchComplete: null,
    error: null
  });
export const updateDownloadRequestSchema = z.strictObject({ offerId: z.uuid() });

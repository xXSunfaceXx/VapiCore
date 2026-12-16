import fs from "node:fs";
import path from "node:path";
import { captureUpdatePath, readUpdateRelease } from "./update-release";
import { resolveRuntimeUpdateTarget, type UpdateRuntimeInput } from "./update-runtime";
import { verifyPortableExecutable } from "./portable-executable";
import { UpdateInstallationError } from "./update-installation";
import { UpdateTransportError } from "./update-transport";
import {
  appImageCompletionFile,
  appImageWorkDirectory,
  captureInstallFile,
  checkUpdateAbort,
  hashInstallFile,
  syncInstallFile,
  syncUpdateDirectory,
  watchInstallParents,
  writeInstallReceipt
} from "./update-install-files";
import {
  appImageMaximumSize,
  appImagePhaseSchema,
  appImageRecoveryError,
  appImageWorkspaceFiles,
  completedAppImageSchema,
  listAppImageWorkspace,
  preparedAppImageSchema,
  readAppImageReceipt,
  verifyAppImageReceipt
} from "./update-appimage-receipt";

type Outcome = "confirmed" | "discarded";
export type AppImageRecoveryState = Readonly<
  | { phase: "none" }
  | {
      phase: "previous-active" | "updated-unconfirmed" | "cleanup-pending";
      active: "previous" | "next";
      fromVersion: string;
      toVersion: string;
      outcome?: Outcome;
    }
>;
type RecoveryPorts = {
  withExclusiveProgram: (
    filename: string,
    operation: (verifyLease: () => void) => Promise<void>
  ) => Promise<void>;
  isReady: () => Promise<boolean>;
};
const exists = (filename: string) => Boolean(fs.lstatSync(filename, { throwIfNoEntry: false }));

async function inspectRecovery(input: UpdateRuntimeInput, signal?: AbortSignal) {
  checkUpdateAbort(signal);
  const release = readUpdateRelease(input.resourcesDirectory);
  if (!release) throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
  const runtime = resolveRuntimeUpdateTarget(input, release);
  if (!["appimage", "portable-zip"].includes(runtime.target.format))
    throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
  const filename = fs.realpathSync(input.environment.APPIMAGE!);
  const directory = appImageWorkDirectory(filename);
  const completionFile = appImageCompletionFile(filename);
  const verifyParents = watchInstallParents(path.dirname(filename));
  let workspace = exists(directory) ? captureUpdatePath(directory, "directory") : null;
  if (workspace && workspace.filename !== directory) throw appImageRecoveryError();
  const completed = exists(completionFile)
    ? readAppImageReceipt(completionFile, completedAppImageSchema)
    : null;
  let completion = completed?.file ?? null;
  if (!workspace && !completed) {
    runtime.verify();
    verifyParents();
    checkUpdateAbort(signal);
    return { filename, state: Object.freeze({ phase: "none" as const }) };
  }
  const files = new Map<string, ReturnType<typeof captureInstallFile>>();
  if (workspace) {
    const names = await listAppImageWorkspace(directory);
    for (const name of names) files.set(name, captureInstallFile(path.join(directory, name)));
  }
  const preparedFile = files.get("prepared.json");
  const prepared = preparedFile ? readAppImageReceipt(preparedFile.filename, preparedAppImageSchema) : null;
  const receipt = prepared?.value ?? completed?.value.prepared;
  if (
    !receipt ||
    (completed && prepared && JSON.stringify(completed.value.prepared) !== JSON.stringify(prepared.value))
  )
    throw appImageRecoveryError();
  verifyAppImageReceipt(receipt, filename, runtime.target, release);
  const current = await hashInstallFile(filename, appImageMaximumSize, signal);
  if (current.stat.mode & 0o7000) throw appImageRecoveryError();
  await fs.promises.access(filename, fs.constants.R_OK | fs.constants.X_OK);
  const active = runtime.target.currentVersion === receipt.toVersion ? "next" : "previous";
  const expected = receipt[active];
  if (current.sha256 !== expected.sha256 || current.stat.size !== expected.size)
    throw appImageRecoveryError();
  if (completed && completed.value.outcome !== (active === "next" ? "confirmed" : "discarded"))
    throw appImageRecoveryError();
  if (!completed && !files.has("previous.AppImage")) throw appImageRecoveryError();
  for (const [name, file] of files) {
    if (name.endsWith(".AppImage")) {
      const expectedFile = name === "candidate.AppImage" ? receipt.next : receipt.previous;
      const hash = await hashInstallFile(file.filename, expectedFile.size, signal);
      if (
        hash.stat.size !== expectedFile.size ||
        hash.sha256 !== expectedFile.sha256 ||
        hash.stat.mode & 0o7000
      )
        throw appImageRecoveryError();
      verifyPortableExecutable(file.filename, `linux-${runtime.target.arch}`);
    } else if (name !== "prepared.json") {
      const phase = readAppImageReceipt(file.filename, appImagePhaseSchema).value;
      if (phase.phase + ".json" !== name || (phase.phase === "rolled-back" && active === "next"))
        throw appImageRecoveryError();
    }
    file.verify();
  }
  const verify = (allowNewCompletion = false) => {
    checkUpdateAbort(signal);
    runtime.verify();
    verifyParents();
    current.verify();
    if (workspace) workspace.verify();
    else if (exists(directory)) throw appImageRecoveryError();
    for (const name of appImageWorkspaceFiles) {
      const file = files.get(name);
      if (file) file.verify();
      else if (exists(path.join(directory, name))) throw appImageRecoveryError();
    }
    if (completion) completion.verify();
    else if (!allowNewCompletion && exists(completionFile)) throw appImageRecoveryError();
  };
  const verifyInventory = async () => {
    verify();
    if (workspace) {
      const names = await listAppImageWorkspace(directory);
      if (names.size !== files.size || [...names].some((name) => !files.has(name)))
        throw appImageRecoveryError();
    }
    verify();
  };
  await verifyInventory();
  const state: AppImageRecoveryState = Object.freeze({
    phase: completed ? "cleanup-pending" : active === "next" ? "updated-unconfirmed" : "previous-active",
    active,
    fromVersion: receipt.fromVersion,
    toVersion: receipt.toVersion,
    ...(completed ? { outcome: completed.value.outcome } : {})
  });
  return {
    filename,
    state,
    verify,
    async finish(outcome: Outcome, ready: () => Promise<void>, verifyLease: () => void) {
      if (outcome !== (active === "next" ? "confirmed" : "discarded"))
        throw new UpdateInstallationError("UPDATE_INSTALL_BLOCKED");
      const guard = (allowNewCompletion = false) => {
        verifyLease();
        verify(allowNewCompletion);
      };
      await ready();
      guard();
      await verifyInventory();
      guard();
      if (!completion) {
        completion = await writeInstallReceipt(
          completionFile,
          {
            schemaVersion: 1,
            application: "VapiCore",
            kind: "appimage-completion",
            outcome,
            prepared: receipt
          },
          () => guard(true)
        );
      }
      guard();
      await syncInstallFile(completion);
      guard();
      await syncUpdateDirectory(path.dirname(filename));
      for (const name of appImageWorkspaceFiles) {
        const file = files.get(name);
        if (!file) continue;
        await ready();
        guard();
        await verifyInventory();
        guard();
        await fs.promises.unlink(file.filename);
        files.delete(name);
        guard();
        await syncUpdateDirectory(directory);
      }
      await ready();
      guard();
      await verifyInventory();
      guard();
      if (workspace) {
        await fs.promises.rmdir(directory);
        workspace = null;
      }
      guard();
      await syncUpdateDirectory(path.dirname(filename));
      await ready();
      guard();
      await fs.promises.unlink(completionFile);
      completion = null;
      guard();
      await syncUpdateDirectory(path.dirname(filename));
    }
  };
}

export function createAppImageRecovery(options: { input: UpdateRuntimeInput } & RecoveryPorts) {
  const input = Object.freeze({
    ...options.input,
    environment: Object.freeze({ ...options.input.environment })
  });
  const { withExclusiveProgram, isReady } = options;
  if (
    process.platform !== "linux" ||
    input.platform !== "linux" ||
    typeof withExclusiveProgram !== "function" ||
    typeof isReady !== "function"
  )
    throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
  let busy = false;
  const safely = async <T>(operation: () => Promise<T>) => {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof UpdateInstallationError || error instanceof UpdateTransportError) throw error;
      throw appImageRecoveryError();
    }
  };
  const finish = (outcome: Outcome, signal?: AbortSignal) =>
    safely(async () => {
      if (busy) throw new UpdateInstallationError("UPDATE_INSTALL_BUSY");
      busy = true;
      try {
        const initial = await inspectRecovery(input, signal);
        if (initial.state.phase === "none") return Object.freeze({ outcome: "nothing-to-do" as const });
        let pending: Promise<void> | undefined;
        let holding = true;
        let failure: unknown;
        let portFailed = false;
        let invalidPortCall = false;
        try {
          await withExclusiveProgram(initial.filename, (verifyLease) => {
            if (pending || !holding || typeof verifyLease !== "function") {
              invalidPortCall = true;
              throw new UpdateInstallationError("UPDATE_INSTALL_BUSY");
            }
            const guard = () => {
              if (!holding) throw new UpdateInstallationError("UPDATE_INSTALL_BLOCKED");
              verifyLease();
              checkUpdateAbort(signal);
            };
            const ready = async () => {
              guard();
              if ((await isReady()) !== true) throw new UpdateInstallationError("UPDATE_INSTALL_BLOCKED");
              guard();
            };
            pending = (async () => {
              await ready();
              initial.verify?.();
              const snapshot = await inspectRecovery(input, signal);
              guard();
              if (snapshot.filename !== initial.filename || !snapshot.finish) throw appImageRecoveryError();
              await snapshot.finish(outcome, ready, guard);
            })();
            void pending.catch(() => undefined);
            return pending;
          });
        } catch (error) {
          portFailed = true;
          failure = error;
        } finally {
          holding = false;
        }
        if (pending) await pending;
        if (portFailed) throw failure;
        if (!pending || invalidPortCall) throw new UpdateInstallationError("UPDATE_INSTALL_BLOCKED");
        return Object.freeze({ outcome });
      } finally {
        busy = false;
      }
    });
  return Object.freeze({
    inspect: (signal?: AbortSignal): Promise<AppImageRecoveryState> =>
      safely(async () => (await inspectRecovery(input, signal)).state),
    confirm: (signal?: AbortSignal) => finish("confirmed", signal),
    discard: (signal?: AbortSignal) => finish("discarded", signal)
  });
}

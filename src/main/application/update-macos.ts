import path from "node:path";
import { randomUUID } from "node:crypto";
import semver from "semver";
import { z } from "zod";
import { captureUpdatePath, readUpdateJson, readUpdateRelease } from "./update-release";
import { resolveRuntimeUpdateTarget } from "./update-runtime";
import {
  createUpdateVerifier,
  createUpdateReceiptVerifier,
  selectUpdateArtifact,
  verifyUpdateArtifact
} from "./update-verification";
import {
  UpdateInstallationError,
  type UpdateInstallSource,
  type UpdateInstallerPort
} from "./update-installation";
import { checkUpdateAbort, watchInstallParents } from "./update-install-files";
import {
  programFs as fs,
  copyProgramFile,
  programFile,
  removeProgramTree,
  unsafeProgram,
  verifyProgramFile
} from "./update-program-files";
import { updateProgramFileSchema, type UpdateProgramFile } from "./update-program-plan";
import { startUpdateHelper, type UpdateHelperProcess } from "./update-helper-process";
import {
  MAC_BUNDLE_FILES,
  MAC_UPDATE_HELPER,
  MAC_UPDATE_WORKSPACE,
  macUpdatePlanSchema
} from "./update-macos-plan";
import { createMacUpdateFeed } from "./update-macos-feed";
import type { UpdateMaintenance, UpdateMaintenanceOptions } from "./update-maintenance";

const recovery = () => new UpdateInstallationError("UPDATE_INSTALL_RECOVERY_REQUIRED");
const identity = (filename: string) => {
  const stat = fs.lstatSync(filename, { bigint: true });
  return { dev: String(stat.dev), ino: String(stat.ino) };
};
const phaseSchema = z.strictObject({
  schemaVersion: z.literal(1),
  token: z.uuid(),
  phase: z.enum(["activated", "installed", "failed"]),
  files: z.array(updateProgramFileSchema).length(4).optional()
});
const completionSchema = z.strictObject({
  plan: macUpdatePlanSchema,
  outcome: z.enum(["installed", "unused"]),
  files: z.array(updateProgramFileSchema).length(4)
});

export function createMacMaintenance(
  options: UpdateMaintenanceOptions & { startHelper?: typeof startUpdateHelper }
): UpdateMaintenance {
  if (process.platform !== "darwin" || options.input.platform !== "darwin")
    throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
  const input = { ...options.input, environment: Object.freeze({ ...options.input.environment }) };
  const directory = options.downloads.directory;
  const workspace = path.join(directory, MAC_UPDATE_WORKSPACE);
  const receipt = path.join(workspace, "prepared.json");
  const completion = path.join(directory, ".vapicore-macos-completion.json");
  const start = options.startHelper ?? startUpdateHelper;
  const context = () => {
    const release = readUpdateRelease(input.resourcesDirectory);
    if (!release) throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
    const runtime = resolveRuntimeUpdateTarget(input, release);
    if (
      runtime.target.platform !== "darwin" ||
      runtime.target.format !== "dmg" ||
      !release.build.macBuildNumber
    )
      throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
    const program = fs.realpathSync(path.resolve(input.resourcesDirectory, "../.."));
    if (input.executablePath !== path.join(program, "Contents/MacOS/VapiCore")) throw unsafeProgram();
    const data = fs.realpathSync(path.resolve(directory, "../../.."));
    const contains = (parent: string, child: string) => {
      const relative = path.relative(parent, child);
      return (
        relative === "" ||
        (!relative.startsWith(".." + path.sep) && relative !== ".." && !path.isAbsolute(relative))
      );
    };
    if (contains(program, data) || contains(data, program)) throw unsafeProgram();
    const parents = watchInstallParents(path.dirname(program));
    return {
      release,
      runtime,
      program,
      verify: () => {
        runtime.verify();
        parents();
      }
    };
  };
  const pending = async () => {
    if (
      !fs.lstatSync(workspace, { throwIfNoEntry: false }) &&
      !fs.lstatSync(completion, { throwIfNoEntry: false })
    )
      return false;
    context().verify();
    watchInstallParents(directory)();
    return true;
  };
  const write = async (name: string, value: unknown, parent = workspace) => {
    const bytes = Buffer.from(JSON.stringify(value));
    if (bytes.length > 262144) throw unsafeProgram();
    const handle = await fs.promises.open(path.join(parent, name), "wx", 0o600);
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    const directoryHandle = await fs.promises.open(parent, "r");
    try {
      await directoryHandle.sync();
    } finally {
      await directoryHandle.close();
    }
  };
  const prepare = async (source: UpdateInstallSource, signal: AbortSignal) => {
    checkUpdateAbort(signal);
    if (fs.lstatSync(completion, { throwIfNoEntry: false })) throw recovery();
    const current = context();
    if (
      JSON.stringify(source.target) !== JSON.stringify(current.runtime.target) ||
      path.dirname(source.filename) !== directory ||
      !/^\.vapicore-update-[a-f0-9-]{36}\.partial$/.test(path.basename(source.filename))
    )
      throw unsafeProgram();
    await options.downloads.stagingGuard?.verify();
    const signed = Buffer.from(source.envelope());
    const verifySource = async (abort?: AbortSignal) => {
      const manifest = createUpdateVerifier(current.release.keys)(signed);
      const artifact = selectUpdateArtifact(manifest, current.runtime.target);
      if (
        !artifact?.sparkleSignature ||
        !artifact.macBuildNumber ||
        artifact.macBuildNumber <= current.release.build.macBuildNumber! ||
        manifest.version !== source.version ||
        JSON.stringify(artifact) !== JSON.stringify(source.artifact)
      )
        throw unsafeProgram();
      await verifyUpdateArtifact(source.filename, artifact, abort);
      current.verify();
    };
    await verifySource(signal);
    const helperPath = path.join(current.program, MAC_UPDATE_HELPER);
    const helper = await programFile(helperPath, "helper", signal);
    const token = randomUUID();
    const parents = watchInstallParents(directory);
    parents();
    try {
      await fs.promises.mkdir(workspace, { mode: 0o700 });
    } catch (error) {
      throw new UpdateInstallationError(
        (error as NodeJS.ErrnoException).code === "EEXIST"
          ? "UPDATE_INSTALL_RECOVERY_REQUIRED"
          : "UPDATE_INSTALL_STORAGE_FAILED"
      );
    }
    const owned = captureUpdatePath(workspace, "directory");
    const files: UpdateProgramFile[] = [];
    let process: UpdateHelperProcess | undefined;
    let feed: Awaited<ReturnType<typeof createMacUpdateFeed>> | undefined;
    let requested = false,
      discarded = false;
    const verifyOwned = () => {
      parents();
      owned.verify();
    };
    const discard = async () => {
      if (discarded) return;
      if (requested) throw recovery();
      await process?.discard();
      await feed?.close();
      await removeProgramTree(workspace, files, verifyOwned);
      discarded = true;
    };
    try {
      const candidate = path.join(workspace, "candidate.dmg");
      const copied = await copyProgramFile(source.filename, candidate, signal);
      files.push(copied.value);
      if (copied.value.sha256 !== source.artifact.sha256 || copied.value.size !== source.artifact.size)
        throw unsafeProgram();
      const previous: UpdateProgramFile[] = [];
      for (const name of MAC_BUNDLE_FILES)
        previous.push((await programFile(path.join(current.program, name), name, signal)).value);
      feed = await createMacUpdateFeed({
        filename: candidate,
        artifact: copied.value,
        token,
        version: source.version,
        buildNumber: source.artifact.macBuildNumber!,
        signature: source.artifact.sparkleSignature!,
        verify: verifyOwned
      });
      const plan = macUpdatePlanSchema.parse({
        schemaVersion: 1,
        token,
        program: current.program,
        workspace,
        parentIdentity: identity(path.dirname(current.program)),
        source: { name: path.basename(source.filename), ...identity(source.filename) },
        target: current.runtime.target,
        version: source.version,
        buildNumber: source.artifact.macBuildNumber,
        currentBuildNumber: current.release.build.macBuildNumber,
        envelope: signed.toString("base64"),
        artifact: copied.value,
        helper: helper.value,
        previous,
        args: [...options.args],
        feedUrl: feed.url,
        signature: source.artifact.sparkleSignature,
        publicKey: current.release.keys[0]!.key.export({ format: "der", type: "spki" })
          .subarray(-32)
          .toString("base64")
      });
      await write("prepared.json", plan);
      const journal = await programFile(receipt);
      files.push(journal.value);
      const verify = async (abort?: AbortSignal) => {
        if (discarded || requested) throw recovery();
        checkUpdateAbort(abort);
        current.verify();
        verifyOwned();
        journal.verify();
        helper.verify();
        feed!.verify();
        await verifyProgramFile(candidate, plan.artifact, abort);
        await verifySource(abort);
        for (const file of previous)
          await verifyProgramFile(path.join(current.program, file.name), file, abort);
        process?.verify();
        verifyOwned();
        current.verify();
      };
      await verify(signal);
      process = await start(helperPath, plan, signal);
      await verify(signal);
      return {
        verify,
        discard,
        activate: async (
          download: Parameters<import("./update-installation").PreparedUpdateInstaller["activate"]>[0]
        ) => {
          if (
            download.filename !== source.filename ||
            download.version !== source.version ||
            !Buffer.from(download.envelope()).equals(signed)
          )
            throw unsafeProgram();
          await download.verify();
          await verify();
          try {
            await options.handoff();
          } catch (error) {
            await process!.discard();
            await feed!.close();
            throw error;
          }
          requested = true;
          try {
            await process!.commit();
          } finally {
            await feed!.close();
          }
        }
      };
    } catch (error) {
      await discard();
      throw error;
    }
  };
  const recover = async () => {
    if (!(await options.isReady())) throw new UpdateInstallationError("UPDATE_INSTALL_BLOCKED");
    if (!(await pending())) return;
    const current = context();
    const parents = watchInstallParents(directory);
    let document = fs.lstatSync(receipt, { throwIfNoEntry: false })
      ? readUpdateJson(receipt, 262144)
      : undefined;
    let completionDocument = fs.lstatSync(completion, { throwIfNoEntry: false })
      ? readUpdateJson(completion, 262144)
      : undefined;
    const complete = completionDocument ? completionSchema.parse(completionDocument.value) : undefined;
    const plan = macUpdatePlanSchema.parse(document?.value ?? complete?.plan);
    if (complete && JSON.stringify(complete.plan) !== JSON.stringify(plan)) throw recovery();
    let workspaceGuard = fs.lstatSync(workspace, { throwIfNoEntry: false })
      ? captureUpdatePath(workspace, "directory")
      : undefined;
    if (workspaceGuard && workspaceGuard.filename !== workspace) throw recovery();
    if (
      plan.program !== current.program ||
      plan.workspace !== workspace ||
      plan.target.arch !== current.runtime.target.arch ||
      plan.target.channel !== current.runtime.target.channel ||
      !semver.gt(plan.version, plan.target.currentVersion) ||
      JSON.stringify(identity(path.dirname(current.program))) !== JSON.stringify(plan.parentIdentity) ||
      JSON.stringify(plan.previous.map((file) => file.name)) !== JSON.stringify(MAC_BUNDLE_FILES)
    )
      throw recovery();
    const proof = Buffer.from(plan.envelope, "base64");
    if (proof.toString("base64") !== plan.envelope) throw recovery();
    const manifest = createUpdateReceiptVerifier(current.release.keys)(proof);
    const artifact = manifest.artifacts.find(
      (file) => file.platform === "darwin" && file.arch === plan.target.arch && file.format === "dmg"
    );
    if (
      !artifact ||
      manifest.version !== plan.version ||
      manifest.channel !== plan.target.channel ||
      artifact.sha256 !== plan.artifact.sha256 ||
      artifact.size !== plan.artifact.size ||
      artifact.sparkleSignature !== plan.signature ||
      artifact.macBuildNumber !== plan.buildNumber ||
      plan.buildNumber <= plan.currentBuildNumber
    )
      throw recovery();
    const helperPath = path.join(current.program, MAC_UPDATE_HELPER);
    const helper = await programFile(helperPath);
    const lock = await start(
      helperPath,
      { ...plan, helper: helper.value },
      new AbortController().signal,
      "guard"
    );
    try {
      const phaseFiles = new Map<string, ReturnType<typeof readUpdateJson>>();
      const readPhase = (name: string) => {
        const filename = path.join(workspace, name + ".json");
        if (!fs.lstatSync(filename, { throwIfNoEntry: false })) return undefined;
        const file = readUpdateJson(filename, 65536);
        const value = phaseSchema.parse(file.value);
        if (value.token !== plan.token || value.phase !== name) throw recovery();
        phaseFiles.set(name, file);
        return value;
      };
      const activated = readPhase("activated"),
        installed = readPhase("installed"),
        failed = readPhase("failed");
      const succeeded =
        current.runtime.target.currentVersion === plan.version &&
        current.release.build.macBuildNumber === plan.buildNumber &&
        Boolean((installed && activated) || complete?.outcome === "installed") &&
        !failed;
      const unused =
        current.runtime.target.currentVersion === plan.target.currentVersion &&
        current.release.build.macBuildNumber === plan.currentBuildNumber &&
        !activated &&
        !installed &&
        !failed &&
        (!complete || complete.outcome === "unused");
      if (!succeeded && !unused) throw recovery();
      const expected = succeeded ? (complete?.files ?? installed?.files) : plan.previous;
      if (!expected || JSON.stringify(expected.map((file) => file.name)) !== JSON.stringify(MAC_BUNDLE_FILES))
        throw recovery();
      const verify = () => {
        lock.verify();
        parents();
        current.verify();
        workspaceGuard?.verify();
        document?.verify();
        completionDocument?.verify();
        for (const file of phaseFiles.values()) file.verify();
      };
      for (const file of expected) await verifyProgramFile(path.join(current.program, file.name), file);
      verify();
      if (!(await options.isReady())) throw new UpdateInstallationError("UPDATE_INSTALL_BLOCKED");
      if (
        workspaceGuard &&
        fs
          .readdirSync(workspace)
          .some(
            (name) =>
              !["prepared.json", "candidate.dmg", "activated.json", "installed.json", "failed.json"].includes(
                name
              )
          )
      )
        throw recovery();
      if (!complete) {
        await write(
          path.basename(completion),
          {
            plan,
            outcome: succeeded ? "installed" : "unused",
            files: expected
          },
          directory
        );
        completionDocument = readUpdateJson(completion, 262144);
      }
      for (const filename of [
        path.join(workspace, "candidate.dmg"),
        path.join(directory, plan.source.name)
      ]) {
        if (!fs.lstatSync(filename, { throwIfNoEntry: false })) continue;
        if (path.dirname(filename) === directory) {
          const actual = identity(filename);
          if (actual.dev !== plan.source.dev || actual.ino !== plan.source.ino) throw recovery();
        }
        const file = await verifyProgramFile(filename, plan.artifact);
        verify();
        file.verify();
        await fs.promises.unlink(filename);
      }
      for (const name of ["activated", "installed", "failed"]) {
        if (phaseFiles.has(name)) {
          verify();
          await fs.promises.unlink(path.join(workspace, name + ".json"));
          phaseFiles.delete(name);
        }
      }
      verify();
      if (document) {
        await fs.promises.unlink(receipt);
        document = undefined;
      }
      verify();
      if (workspaceGuard) {
        await fs.promises.rmdir(workspace);
        workspaceGuard = undefined;
      }
      verify();
      await fs.promises.unlink(completion);
    } finally {
      await lock.discard();
    }
  };
  return {
    pending,
    recover,
    install: <Result>(operation: (installer: UpdateInstallerPort) => Promise<Result>) =>
      operation({ canShutdown: options.canShutdown, prepare })
  };
}

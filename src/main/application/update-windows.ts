import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import semver from "semver";
import { captureUpdatePath, readUpdateJson, readUpdateRelease } from "./update-release";
import { resolveRuntimeUpdateTarget, type UpdateRuntimeInput } from "./update-runtime";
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
import {
  windowsUpdatePlanSchema,
  WINDOWS_UPDATE_WORKSPACE,
  WINDOWS_UPDATE_HELPER,
  type WindowsUpdateFile
} from "./update-windows-plan";
import { startWindowsUpdateHelper, type WindowsUpdateProcess } from "./update-windows-process";
import { extractPortableUpdate } from "./update-portable-extract";
import { portableProgramFiles } from "./portable-package";
import type { UpdateStagingGuard } from "./update-download";

const recovery = () => new UpdateInstallationError("UPDATE_INSTALL_RECOVERY_REQUIRED");
const identity = (directory: string) => {
  const stat = fs.lstatSync(directory, { bigint: true });
  return { dev: String(stat.dev), ino: String(stat.ino) };
};
const matchIdentity = (directory: string, expected: { dev: string; ino: string }) => {
  const current = identity(directory);
  if (current.dev !== expected.dev || current.ino !== expected.ino) throw recovery();
};
const phaseSchema = z.strictObject({
  schemaVersion: z.literal(1),
  token: z.uuid(),
  phase: z.enum(["activated", "installed", "failed"])
});
const installationSchema = z.strictObject({
  schemaVersion: z.literal(1),
  protocol: z.literal("vapicore-nsis-v1"),
  scope: z.enum(["user", "machine"])
});

export function createWindowsMaintenance(options: {
  input: UpdateRuntimeInput;
  canShutdown: UpdateInstallerPort["canShutdown"];
  isReady: () => Promise<boolean>;
  handoff: () => Promise<void>;
  args: string[];
  downloads: { directory: string; stagingGuard?: UpdateStagingGuard };
  startHelper?: typeof startWindowsUpdateHelper;
}) {
  if (
    process.platform !== "win32" ||
    options.input.platform !== "win32" ||
    typeof options.canShutdown !== "function" ||
    typeof options.isReady !== "function" ||
    typeof options.handoff !== "function"
  )
    throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
  const input = { ...options.input, environment: Object.freeze({ ...options.input.environment }) };
  const directory = options.downloads.directory;
  const workspace = path.join(directory, WINDOWS_UPDATE_WORKSPACE);
  const receipt = path.join(workspace, "prepared.json");
  const start = options.startHelper ?? startWindowsUpdateHelper;
  const context = () => {
    const release = readUpdateRelease(input.resourcesDirectory);
    if (!release) throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
    const runtime = resolveRuntimeUpdateTarget(input, release);
    if (runtime.target.platform !== "win32" || !["nsis", "portable-zip"].includes(runtime.target.format))
      throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
    const program = fs.realpathSync.native(path.dirname(input.executablePath));
    if (path.basename(input.executablePath) !== "VapiCore.exe") throw unsafeProgram();
    const data = fs.realpathSync.native(path.resolve(directory, "../../.."));
    const contains = (parent: string, child: string) => {
      const relative = path.relative(parent, child);
      return (
        relative === "" ||
        (!relative.startsWith(".." + path.sep) && relative !== ".." && !path.isAbsolute(relative))
      );
    };
    if (contains(program, data) || contains(data, program)) throw unsafeProgram();
    let verifyInstallation = () => {};
    let scope: "user" | "machine" | null = null;
    if (runtime.target.format === "nsis") {
      const marker = readUpdateJson(path.join(input.resourcesDirectory, "vapicore-installation.json"), 1024);
      scope = installationSchema.parse(marker.value).scope;
      verifyInstallation = marker.verify;
    }
    const parents = watchInstallParents(path.dirname(program));
    const verify = () => {
      runtime.verify();
      parents();
      verifyInstallation();
    };
    verify();
    return { release, runtime, program, verify, scope };
  };
  const pending = async () => {
    if (!fs.lstatSync(workspace, { throwIfNoEntry: false })) return false;
    context().verify();
    watchInstallParents(workspace)();
    return true;
  };
  const prepare = async (source: UpdateInstallSource, signal: AbortSignal) => {
    checkUpdateAbort(signal);
    const current = context();
    if (JSON.stringify(source.target) !== JSON.stringify(current.runtime.target)) throw unsafeProgram();
    if (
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
        !artifact ||
        manifest.version !== source.version ||
        JSON.stringify(artifact) !== JSON.stringify(source.artifact)
      )
        throw unsafeProgram();
      await verifyUpdateArtifact(source.filename, artifact, abort);
      current.verify();
    };
    await verifySource(signal);
    const sourceIdentity = identity(source.filename);
    const helperSource = path.join(input.resourcesDirectory, WINDOWS_UPDATE_HELPER);
    const helperOriginal = await programFile(helperSource, "helper.exe", signal);
    if (helperOriginal.value.size < 64 || helperOriginal.value.size > 8 * 1024 * 1024) throw unsafeProgram();
    const token = randomUUID();
    const portable = source.target.format === "portable-zip";
    const stage = portable ? path.join(path.dirname(current.program), ".vapicore-stage-" + token) : null;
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
    let stageGuard: ReturnType<typeof captureUpdatePath> | undefined;
    let helperProcess: WindowsUpdateProcess | undefined;
    let requested = false,
      discarded = false;
    const files: WindowsUpdateFile[] = [];
    let next: WindowsUpdateFile[] = [];
    const verifyOwned = () => {
      parents();
      owned.verify();
      stageGuard?.verify();
    };
    const discard = async () => {
      if (discarded) return;
      if (requested) throw recovery();
      await helperProcess?.discard();
      verifyOwned();
      if (stage && stageGuard) {
        await removeProgramTree(path.join(stage, "next"), next, verifyOwned);
        verifyOwned();
        await fs.promises.rmdir(stage);
        stageGuard = undefined;
      }
      await removeProgramTree(workspace, files, verifyOwned);
      discarded = true;
    };
    try {
      const candidate = path.join(workspace, portable ? "candidate.zip" : "candidate.exe");
      const copied = await copyProgramFile(source.filename, candidate, signal);
      files.push(copied.value);
      if (copied.value.size !== source.artifact.size || copied.value.sha256 !== source.artifact.sha256)
        throw unsafeProgram();
      const helper = await copyProgramFile(helperSource, path.join(workspace, "helper.exe"), signal);
      files.push(helper.value);
      const previous: WindowsUpdateFile[] = [];
      if (stage) {
        await fs.promises.mkdir(stage, { mode: 0o700 });
        stageGuard = captureUpdatePath(stage, "directory");
        next = await extractPortableUpdate(
          candidate,
          path.join(stage, "next"),
          `win32-${source.target.arch}`,
          signal
        );
        const candidateRelease = readUpdateRelease(path.join(stage, "next", "resources"));
        if (
          !candidateRelease ||
          candidateRelease.build.version !== source.version ||
          candidateRelease.build.platform !== "win32" ||
          candidateRelease.build.arch !== source.target.arch ||
          candidateRelease.build.format !== "nsis"
        )
          throw unsafeProgram();
        createUpdateReceiptVerifier(candidateRelease.keys)(signed);
        for (const name of portableProgramFiles(current.program)) {
          verifyOwned();
          previous.push((await programFile(path.join(current.program, name), name, signal)).value);
        }
      } else {
        previous.push((await programFile(input.executablePath, "VapiCore.exe", signal)).value);
        previous.push(
          (
            await programFile(
              path.join(input.resourcesDirectory, "vapicore-installation.json"),
              "resources/vapicore-installation.json",
              signal
            )
          ).value
        );
      }
      const plan = windowsUpdatePlanSchema.parse({
        schemaVersion: 1,
        token,
        mode: portable ? "portable-zip" : "nsis",
        scope: current.scope,
        parentPid: process.pid,
        program: current.program,
        executable: fs.realpathSync.native(input.executablePath),
        workspace,
        stage,
        candidate,
        parentIdentity: identity(path.dirname(current.program)),
        stageIdentity: stage ? identity(stage) : null,
        source: { name: path.basename(source.filename), ...sourceIdentity },
        target: current.runtime.target,
        version: source.version,
        envelope: signed.toString("base64"),
        artifact: copied.value,
        helper: helper.value,
        previous,
        next,
        args: [...options.args]
      });
      const json = Buffer.from(JSON.stringify(plan));
      if (json.length > 16 * 1024 * 1024) throw unsafeProgram();
      const handle = await fs.promises.open(receipt, "wx", 0o600);
      try {
        await handle.writeFile(json);
        await handle.sync();
      } finally {
        await handle.close();
      }
      const journal = await programFile(receipt);
      files.push(journal.value);
      const verify = async (abort?: AbortSignal) => {
        if (discarded || requested) throw recovery();
        checkUpdateAbort(abort);
        current.verify();
        verifyOwned();
        journal.verify();
        helperOriginal.verify();
        await verifyProgramFile(candidate, plan.artifact, abort);
        await verifyProgramFile(path.join(workspace, "helper.exe"), plan.helper, abort);
        await verifySource(abort);
        if (
          stage &&
          (portableProgramFiles(current.program).length !== previous.length ||
            portableProgramFiles(path.join(stage, "next")).length !== next.length)
        )
          throw unsafeProgram();
        for (const file of previous)
          await verifyProgramFile(path.join(current.program, file.name), file, abort);
        if (stage)
          for (const file of next) await verifyProgramFile(path.join(stage, "next", file.name), file, abort);
        helperProcess?.verify();
        verifyOwned();
        current.verify();
      };
      await verify(signal);
      helperProcess = await start(path.join(workspace, "helper.exe"), plan, signal);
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
          requested = true;
          await options.handoff();
          await helperProcess!.commit();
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
    const parents = watchInstallParents(workspace);
    const document = readUpdateJson(receipt, 16 * 1024 * 1024);
    const plan = windowsUpdatePlanSchema.parse(document.value);
    if (
      plan.program !== current.program ||
      plan.executable !== fs.realpathSync.native(input.executablePath) ||
      plan.workspace !== workspace ||
      plan.candidate !== path.join(workspace, plan.mode === "nsis" ? "candidate.exe" : "candidate.zip") ||
      plan.stage !==
        (plan.mode === "portable-zip"
          ? path.join(path.dirname(current.program), ".vapicore-stage-" + plan.token)
          : null) ||
      plan.target.platform !== "win32" ||
      plan.target.arch !== current.runtime.target.arch ||
      plan.target.format !== current.runtime.target.format ||
      plan.mode !== current.runtime.target.format ||
      plan.scope !== current.scope ||
      plan.target.channel !== current.runtime.target.channel ||
      !semver.gt(plan.version, plan.target.currentVersion)
    )
      throw recovery();
    const recoveryHelper = path.join(input.resourcesDirectory, WINDOWS_UPDATE_HELPER);
    const helperFile = await programFile(recoveryHelper);
    const lock = await start(
      recoveryHelper,
      { ...plan, parentPid: process.pid, helper: helperFile.value },
      new AbortController().signal,
      "guard"
    );
    try {
      lock.verify();
      document.verify();
      const proof = Buffer.from(plan.envelope, "base64");
      if (proof.toString("base64") !== plan.envelope) throw recovery();
      const manifest = createUpdateReceiptVerifier(current.release.keys)(proof);
      const artifact = manifest.artifacts.find(
        (value) => value.platform === "win32" && value.arch === plan.target.arch && value.format === plan.mode
      );
      if (
        !artifact ||
        manifest.version !== plan.version ||
        manifest.channel !== plan.target.channel ||
        artifact.sha256 !== plan.artifact.sha256 ||
        artifact.size !== plan.artifact.size
      )
        throw recovery();
      matchIdentity(path.dirname(current.program), plan.parentIdentity);
      const phase = (name: string) => {
        const filename = path.join(workspace, name + ".json");
        if (!fs.lstatSync(filename, { throwIfNoEntry: false })) return null;
        const file = readUpdateJson(filename, 1024);
        const value = phaseSchema.parse(file.value);
        if (value.token !== plan.token || value.phase !== name) throw recovery();
        return file;
      };
      const activated = phase("activated"),
        installed = phase("installed"),
        failed = phase("failed");
      const succeeded =
        current.runtime.target.currentVersion === plan.version && Boolean(installed) && !failed;
      const unused =
        current.runtime.target.currentVersion === plan.target.currentVersion &&
        !activated &&
        !installed &&
        !failed;
      if (!succeeded && !unused) throw recovery();
      const phaseFiles = new Map(
        [
          ["activated", activated],
          ["installed", installed]
        ].filter((entry): entry is [string, NonNullable<typeof activated>] => Boolean(entry[1]))
      );
      const verify = () => {
        lock.verify();
        parents();
        current.verify();
        document.verify();
        for (const file of phaseFiles.values()) file.verify();
      };
      const tree = succeeded ? plan.next : plan.previous;
      if (plan.mode === "portable-zip") {
        if (portableProgramFiles(current.program).length !== tree.length) throw recovery();
        for (const file of tree) await verifyProgramFile(path.join(current.program, file.name), file);
      }
      if (!(await options.isReady())) throw new UpdateInstallationError("UPDATE_INSTALL_BLOCKED");
      const allowed = new Set([
        "prepared.json",
        "helper.exe",
        path.basename(plan.candidate),
        "activated.json",
        "installed.json",
        "failed.json"
      ]);
      if (fs.readdirSync(workspace).some((name) => !allowed.has(name))) throw recovery();
      if (plan.stage && fs.lstatSync(plan.stage, { throwIfNoEntry: false })) {
        if (!plan.stageIdentity) throw recovery();
        matchIdentity(plan.stage, plan.stageIdentity);
        const stageName = succeeded ? "previous" : "next";
        if (fs.readdirSync(plan.stage).some((name) => name !== stageName)) throw recovery();
        await removeProgramTree(
          path.join(plan.stage, stageName),
          succeeded ? plan.previous : plan.next,
          verify
        );
        verify();
        await fs.promises.rmdir(plan.stage);
      }
      for (const [filename, expected] of [
        [plan.candidate, plan.artifact],
        [path.join(workspace, "helper.exe"), plan.helper]
      ] as const) {
        if (fs.lstatSync(filename, { throwIfNoEntry: false })) {
          const file = await verifyProgramFile(filename, expected);
          verify();
          file.verify();
          await fs.promises.unlink(filename);
        }
      }
      const source = path.join(directory, plan.source.name);
      if (fs.lstatSync(source, { throwIfNoEntry: false })) {
        matchIdentity(source, plan.source);
        const file = await verifyProgramFile(source, plan.artifact);
        verify();
        file.verify();
        await fs.promises.unlink(source);
      }
      for (const name of ["activated", "installed", "failed"]) {
        const file = phase(name);
        if (file) {
          verify();
          file.verify();
          await fs.promises.unlink(path.join(workspace, name + ".json"));
          phaseFiles.delete(name);
        }
      }
      parents();
      current.verify();
      document.verify();
      await fs.promises.unlink(receipt);
      parents();
      await fs.promises.rmdir(workspace);
    } finally {
      await lock.discard();
    }
  };
  return {
    pending,
    recover,
    install: <T>(operation: (installer: UpdateInstallerPort) => Promise<T>) =>
      operation({ canShutdown: options.canShutdown, prepare })
  };
}

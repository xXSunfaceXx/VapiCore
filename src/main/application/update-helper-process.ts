import { spawn } from "node:child_process";
import path from "node:path";
import { z } from "zod";
import { UpdateInstallationError } from "./update-installation";
import { verifyProgramFile } from "./update-program-files";
import type { UpdateProgramFile } from "./update-program-plan";

export type UpdateHelperProcess = {
  verify: () => void;
  commit: () => Promise<void>;
  discard: () => Promise<void>;
};
export async function startUpdateHelper(
  filename: string,
  plan: { token: string; helper: UpdateProgramFile },
  signal: AbortSignal,
  operation: "install" | "guard" = "install"
): Promise<UpdateHelperProcess> {
  const helper = await verifyProgramFile(filename, plan.helper, signal);
  helper.verify();
  const child = spawn(filename, [], {
    cwd: path.dirname(filename),
    detached: true,
    windowsHide: true,
    shell: false,
    stdio: ["pipe", "pipe", "ignore"]
  });
  let exited = false,
    committed = false,
    buffer = "";
  let phase: "ready" | "committed" | "failed" | undefined;
  let notify: (() => void) | undefined;
  const finished = new Promise<void>((resolve) =>
    child.once("close", () => {
      exited = true;
      notify?.();
      resolve();
    })
  );
  child.on("error", () => {
    phase = "failed";
    notify?.();
  });
  child.stdin.on("error", () => {
    phase = "failed";
    notify?.();
  });
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    if (buffer.length > 2048) {
      phase = "failed";
      notify?.();
      return;
    }
    let ending: number;
    while ((ending = buffer.indexOf("\n")) >= 0) {
      try {
        const reply = z
          .strictObject({ token: z.literal(plan.token), phase: z.enum(["ready", "committed", "failed"]) })
          .parse(JSON.parse(buffer.slice(0, ending)));
        if (
          (reply.phase === "ready" && phase !== undefined) ||
          (reply.phase === "committed" && phase !== "ready")
        )
          throw new Error();
        phase = reply.phase;
      } catch {
        phase = "failed";
      }
      buffer = buffer.slice(ending + 1);
      notify?.();
    }
  });
  const wait = (wanted: "ready" | "committed") =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        notify = undefined;
        reject(new UpdateInstallationError("UPDATE_INSTALL_BLOCKED"));
      }, 120000);
      notify = () => {
        if (phase === wanted) {
          clearTimeout(timer);
          notify = undefined;
          resolve();
        } else if (phase === "failed" || exited || (wanted === "ready" && signal.aborted)) {
          clearTimeout(timer);
          notify = undefined;
          reject(new UpdateInstallationError("UPDATE_INSTALL_BLOCKED"));
        }
      };
      notify();
    });
  const discard = async () => {
    if (committed) throw new UpdateInstallationError("UPDATE_INSTALL_RECOVERY_REQUIRED");
    child.stdin.end(operation === "guard" ? "release:" + plan.token + "\n" : "");
    const timer = setTimeout(() => {
      if (!exited) child.kill();
    }, 3000);
    try {
      await finished;
    } finally {
      clearTimeout(timer);
    }
  };
  const abort = () => {
    if (!committed) {
      phase = "failed";
      notify?.();
      child.stdin.end();
      child.kill();
    }
  };
  signal.addEventListener("abort", abort, { once: true });
  child.stdin.write(JSON.stringify({ ...plan, operation }) + "\n");
  try {
    await wait("ready");
    helper.verify();
  } catch (error) {
    await discard();
    throw error;
  } finally {
    signal.removeEventListener("abort", abort);
  }
  return {
    verify: () => {
      if (exited || phase !== "ready" || committed)
        throw new UpdateInstallationError("UPDATE_INSTALL_BLOCKED");
    },
    discard,
    commit: async () => {
      if (exited || phase !== "ready" || committed || operation !== "install")
        throw new UpdateInstallationError("UPDATE_INSTALL_BLOCKED");
      committed = true;
      child.stdin.end("commit:" + plan.token + "\n");
      try {
        await wait("committed");
      } finally {
        child.stdout.destroy();
        child.unref();
      }
    }
  };
}

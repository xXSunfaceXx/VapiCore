import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import { createHash } from "node:crypto";
import { checkUpdateAbort, watchInstallParents } from "./update-install-files";
import { UpdateInstallationError } from "./update-installation";

const unsafe = () => new UpdateInstallationError("UPDATE_INSTALL_TARGET_UNSAFE");

function programIdentity(requested: string) {
  if (!path.isAbsolute(requested)) throw unsafe();
  const filename = fs.realpathSync(requested);
  const parent = path.dirname(filename);
  const verifyParents = watchInstallParents(parent);
  const original = fs.lstatSync(parent, { bigint: true });
  const verify = () => {
    verifyParents();
    if (fs.realpathSync(requested) !== filename) throw unsafe();
    const directory = fs.lstatSync(parent, { bigint: true });
    const file = fs.lstatSync(filename);
    if (
      directory.dev !== original.dev ||
      directory.ino !== original.ino ||
      !directory.isDirectory() ||
      !file.isFile() ||
      file.nlink !== 1 ||
      file.mode & 0o7000
    )
      throw unsafe();
  };
  verify();
  const key = createHash("sha256")
    .update(JSON.stringify([original.dev.toString(), original.ino.toString()]))
    .digest("hex");
  return { filename, address: "\0vapicore-maintenance-v1-" + key, verify };
}

export async function withLinuxProgramLock<T>(
  filename: string,
  operation: (verifyLease: () => void) => Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  if (process.platform !== "linux" || typeof operation !== "function")
    throw new UpdateInstallationError("UPDATE_INSTALL_UNSUPPORTED");
  checkUpdateAbort(signal);
  let identity: ReturnType<typeof programIdentity>;
  try {
    identity = programIdentity(filename);
  } catch {
    throw unsafe();
  }
  const server = net.createServer((socket) => {
    socket.on("error", () => undefined);
    socket.destroy();
  });
  server.maxConnections = 1;
  let held = false;
  let failed = false;
  server.on("error", () => {
    failed = true;
  });
  const guard = () => {
    if (!held || failed || !server.listening) throw new UpdateInstallationError("UPDATE_INSTALL_BLOCKED");
    checkUpdateAbort(signal);
    try {
      identity.verify();
    } catch {
      throw unsafe();
    }
  };
  try {
    await new Promise<void>((resolve, reject) => {
      const onError = (error: NodeJS.ErrnoException) => {
        server.removeListener("listening", onListening);
        reject(
          new UpdateInstallationError(
            error.code === "EADDRINUSE" ? "UPDATE_INSTALL_BUSY" : "UPDATE_INSTALL_BLOCKED"
          )
        );
      };
      const onListening = () => {
        server.removeListener("error", onError);
        resolve();
      };
      server.once("error", onError);
      server.once("listening", onListening);
      try {
        server.listen({ path: identity.address, exclusive: true, backlog: 1 });
      } catch {
        server.removeListener("error", onError);
        server.removeListener("listening", onListening);
        reject(new UpdateInstallationError("UPDATE_INSTALL_BLOCKED"));
      }
    });
    held = true;
    guard();
    const result = await operation(guard);
    guard();
    return result;
  } finally {
    held = false;
    if (server.listening) {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => {
          if (error) reject(new UpdateInstallationError("UPDATE_INSTALL_CLEANUP_FAILED"));
          else resolve();
        })
      );
    }
  }
}

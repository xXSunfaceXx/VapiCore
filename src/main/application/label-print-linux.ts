import type { ChildProcessByStdio } from "node:child_process";
import { isAbsolute } from "node:path";
import type { Readable, Writable } from "node:stream";
import type { WebContents } from "electron";
import { ExchangeError } from "./exchange-error";
import { ProfileServiceError } from "./profile-command-context";

export type LabelDialog = (
  owner: number,
  widthMicrons: number,
  heightMicrons: number
) => ChildProcessByStdio<Writable, Readable, null>;

// The trusted dialog either chooses a local PDF (written by the host) or asks
// for the print stream after the user has confirmed the printer and paper.
export function linuxPrint(
  open: LabelDialog,
  sender: WebContents,
  width: number,
  height: number,
  pdf: Buffer,
  authorize: () => Promise<void>
) {
  return new Promise<boolean | string>((resolve, reject) => {
    const child = open(sender.id, Math.round(width * 1000), Math.round(height * 1000));
    let reply = Buffer.alloc(0);
    let sending = false;
    const failure = new ProfileServiceError("LABEL_PRINT_FAILED");
    const abort = (error: unknown) => {
      child.kill();
      reject(error);
    };
    const closed = () => abort(new ExchangeError("EXCHANGE_EXPIRED"));
    sender.once("destroyed", closed);
    child.once("error", () => abort(new ProfileServiceError("LABEL_PRINTER_UNAVAILABLE")));
    child.stdin.on("error", () => abort(failure));
    child.stdout.on("error", () => abort(failure));
    child.stdout.on("data", (chunk: Buffer) => {
      if (sending || reply.length + chunk.length > 8192) return abort(failure);
      reply = Buffer.concat([reply, chunk]);
      if (reply.toString() === "PRINT\n") {
        sending = true;
        void authorize()
          .then(() => {
            if (!child.killed && child.exitCode === null) child.stdin.end(pdf);
          })
          .catch(abort);
      }
    });
    child.once("close", (code) => {
      sender.removeListener("destroyed", closed);
      if (code === 2 && !sending) return resolve(false);
      if (code === 3) return reject(new ProfileServiceError("LABEL_PRINT_FORMAT"));
      if (code === 4) return reject(new ProfileServiceError("LABEL_PRINTER_UNAVAILABLE"));
      if (code !== 0) return reject(failure);
      if (sending && child.stdin.writableFinished) return resolve(true);
      const message = reply.toString();
      if (
        message.startsWith("FILE\n") &&
        isAbsolute(message.slice(5)) &&
        message.toLowerCase().endsWith(".pdf")
      )
        return resolve(message.slice(5));
      reject(failure);
    });
  });
}

import { withLinuxProgramLock } from "./update-program-lock";
import { UpdateInstallationError } from "./update-installation";

let release: (() => void) | undefined;
let running = false;
const send = (phase: string) => process.send?.({ phase });
process.once("disconnect", () => process.exit(0));
process.on("message", (value: unknown) => {
  if (!value || typeof value !== "object") return;
  const message = value as { action?: string; filename?: string };
  if (message.action === "release") {
    release?.();
    return;
  }
  if (message.action !== "acquire" || typeof message.filename !== "string" || running) return;
  running = true;
  void withLinuxProgramLock(message.filename, async (verifyLease) => {
    verifyLease();
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    send("held");
    await pending;
    verifyLease();
  })
    .then(
      () => send("released"),
      (error) => send(error instanceof UpdateInstallationError ? error.code : "worker-error")
    )
    .finally(() => {
      running = false;
      release = undefined;
    });
});
send("ready");

import { gpgFault } from "./gpg-status";
import { type BundledLanguage } from "../../shared/language";
import workflowTexts from "../../shared/application/workflow-additions.json";
import { createCertificateImport, type CertificateDialogs } from "./openpgp-certificate";
import type { UiThemePaletteDefinition } from "../../shared/ui-theme";
import { fidoRuntimeCheck, systemGpg } from "./hardware-runtime";
import path from "node:path";
import { spawn } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  databaseFactorFaultSchema,
  type DatabaseCardIssue
} from "../../shared/application/database-factor-contract";
import {
  DatabaseFactorError,
  factorDescriptorSchema,
  factorError,
  hex32,
  type FactorDescriptor,
  type FactorMaterial,
  type PublicCertificate
} from "./crypto";

export type HardwarePort = {
  capabilities: () => Promise<{
    fido2: boolean;
    openpgp: boolean;
    cardIssue?: DatabaseCardIssue;
    cards: { fingerprint: string }[];
  }>;
  importCertificate?: (dialogs: CertificateDialogs) => Promise<string | null>;
  exportPublicCertificate?: (fingerprint: string) => Promise<PublicCertificate>;
  enroll: (
    kind: "fido2" | "openpgp",
    language?: BundledLanguage,
    fingerprint?: string
  ) => Promise<FactorMaterial>;
  unlock: (descriptor: FactorDescriptor, language?: BundledLanguage) => Promise<FactorMaterial>;
  cancel?: () => void;
  dispose: () => void;
};

// Read-only GnuPG listing: field 15 is the card serial, '+' means a software
// private key and '#' an unavailable key. Never label either as a hardware key.
export function parseHardwareKeys(colons: string, now = Date.now()) {
  const cards: { fingerprint: string }[] = [];
  let usable = false;
  for (const line of colons.split(/\r?\n/)) {
    const fields = line.split(":");
    if (fields[0] === "sec" || fields[0] === "ssb") {
      const expiry = Number(fields[6] || 0);
      usable =
        !["r", "e", "d", "i"].includes(fields[1] ?? "") &&
        (expiry === 0 || expiry * 1000 > now) &&
        (fields[11] ?? "").includes("e") &&
        /^[A-Fa-f0-9]{16,64}$/.test(fields[14] ?? "");
    } else if (fields[0] === "fpr" && usable) {
      if (/^[A-F0-9]{40,64}$/.test(fields[9] ?? "")) cards.push({ fingerprint: fields[9]! });
      usable = false;
    }
  }
  if (cards.length > 100) return factorError("DB_FACTOR_INVALID");
  return cards;
}

export type HardwareProcess = (
  executable: string,
  args: string[],
  input: Buffer,
  timeout?: number,
  maximum?: number,
  pinLanguage?: BundledLanguage
) => Promise<{ output: Buffer; status: string; code: number | null }>;

export function createHardwarePort(
  directory: string,
  gpgPath?: string,
  processPort?: HardwareProcess,
  pinPalette?: () => UiThemePaletteDefinition
): HardwarePort {
  const helper = path.join(directory, process.platform === "win32" ? "vapicore-fido.exe" : "vapicore-fido");
  const checkRuntime = fidoRuntimeCheck(directory);
  const candidates =
    process.platform === "linux"
      ? ["/usr/bin/gpg"]
      : process.platform === "darwin"
        ? ["/opt/homebrew/bin/gpg", "/usr/local/bin/gpg"]
        : [
            process.env.ProgramFiles ?? "C:\\Program Files",
            process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)"
          ]
            .filter((root) => path.isAbsolute(root))
            .map((root) => path.join(root, "GnuPG", "bin", "gpg.exe"));
  const installed = systemGpg(gpgPath ? [gpgPath] : candidates);
  const gpg = processPort && gpgPath ? gpgPath : installed?.filename;
  const active = new Set<ReturnType<typeof spawn>>();
  const cancelled = new Set<ReturnType<typeof spawn>>();
  const killTimers = new Map<ReturnType<typeof spawn>, ReturnType<typeof setTimeout>>();
  const signal = (child: ReturnType<typeof spawn>, name: "SIGTERM" | "SIGKILL") => {
    if (process.platform !== "win32" && child.pid) {
      try {
        process.kill(-child.pid, name);
      } catch {
        child.kill(name);
      }
    } else child.kill(name);
  };
  const kill = (child: ReturnType<typeof spawn>) => {
    if (killTimers.has(child)) return;
    signal(child, "SIGTERM");
    const timer = setTimeout(() => signal(child, "SIGKILL"), 750);
    timer.unref();
    killTimers.set(child, timer);
  };
  const cancel = () => {
    for (const child of active) {
      cancelled.add(child);
      kill(child);
    }
  };
  let closed = false;
  const run: HardwareProcess = (
    executable,
    args,
    input,
    timeout = 150_000,
    maximum = 128 * 1024,
    pinLanguage
  ) =>
    new Promise<{ output: Buffer; status: string; code: number | null }>((resolve, reject) => {
      if (closed) {
        reject(new DatabaseFactorError("DB_FACTOR_CANCELLED"));
        return;
      }
      if (
        executable === helper ? !checkRuntime() : executable !== installed?.filename || !installed.unchanged()
      ) {
        reject(
          new DatabaseFactorError(
            executable === helper ? "DB_FACTOR_UNSUPPORTED" : "DB_FACTOR_PGP_UNAVAILABLE"
          )
        );
        return;
      }
      const palette = executable === helper && pinPalette ? pinPalette().tokens : null;
      const colors =
        palette &&
        [
          palette["--bg"],
          palette["--card"],
          palette["--text"],
          palette["--muted"],
          palette["--border"],
          palette["--button-primary-bg"],
          palette["--button-primary-text"]
        ].join(",");
      const child = spawn(executable, args, {
        stdio: ["pipe", "pipe", "pipe"],
        env:
          executable === helper && pinLanguage
            ? {
                ...process.env,
                ...(colors ? { VAPICORE_PIN_COLORS: colors } : {}),
                VAPICORE_PIN_PASTE: workflowTexts[pinLanguage].factorPinPaste
              }
            : process.env,
        windowsHide: true,
        detached: process.platform !== "win32",
        shell: false
      });
      active.add(child);
      const chunks: Buffer[] = [],
        status: Buffer[] = [];
      let bytes = 0,
        statusBytes = 0,
        failed = false;
      const stop = (code: "DB_FACTOR_TIMEOUT" | "DB_FACTOR_INVALID" | "DB_FACTOR_UNSUPPORTED") => {
        if (failed) return;
        failed = true;
        kill(child);
        reject(new DatabaseFactorError(code));
      };
      const timer = setTimeout(() => stop("DB_FACTOR_TIMEOUT"), timeout);
      child.stdout?.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > maximum) stop("DB_FACTOR_INVALID");
        else chunks.push(chunk);
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        statusBytes += chunk.length;
        if (statusBytes > maximum) stop("DB_FACTOR_INVALID");
        else status.push(chunk);
      });
      child.on("error", () => stop("DB_FACTOR_UNSUPPORTED"));
      child.stdin?.on("error", () => stop("DB_FACTOR_INVALID"));
      child.on("close", (code) => {
        clearTimeout(timer);
        active.delete(child);
        clearTimeout(killTimers.get(child));
        killTimers.delete(child);
        const output = Buffer.concat(chunks),
          messages = Buffer.concat(status);
        for (const chunk of chunks) chunk.fill(0);
        for (const chunk of status) chunk.fill(0);
        if (!failed) {
          if (closed || cancelled.has(child)) {
            output.fill(0);
            reject(new DatabaseFactorError("DB_FACTOR_CANCELLED"));
          } else resolve({ output, status: messages.toString("utf8"), code });
        } else output.fill(0);
        messages.fill(0);
        cancelled.delete(child);
      });
      child.stdin?.end(input);
    });
  const invoke = processPort ?? run;
  const gpgArgs = [
    "--no-options",
    "--batch",
    "--no-tty",
    // Gpg4win starts its local smartcard agent on demand. Flatpak uses the host agent.
    ...(process.platform === "win32" ? ["--disable-dirmngr"] : ["--no-autostart"]),
    "--no-auto-key-retrieve",
    "--auto-key-locate",
    "clear",
    "--status-fd",
    "2"
  ];
  const certificates = gpg && createCertificateImport(gpg, gpgArgs, invoke);
  const cards = async () => {
    if (!gpg) return [];
    const result = await invoke(
      gpg,
      [...gpgArgs, "--with-colons", "--with-keygrip", "--list-secret-keys"],
      Buffer.alloc(0),
      15_000
    );
    try {
      if (result.code !== 0) return factorError(gpgFault(result.status));
      return parseHardwareKeys(result.output.toString("utf8"));
    } finally {
      result.output.fill(0);
    }
  };
  const fido = async (
    descriptor: FactorDescriptor | null,
    language: BundledLanguage
  ): Promise<FactorMaterial> => {
    const input = Buffer.from(
      [
        descriptor ? "unlock" : "create",
        language,
        ...(descriptor?.kind === "fido2"
          ? [descriptor.credential, descriptor.publicKey, descriptor.salt]
          : [])
      ].join("\n") + "\n"
    );
    try {
      const result = await invoke(helper, [], input, 240_000, undefined, language);
      try {
        const raw: unknown = JSON.parse(result.output.toString("utf8"));
        const error = z.object({ error: databaseFactorFaultSchema }).strict().safeParse(raw);
        if (error.success) return factorError(error.data.error);
        if (result.code !== 0) return factorError("DB_FACTOR_DEVICE");
        const data = z
          .object({ credential: z.string(), publicKey: z.string(), salt: hex32, secret: hex32 })
          .strict()
          .parse(raw);
        const next = factorDescriptorSchema.parse({
          kind: "fido2",
          credential: data.credential,
          publicKey: data.publicKey,
          salt: data.salt,
          uv: true
        });
        if (descriptor && JSON.stringify(descriptor) !== JSON.stringify(next))
          return factorError("DB_FACTOR_INVALID");
        return { descriptor: next, secret: Buffer.from(data.secret, "hex") };
      } finally {
        result.output.fill(0);
      }
    } catch (error) {
      if (error instanceof DatabaseFactorError) throw error;
      return factorError("DB_FACTOR_INVALID");
    } finally {
      input.fill(0);
    }
  };
  const decrypt = async (
    descriptor: Extract<FactorDescriptor, { kind: "openpgp" }>
  ): Promise<FactorMaterial> => {
    if (!gpg) return factorError("DB_FACTOR_PGP_UNAVAILABLE");
    if (!(await cards()).some((card) => card.fingerprint === descriptor.fingerprint))
      return factorError("DB_FACTOR_DEVICE");
    const result = await invoke(
      gpg,
      [...gpgArgs, "--pinentry-mode", "ask", "--max-output", "32", "--output", "-", "--decrypt"],
      Buffer.from(descriptor.wrapped, "base64")
    );
    try {
      if (result.code !== 0) return factorError(gpgFault(result.status));
      if (
        result.output.length !== 32 ||
        !result.status
          .split(/\r?\n/)
          .some((line) => line.startsWith("[GNUPG:] DECRYPTION_KEY " + descriptor.fingerprint + " ")) ||
        !result.status.includes("[GNUPG:] DECRYPTION_OKAY")
      )
        return factorError("DB_FACTOR_DEVICE");
      return { descriptor, secret: Buffer.from(result.output) };
    } finally {
      result.output.fill(0);
    }
  };
  return {
    exportPublicCertificate: (fingerprint) =>
      certificates
        ? certificates.exportPortable(fingerprint)
        : Promise.reject(new DatabaseFactorError("DB_FACTOR_PGP_UNAVAILABLE")),
    importCertificate: (dialogs) =>
      certificates
        ? certificates.importFile(dialogs)
        : Promise.reject(new DatabaseFactorError("DB_FACTOR_PGP_UNAVAILABLE")),
    capabilities: async () => {
      let fido2 = false,
        openpgp = false,
        available: { fingerprint: string }[] = [];
      try {
        const result = await invoke(helper, ["--probe"], Buffer.alloc(0), 5000, 4096);
        fido2 = result.code === 0 && result.output.toString().trim() === '{"version":2}';
      } catch {
        /* The feature is optional. An absent runtime never changes protection. */
      }
      try {
        if (certificates) {
          const inserted = await certificates.card();
          const known = await cards();
          if (inserted) {
            available = known.filter((key) => key.fingerprint === inserted);
            if (!available.length)
              return {
                fido2,
                openpgp: true,
                cards: [],
                cardIssue: await certificates.certificateIssue(inserted)
              };
          }
          openpgp = true;
        }
      } catch (error) {
        if (error instanceof DatabaseFactorError && error.code === "DB_FACTOR_PGP_READER")
          return { fido2, openpgp: true, cards: [], cardIssue: "reader-error" };
      }
      return { fido2, openpgp, cards: available };
    },
    enroll: async (kind, language = "en", fingerprint) => {
      if (kind === "fido2") return fido(null, language);
      if (!gpg) return factorError("DB_FACTOR_PGP_UNAVAILABLE");
      if (!fingerprint || !(await cards()).some((card) => card.fingerprint === fingerprint))
        return factorError("DB_FACTOR_DEVICE");
      const secret = randomBytes(32);
      try {
        const encrypted = await invoke(
          gpg,
          [
            ...gpgArgs,
            "--trust-model",
            "always",
            "--compress-algo",
            "none",
            "--cipher-algo",
            "AES256",
            "--recipient",
            fingerprint + "!",
            "--output",
            "-",
            "--encrypt"
          ],
          secret
        );
        try {
          if (encrypted.code !== 0) return factorError(gpgFault(encrypted.status));
          if (encrypted.output.length > 12288) return factorError("DB_FACTOR_DEVICE");
          const descriptor = factorDescriptorSchema.parse({
            kind: "openpgp",
            fingerprint,
            wrapped: encrypted.output.toString("base64")
          });
          if (descriptor.kind !== "openpgp") return factorError("DB_FACTOR_INVALID");
          const checked = await decrypt(descriptor);
          if (!checked.secret || !timingSafeEqual(secret, checked.secret)) {
            checked.secret?.fill(0);
            return factorError("DB_FACTOR_INVALID");
          }
          return checked;
        } finally {
          encrypted.output.fill(0);
        }
      } finally {
        secret.fill(0);
      }
    },
    unlock: (descriptor, language = "en") =>
      descriptor.kind === "fido2"
        ? fido(descriptor, language)
        : descriptor.kind === "openpgp"
          ? decrypt(descriptor)
          : Promise.reject(new DatabaseFactorError("DB_FACTOR_INVALID")),
    cancel,
    dispose: () => {
      closed = true;
      cancel();
    }
  };
}

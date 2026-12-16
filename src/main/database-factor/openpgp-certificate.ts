import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  factorError,
  MAX_PUBLIC_CERTIFICATE_BYTES,
  readBoundedPrivateInput,
  type PublicCertificate
} from "./crypto";
import type { HardwareProcess } from "./hardware";
import { gpgFault } from "./gpg-status";

export type CertificateDialogs = {
  pick: () => Promise<string | null>;
  stored?: (fingerprint: string) => PublicCertificate;
  confirm: (fingerprint: string) => Promise<boolean>;
  check: (fingerprint: string) => void;
};

const limit = 1024 * 1024;
const fingerprintPattern = /^(?:[A-F0-9]{40}|[A-F0-9]{64})$/;

function encryptionSlot(listing: string) {
  // GnuPG --card-status uses one record for the signing, encryption and authentication slots.
  const slots = listing.split(/\r?\n/).filter((line) => line.startsWith("fpr:"));
  if (slots.length !== 1) return null;
  const fingerprint = slots[0]!.split(":")[2] ?? "";
  return fingerprintPattern.test(fingerprint) && !/^(?:0+|F+)$/.test(fingerprint) ? fingerprint : null;
}

function primaryForEncryption(listing: string, fingerprint: string) {
  let primary = "",
    record = "",
    usable = false,
    primaryUsable = false,
    encrypts = false;
  let match = "";
  for (const line of listing.split(/\r?\n/)) {
    const fields = line.split(":");
    const type = fields[0];
    if (type === "sec" || type === "ssb") return factorError("DB_FACTOR_CERTIFICATE_INVALID");
    if (type === "pub" || type === "sub") {
      const expiration = Number(fields[6] || 0);
      usable =
        !["e", "r", "d", "i"].includes(fields[1] ?? "") &&
        !(fields[11] ?? "").includes("D") &&
        (!expiration || expiration * 1000 > Date.now());
      if (type === "pub") {
        primary = "";
        primaryUsable = usable;
      }
      record = type;
      encrypts = (fields[11] ?? "").includes("e");
    } else if (type === "fpr" && record) {
      const key = fields[9] ?? "";
      if (record === "pub") primary = key;
      if (usable && primaryUsable && encrypts && key === fingerprint && fingerprintPattern.test(primary)) {
        if (match && match !== primary) return factorError("DB_FACTOR_CERTIFICATE_INVALID");
        match = primary;
      }
      record = "";
    }
  }
  return match;
}

export function createCertificateImport(gpg: string, args: string[], invoke: HardwareProcess) {
  const local = [...args, "--disable-dirmngr", "--pinentry-mode", "error"];
  const execute = (options: string[], bytes: Buffer = Buffer.alloc(0)) =>
    invoke(gpg, [...local, ...options], bytes, 15_000, limit);
  const card = async () => {
    const result = await execute(["--with-colons", "--card-status"]);
    if (result.code !== 0) {
      const fault = gpgFault(result.status);
      if (fault === "DB_FACTOR_CERTIFICATE_CARD") return null;
      return factorError(fault === "DB_FACTOR_DEVICE" ? "DB_FACTOR_PGP_READER" : fault);
    }
    return encryptionSlot(result.output.toString("utf8"));
  };
  const listing = ["--with-colons", "--with-fingerprint", "--with-subkey-fingerprint"];
  const missingPublicKey = (status: string) =>
    status
      .split(/\r?\n/)
      .some(
        (line) =>
          /^\[GNUPG:\] ERROR keylist\.getkey \d+$/.test(line) &&
          (Number(line.split(" ").at(-1)) & 0xffff) === 9
      );
  const publicExport = async (home: string[], primary: string) => {
    const result = await execute([...home, "--export-options", "export-minimal", "--export", primary]);
    if (result.code !== 0 || !result.output.length) return factorError("DB_FACTOR_CERTIFICATE_INVALID");
    return result.output;
  };
  const exportPortable = async (fingerprint: string): Promise<PublicCertificate> => {
    if (!fingerprintPattern.test(fingerprint)) return factorError("DB_FACTOR_CERTIFICATE_INVALID");
    const keys = await execute([...listing, "--list-keys", fingerprint]);
    if (keys.code !== 0)
      return factorError(
        missingPublicKey(keys.status) ? "DB_FACTOR_CERTIFICATE_MISSING" : "DB_FACTOR_DEVICE"
      );
    const primary = primaryForEncryption(keys.output.toString("utf8"), fingerprint);
    if (!primary) return factorError("DB_FACTOR_CERTIFICATE_MISMATCH");
    const data = await publicExport([], primary);
    if (data.length > MAX_PUBLIC_CERTIFICATE_BYTES) return factorError("DB_FACTOR_CERTIFICATE_SIZE");
    return { fingerprint, data: data.toString("base64") };
  };
  const certificateIssue = async (fingerprint: string) => {
    const known = await execute(["--with-colons", "--list-keys", fingerprint]);
    if (known.code === 0) return "unusable-key" as const;
    // GPG_ERR_NO_PUBKEY. Other failures, including an unreachable keyboxd, are not a missing file.
    if (missingPublicKey(known.status)) return "missing-certificate" as const;
    return factorError("DB_FACTOR_DEVICE");
  };
  const importFile = async (dialogs: CertificateDialogs) => {
    const fingerprint = await card();
    if (!fingerprint) return factorError("DB_FACTOR_CERTIFICATE_CARD");
    dialogs.check(fingerprint);
    let bytes: Buffer;
    if (dialogs.stored) {
      const saved = dialogs.stored(fingerprint);
      if (saved.fingerprint !== fingerprint) return factorError("DB_FACTOR_CERTIFICATE_MISMATCH");
      // Respect the local keyring, including a newer revocation or expiry.
      if ((await certificateIssue(fingerprint)) !== "missing-certificate") {
        dialogs.check(fingerprint);
        return fingerprint;
      }
      bytes = Buffer.from(saved.data, "base64");
    } else {
      const filename = await dialogs.pick();
      if (!filename) return null;
      dialogs.check(fingerprint);
      if (!path.isAbsolute(filename)) return factorError("DB_FACTOR_CERTIFICATE_INVALID");
      try {
        bytes = readBoundedPrivateInput(filename, limit);
      } catch {
        return factorError("DB_FACTOR_CERTIFICATE_INVALID");
      }
    }
    let directory: string | undefined;
    try {
      directory = await fs.mkdtemp(path.join(os.tmpdir(), "vapicore-certificate-"));
      // Keep inspection independent of the user's agent, keyboxd and configured keyring.
      await fs.writeFile(path.join(directory, "common.conf"), "", { mode: 0o600 });
      const isolated = ["--no-autostart", "--homedir", directory];
      const inspected = await execute([...isolated, ...listing, "--show-keys"], bytes);
      if (inspected.code !== 0 || !inspected.output.length)
        return factorError("DB_FACTOR_CERTIFICATE_INVALID");
      const primary = primaryForEncryption(inspected.output.toString("utf8"), fingerprint);
      if (!primary) return factorError("DB_FACTOR_CERTIFICATE_MISMATCH");
      const staged = await execute([...isolated, "--import-options", "import-minimal", "--import"], bytes);
      if (staged.code !== 0) return factorError("DB_FACTOR_CERTIFICATE_INVALID");
      const verified = await execute([...isolated, ...listing, "--list-keys", primary]);
      if (
        verified.code !== 0 ||
        primaryForEncryption(verified.output.toString("utf8"), fingerprint) !== primary
      )
        return factorError("DB_FACTOR_CERTIFICATE_INVALID");
      const certificate = await publicExport(isolated, primary);
      dialogs.check(fingerprint);
      if (!(await dialogs.confirm(fingerprint))) return null;
      if ((await card()) !== fingerprint) return factorError("DB_FACTOR_CERTIFICATE_MISMATCH");
      dialogs.check(fingerprint);
      const imported = await execute(["--import-options", "import-minimal", "--import"], certificate);
      const accepted = imported.status.split(/\r?\n/).some((line) => {
        const [prefix, event, , id] = line.split(" ");
        return prefix === "[GNUPG:]" && event === "IMPORT_OK" && id === primary;
      });
      if (imported.code !== 0 || !accepted) return factorError("DB_FACTOR_CERTIFICATE_WRITE");
      return fingerprint;
    } finally {
      bytes.fill(0);
      if (directory) await fs.rm(directory, { force: true, recursive: true });
    }
  };
  return { card, certificateIssue, importFile, exportPortable };
}

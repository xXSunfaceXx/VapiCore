import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { generateTotpSecret, encodeTotpSecret, verifyTotpCode, hotpCode } from "../totp";
import { prepareTotpConfiguration } from "../local-totp-gate";
import { encodeUserError, type UserErrorCode } from "../../shared/user-error";

const fail = (code: UserErrorCode): never => {
  throw new Error(encodeUserError({ code }));
};
type Pending = {
  ownerId: number;
  secret: Buffer;
  expiresAt: number;
  timer: ReturnType<typeof setTimeout>;
  attempts: number;
  retryAfter: number;
  prepared?: ReturnType<typeof prepareTotpConfiguration> & { codeHash: Buffer };
};

export function createSetupTotp(now = Date.now) {
  const pending = new Map<string, Pending>();
  const cancel = (id: string) => {
    const entry = pending.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    entry.secret.fill(0);
    entry.prepared?.codeHash.fill(0);
    pending.delete(id);
  };
  const requireEntry = (id: string, ownerId: number) => {
    const entry = pending.get(id);
    if (!entry || entry.ownerId !== ownerId || entry.expiresAt <= now())
      return fail("DB_TOTP_ENROLLMENT_EXPIRED");
    return entry;
  };
  const releaseOwner = (ownerId: number) => {
    for (const [id, entry] of pending) if (entry.ownerId === ownerId) cancel(id);
  };
  return {
    begin(ownerId: number) {
      releaseOwner(ownerId);
      if (pending.size >= 8) return fail("DB_SECURITY_FAILED");
      const enrollmentId = randomUUID();
      const secret = generateTotpSecret();
      const expiresAt = now() + 300_000;
      const timer = setTimeout(() => cancel(enrollmentId), 300_000);
      timer.unref?.();
      pending.set(enrollmentId, { ownerId, secret, expiresAt, timer, attempts: 0, retryAfter: 0 });
      const encoded = encodeTotpSecret(secret);
      return {
        enrollmentId,
        secret: encoded,
        expiresAt,
        uri: `otpauth://totp/VapiCore?secret=${encoded}&issuer=VapiCore&algorithm=SHA1&digits=6&period=30`
      };
    },
    confirm(id: string, code: string, ownerId: number) {
      const entry = requireEntry(id, ownerId);
      if (entry.retryAfter > now()) return fail("DB_TOTP_RATE_LIMITED");
      const codeHash = createHash("sha256").update(code).digest();
      const valid = entry.prepared
        ? timingSafeEqual(entry.prepared.codeHash, codeHash)
        : verifyTotpCode(entry.secret, code, now()) !== null;
      if (!valid) {
        codeHash.fill(0);
        entry.attempts = Math.min(20, entry.attempts + 1);
        entry.retryAfter =
          now() + (entry.attempts < 5 ? 0 : Math.min(60_000, 1000 * 2 ** (entry.attempts - 5)));
        return fail("DB_TOTP_INVALID");
      }
      if (!entry.prepared) {
        entry.prepared = { ...prepareTotpConfiguration(entry.secret, -1), codeHash };
        clearTimeout(entry.timer);
        entry.expiresAt = now() + 900_000;
        entry.timer = setTimeout(() => cancel(id), 900_000);
        entry.timer.unref?.();
      } else codeHash.fill(0);
      return {
        enrollmentId: id,
        expiresAt: entry.expiresAt,
        recoveryCodes: [...entry.prepared.recoveryCodes]
      };
    },
    configuration(id: string, ownerId: number) {
      const entry = requireEntry(id, ownerId);
      if (!entry.prepared) return fail("DB_TOTP_REQUIRED");
      return JSON.stringify(entry.prepared.configuration);
    },
    activationCode(id: string, ownerId: number) {
      const entry = requireEntry(id, ownerId);
      if (!entry.prepared) return fail("DB_TOTP_REQUIRED");
      return hotpCode(entry.secret, Math.floor(now() / 30_000));
    },
    secret(id: string, ownerId: number) {
      return encodeTotpSecret(requireEntry(id, ownerId).secret);
    },
    cancel(id: string, ownerId: number) {
      if (pending.get(id)?.ownerId === ownerId) cancel(id);
    },
    releaseOwner,
    dispose() {
      for (const id of pending.keys()) cancel(id);
    }
  };
}

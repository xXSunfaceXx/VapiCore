import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { VapiDB } from "./db";
import { decodeTotpSecret, encodeTotpSecret, generateTotpSecret, verifyTotpCode } from "./totp";
import { TOTP_CONFIGURATION_KEY, type TotpStatus } from "../shared/totp-contract";
import { encodeUserError, type UserErrorCode } from "../shared/user-error";

const configurationSchema = z
  .object({
    version: z.literal(1),
    id: z.uuid(),
    secret: z.string().regex(/^[A-Z2-7]{32}$/),
    recoveryHashes: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(10),
    lastAcceptedStep: z.number().int().min(-1),
    failedAttempts: z.number().int().min(0).max(20),
    retryAfter: z.number().int().nonnegative()
  })
  .strict();
type Configuration = z.infer<typeof configurationSchema>;
type TotpDatabase = Pick<VapiDB, "getAppState" | "updatePrivateAppState">;

const readConfiguration = (raw: string | null): Configuration | null => {
  if (raw === null || raw === "null") return null;
  return configurationSchema.parse(JSON.parse(raw));
};
function fail(code: UserErrorCode): never {
  throw new Error(encodeUserError({ code }));
}
const recoveryHash = (code: string) =>
  createHash("sha256").update(code.replace(/-/g, "").toUpperCase()).digest("hex");
const statusOf = (configuration: Configuration | null): TotpStatus => ({
  enabled: Boolean(configuration),
  recoveryCodesRemaining: configuration?.recoveryHashes.length ?? 0
});

export const prepareTotpConfiguration = (secret: Uint8Array, lastAcceptedStep: number) => {
  const recoveryCodes = Array.from({ length: 10 }, () =>
    randomBytes(16).toString("hex").toUpperCase().match(/.{8}/g)!.join("-")
  );
  const configuration: Configuration = {
    version: 1,
    id: randomUUID(),
    secret: encodeTotpSecret(secret),
    recoveryHashes: recoveryCodes.map(recoveryHash),
    lastAcceptedStep,
    failedAttempts: 0,
    retryAfter: 0
  };
  return { configuration, recoveryCodes };
};

export const createLocalTotpGate = (deps: {
  getDb: () => TotpDatabase;
  isEncrypted: () => boolean;
  verifyPassword: (password: string) => boolean;
  now?: () => number;
}) => {
  const now = deps.now ?? Date.now;
  let authorizedConfigurationId: string | null = null;
  let required = false;
  const pending = new Map<
    string,
    {
      secret: Buffer;
      database: TotpDatabase;
      configurationId: string | null;
      ownerId: number;
      expiresAt: number;
      timer: ReturnType<typeof setTimeout>;
      prepared?: ReturnType<typeof prepareTotpConfiguration> & { codeHash: Buffer };
      activatedId?: string;
    }
  >();
  const cancel = (id: string) => {
    const enrollment = pending.get(id);
    if (!enrollment) return;
    clearTimeout(enrollment.timer);
    enrollment.secret.fill(0);
    enrollment.prepared?.codeHash.fill(0);
    pending.delete(id);
  };
  const releaseOwner = (ownerId: number) => {
    for (const [id, entry] of pending) if (entry.ownerId === ownerId) cancel(id);
  };
  const requireEnrollment = (id: string, ownerId: number) => {
    const entry = pending.get(id);
    if (!entry || entry.ownerId !== ownerId || entry.database !== deps.getDb() || entry.expiresAt <= now())
      return fail("DB_TOTP_ENROLLMENT_EXPIRED");
    if (!deps.isEncrypted()) return fail("DB_TOTP_REQUIRES_ENCRYPTION");
    return entry;
  };
  const checkPassword = (password: string) => {
    if (!deps.verifyPassword(password)) fail("DB_UNLOCK_INVALID_PASSWORD");
  };
  const verify = (database: TotpDatabase, code: string, removeOnSuccess = false) => {
    const result = database.updatePrivateAppState<{ ok: boolean; id: string | null; error: UserErrorCode }>(
      TOTP_CONFIGURATION_KEY,
      (raw) => {
        const configuration = readConfiguration(raw);
        if (!configuration)
          return { value: raw, result: { ok: true, id: null, error: "DB_TOTP_INVALID" as UserErrorCode } };
        if (!code)
          return { value: raw, result: { ok: false, id: null, error: "DB_TOTP_REQUIRED" as UserErrorCode } };
        const timestamp = now();
        if (configuration.retryAfter > timestamp)
          return {
            value: raw,
            result: { ok: false, id: null, error: "DB_TOTP_RATE_LIMITED" as UserErrorCode }
          };
        const secret = decodeTotpSecret(configuration.secret);
        let step: number | null;
        try {
          step = verifyTotpCode(secret, code, timestamp, configuration.lastAcceptedStep);
        } finally {
          secret.fill(0);
        }
        let recoveryIndex = -1;
        if (/^(?:[a-f0-9]{8}-){3}[a-f0-9]{8}$/i.test(code) || /^[a-f0-9]{32}$/i.test(code)) {
          const hash = Buffer.from(recoveryHash(code), "hex");
          configuration.recoveryHashes.forEach((value, index) => {
            if (timingSafeEqual(hash, Buffer.from(value, "hex"))) recoveryIndex = index;
          });
        }
        if (step !== null || recoveryIndex >= 0) {
          const updated: Configuration = {
            ...configuration,
            lastAcceptedStep: step ?? configuration.lastAcceptedStep,
            recoveryHashes: configuration.recoveryHashes.filter((_value, index) => index !== recoveryIndex),
            failedAttempts: 0,
            retryAfter: 0
          };
          return {
            value: removeOnSuccess ? null : JSON.stringify(updated),
            result: { ok: true, id: configuration.id, error: "DB_TOTP_INVALID" as UserErrorCode }
          };
        }
        const attempts = Math.min(20, configuration.failedAttempts + 1);
        const delayMs = attempts < 5 ? 0 : Math.min(60_000, 1000 * 2 ** (attempts - 5));
        return {
          value: JSON.stringify({
            ...configuration,
            failedAttempts: attempts,
            retryAfter: timestamp + delayMs
          }),
          result: { ok: false, id: null, error: "DB_TOTP_INVALID" as UserErrorCode }
        };
      }
    );
    if (!result.ok) fail(result.error);
    return result.id;
  };

  return {
    status: () => statusOf(readConfiguration(deps.getDb().getAppState(TOTP_CONFIGURATION_KEY))),
    required: () => required,
    authorize: (database: TotpDatabase, code = "") => {
      const configuration = readConfiguration(database.getAppState(TOTP_CONFIGURATION_KEY));
      if (!configuration) {
        required = false;
        return;
      }
      required = true;
      if (!deps.isEncrypted()) fail("DB_TOTP_REQUIRES_ENCRYPTION");
      if (authorizedConfigurationId !== configuration.id) authorizedConfigurationId = verify(database, code);
      required = false;
    },
    begin: (password: string, ownerId: number, code = "") => {
      const database = deps.getDb();
      if (!deps.isEncrypted()) fail("DB_TOTP_REQUIRES_ENCRYPTION");
      checkPassword(password);
      const configuration = readConfiguration(database.getAppState(TOTP_CONFIGURATION_KEY));
      if (configuration) verify(database, code);
      releaseOwner(ownerId);
      if (pending.size >= 8) fail("DB_SECURITY_FAILED");
      const id = randomUUID();
      const secret = generateTotpSecret();
      const expiresAt = now() + 300_000;
      const timer = setTimeout(() => cancel(id), 300_000);
      timer.unref?.();
      pending.set(id, {
        secret,
        ownerId,
        database,
        configurationId: configuration?.id ?? null,
        expiresAt,
        timer
      });
      const encoded = encodeTotpSecret(secret);
      return {
        enrollmentId: id,
        secret: encoded,
        expiresAt,
        uri: `otpauth://totp/VapiCore?secret=${encoded}&issuer=VapiCore&algorithm=SHA1&digits=6&period=30`
      };
    },
    confirm: (enrollmentId: string, code: string, ownerId: number) => {
      const entry = requireEnrollment(enrollmentId, ownerId);
      if (
        entry.activatedId ||
        (readConfiguration(entry.database.getAppState(TOTP_CONFIGURATION_KEY))?.id ?? null) !==
          entry.configurationId
      )
        return fail("DB_TOTP_ENROLLMENT_EXPIRED");
      const codeHash = createHash("sha256").update(code).digest();
      const step = verifyTotpCode(entry.secret, code, now());
      if (entry.prepared) {
        const retry = timingSafeEqual(entry.prepared.codeHash, codeHash);
        codeHash.fill(0);
        if (!retry && step === null) return fail("DB_TOTP_INVALID");
        if (step !== null)
          entry.prepared.configuration.lastAcceptedStep = Math.max(
            step,
            entry.prepared.configuration.lastAcceptedStep
          );
      } else {
        if (step === null) {
          codeHash.fill(0);
          return fail("DB_TOTP_INVALID");
        }
        entry.prepared = { ...prepareTotpConfiguration(entry.secret, step), codeHash };
        clearTimeout(entry.timer);
        entry.expiresAt = now() + 900_000;
        entry.timer = setTimeout(() => cancel(enrollmentId), 900_000);
        entry.timer.unref?.();
      }
      return {
        activationId: entry.prepared.configuration.id,
        recoveryCodes: [...entry.prepared.recoveryCodes]
      };
    },
    activate: (enrollmentId: string, activationId: string, ownerId: number) => {
      const entry = requireEnrollment(enrollmentId, ownerId);
      if (entry.activatedId === activationId) {
        const active = readConfiguration(entry.database.getAppState(TOTP_CONFIGURATION_KEY));
        if (active?.id !== activationId) return fail("DB_TOTP_ENROLLMENT_EXPIRED");
        return statusOf(active);
      }
      const prepared = entry.prepared;
      if (!prepared || prepared.configuration.id !== activationId) return fail("DB_TOTP_ENROLLMENT_EXPIRED");
      const active = entry.database.updatePrivateAppState(TOTP_CONFIGURATION_KEY, (raw) => {
        const current = readConfiguration(raw);
        if (current?.id === activationId) return { value: raw, result: current };
        if ((current?.id ?? null) !== entry.configurationId) return fail("DB_TOTP_ENROLLMENT_EXPIRED");
        return { value: JSON.stringify(prepared.configuration), result: prepared.configuration };
      });
      authorizedConfigurationId = active.id;
      // Only a short-lived receipt remains in case the committed reply is lost.
      entry.activatedId = active.id;
      entry.secret.fill(0);
      prepared.codeHash.fill(0);
      delete entry.prepared;
      return statusOf(active);
    },
    cancel: (enrollmentId: string, ownerId: number) => {
      if (pending.get(enrollmentId)?.ownerId === ownerId) cancel(enrollmentId);
    },
    releaseOwner,
    secret: (enrollmentId: string, ownerId: number) => {
      const entry = requireEnrollment(enrollmentId, ownerId);
      if (
        entry.prepared ||
        entry.activatedId ||
        (readConfiguration(entry.database.getAppState(TOTP_CONFIGURATION_KEY))?.id ?? null) !==
          entry.configurationId
      )
        return fail("DB_TOTP_ENROLLMENT_EXPIRED");
      return encodeTotpSecret(entry.secret);
    },
    disable: (password: string, code: string) => {
      const database = deps.getDb();
      checkPassword(password);
      verify(database, code, true);
      authorizedConfigurationId = null;
      required = false;
      return statusOf(null);
    },
    dispose: () => {
      for (const id of pending.keys()) cancel(id);
      authorizedConfigurationId = null;
      required = false;
    }
  };
};

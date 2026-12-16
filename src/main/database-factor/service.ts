import { type BundledLanguage } from "../../shared/language";
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { randomBytes, randomUUID } from "node:crypto";
import type { z } from "zod";
import type {
  certificateImportRequestSchema,
  databaseFactorRequestSchema,
  DatabaseFactorKind
} from "../../shared/application/database-factor-contract";
import { writePrivateFileAtomic } from "../private-files";
import { type HardwarePort } from "./hardware";
import {
  FACTOR_SUFFIX,
  compositePassword,
  copyAccessMaterial,
  descriptorsOf,
  descriptorRevision,
  factorError,
  factorInfo,
  factorManifest,
  makeKeyFile,
  openAccessMaterial,
  parseKeyFile,
  pgpMethod,
  publicCertificateFor,
  readBoundedPrivateInput,
  readFactorManifest,
  retainedAccessMaterial,
  type FactorDescriptor,
  updatedAccessMaterial,
  type AccessMaterial,
  type FactorManifest,
  type FactorMaterial,
  type PublicCertificate
} from "./crypto";

export type FactorFilePort = {
  chooseCertificate?: (owner: number, language: BundledLanguage) => Promise<string | null>;
  confirmCertificate?: (owner: number, language: BundledLanguage, fingerprint: string) => Promise<boolean>;
  pick: (language: BundledLanguage, create: boolean) => Promise<string | null>;
};
const syncDirectory = (directory: string) => {
  if (process.platform === "win32") return;
  const fd = fs.openSync(directory, "r");
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
};
export const writeFactorManifest = async (databasePath: string, manifest: FactorManifest | null) => {
  const filename = databasePath + FACTOR_SUFFIX;
  // Validate an existing companion before replacing it, including links and size.
  readFactorManifest(databasePath);
  if (manifest) await writePrivateFileAtomic(filename, JSON.stringify(manifest) + "\n");
  else fs.rmSync(filename, { force: true });
  syncDirectory(path.dirname(filename));
};

function selectedAccess(saved: FactorManifest | null, kind: DatabaseFactorKind, previous?: boolean) {
  const current = saved?.current ?? { kind: "none" as const };
  // Only callers without an explicit selection may fall back to the former method.
  const candidates =
    previous === undefined ? [current, saved?.previous] : [previous ? saved?.previous : current];
  return candidates.find(
    (candidate) => candidate && descriptorsOf(candidate).some((item) => item.kind === kind)
  );
}

export function createDatabaseFactorService(options: {
  databasePath: () => string;
  files?: FactorFilePort;
  hardware?: HardwarePort;
  now?: () => number;
}) {
  type Grant = {
    token: string;
    owner: number;
    expires: number;
    material: AccessMaterial;
    removal: boolean;
    certificate?: PublicCertificate;
    revision: string;
    purpose: "enroll" | "unlock";
    timer: ReturnType<typeof setTimeout>;
  };
  const grants = new Map<string, Grant>();
  const now = options.now ?? Date.now;
  let epoch = 0,
    preparing = false;
  let preparingOwner = 0,
    preparationEpoch = 0,
    disposed = false;
  let changing: AccessMaterial | null = null;
  let session: AccessMaterial | null = null;
  let sessionOwner = 0,
    sessionExpires = 0;
  let sessionTimer: ReturnType<typeof setTimeout> | undefined;
  const clearGrants = (owner?: number) => {
    for (const [token, grant] of grants)
      if (owner === undefined || grant.owner === owner || grant.expires <= now()) {
        clearTimeout(grant.timer);
        grant.material.secret?.fill(0);
        grants.delete(token);
      }
  };
  const manifest = () => readFactorManifest(options.databasePath());
  const info = () => factorInfo(manifest());
  const exportPublic = (fingerprint: string) => {
    if (!options.hardware?.exportPublicCertificate) return factorError("DB_FACTOR_PGP_UNAVAILABLE");
    return options.hardware.exportPublicCertificate(fingerprint);
  };
  const keyFile = async (language: BundledLanguage, create: boolean) => {
    if (!options.files) return factorError("DB_FACTOR_UNSUPPORTED");
    const filename = await options.files.pick(language, create);
    if (!filename) return factorError("DB_FACTOR_CANCELLED");
    if (!path.isAbsolute(filename)) return factorError("DB_FACTOR_INVALID");
    // Never write the possession secret into the database profile or its backups.
    if (create) {
      const profile = fs.realpathSync(path.dirname(options.databasePath()));
      const parent = fs.realpathSync(path.dirname(filename));
      if (parent === profile || parent.startsWith(profile + path.sep))
        return factorError("DB_FACTOR_INVALID");
      const secret = randomBytes(32),
        bytes = makeKeyFile(secret);
      secret.fill(0);
      try {
        const handle = await fs.promises.open(filename, "wx", 0o600);
        try {
          await handle.writeFile(bytes);
          await handle.sync();
        } finally {
          await handle.close();
        }
        syncDirectory(path.dirname(filename));
      } finally {
        bytes.fill(0);
      }
    }
    const bytes = readBoundedPrivateInput(filename, 4096);
    try {
      return parseKeyFile(bytes);
    } finally {
      bytes.fill(0);
    }
  };
  const unlockMethod = async (descriptor: FactorDescriptor, language: BundledLanguage) => {
    if (descriptor.kind === "keyfile") {
      const file = await keyFile(language, false);
      if (!isDeepStrictEqual(descriptor, file.descriptor)) {
        file.secret?.fill(0);
        return factorError("DB_FACTOR_INVALID");
      }
      return file;
    }
    if (!options.hardware) return factorError("DB_FACTOR_UNSUPPORTED");
    return options.hardware.unlock(descriptor, language);
  };
  const releaseSession = () => {
    clearTimeout(sessionTimer);
    session?.secret?.fill(0);
    session = null;
    sessionOwner = 0;
    sessionExpires = 0;
  };
  const materialFor = (owner: number, token: string, purpose: Grant["purpose"]) => {
    clearGrants(-1);
    const grant = grants.get(token);
    if (!grant || grant.owner !== owner || grant.purpose !== purpose) return factorError("DB_FACTOR_CHANGED");
    return grant;
  };
  return {
    info,
    verifiedSessionManifest: () => {
      const saved = manifest();
      const active = session?.descriptor ?? { kind: "none" as const };
      const candidates = saved ? [saved.current, saved.previous] : [{ kind: "none" as const }];
      if (!candidates.some((candidate) => isDeepStrictEqual(candidate, active)))
        return factorError("DB_FACTOR_CHANGED");
      return saved;
    },
    capabilities: () =>
      options.hardware?.capabilities() ?? Promise.resolve({ fido2: false, openpgp: false, cards: [] }),
    setPortableCertificate: async (enabled: boolean, revision: string) => {
      const saved = manifest();
      const method = pgpMethod(saved?.current);
      if (
        disposed ||
        changing ||
        preparing ||
        !session ||
        !saved ||
        !method ||
        saved.previous ||
        descriptorRevision(saved) !== revision ||
        !isDeepStrictEqual(session.descriptor, saved.current)
      )
        return factorError("DB_FACTOR_CHANGED");
      if (Boolean(publicCertificateFor(saved)) === enabled) return;
      const expectedEpoch = epoch;
      const certificates = enabled ? [await exportPublic(method.fingerprint)] : [];
      if (expectedEpoch !== epoch || disposed || descriptorRevision(manifest()) !== revision)
        return factorError("DB_FACTOR_CHANGED");
      await writeFactorManifest(
        options.databasePath(),
        factorManifest(saved.current, undefined, certificates)
      );
    },
    importCertificate: async (
      owner: number,
      request: z.infer<typeof certificateImportRequestSchema>,
      enrollment: boolean,
      assertSession: () => void,
      source?: FactorManifest | null
    ) => {
      const picker = options.files?.chooseCertificate,
        confirm = options.files?.confirmCertificate;
      if (!picker || !confirm || !options.hardware?.importCertificate)
        return factorError("DB_FACTOR_UNSUPPORTED");
      if (disposed || preparing || changing || !Number.isSafeInteger(owner) || owner < 1)
        return factorError("DB_FACTOR_CHANGED");
      const expectedEpoch = epoch,
        expectedPreparation = preparationEpoch;
      const saved = source === undefined ? manifest() : source;
      const revision = descriptorRevision(saved);
      if (request.useStored && enrollment) return factorError("DB_FACTOR_REQUIRED");
      const access = selectedAccess(saved, "openpgp", request.previous);
      const method = pgpMethod(access);
      if (!enrollment && !method) return factorError("DB_FACTOR_REQUIRED");
      preparing = true;
      preparingOwner = owner;
      try {
        return await options.hardware.importCertificate({
          pick: () => picker(owner, request.language),
          ...(request.useStored && {
            stored: (fingerprint: string) => {
              const certificate = publicCertificateFor(saved, access === saved?.previous);
              if (!certificate || certificate.fingerprint !== fingerprint)
                return factorError("DB_FACTOR_CERTIFICATE_MISMATCH");
              return certificate;
            }
          }),
          confirm: (fingerprint) => confirm(owner, request.language, fingerprint),
          check: (fingerprint) => {
            assertSession();
            if (
              disposed ||
              expectedEpoch !== epoch ||
              expectedPreparation !== preparationEpoch ||
              (source === undefined && descriptorRevision(manifest()) !== revision)
            )
              return factorError("DB_FACTOR_CHANGED");
            if (!enrollment && method?.fingerprint !== fingerprint)
              return factorError("DB_FACTOR_CERTIFICATE_MISMATCH");
          }
        });
      } finally {
        preparing = false;
        preparingOwner = 0;
      }
    },
    prepare: async (
      owner: number,
      request: z.infer<typeof databaseFactorRequestSchema>,
      purpose: Grant["purpose"],
      override?: FactorManifest | null
    ) => {
      if (disposed || preparing || changing || !Number.isSafeInteger(owner) || owner < 1)
        return factorError("DB_FACTOR_CHANGED");
      const expectedEpoch = epoch,
        expectedPreparationEpoch = preparationEpoch,
        saved = override === undefined ? manifest() : override;
      const revision = descriptorRevision(saved);
      preparing = true;
      preparingOwner = owner;
      let material: FactorMaterial | null = null;
      let held: AccessMaterial | null = null;
      let certificate: PublicCertificate | undefined;
      try {
        clearGrants(owner);
        if (
          request.includePublicCertificate !== undefined &&
          (purpose !== "enroll" || request.kind !== "openpgp")
        )
          return factorError("DB_FACTOR_INVALID");
        const access = selectedAccess(saved, request.kind, request.previous);
        const descriptor = access && descriptorsOf(access).find((item) => item.kind === request.kind);
        if (request.previous && (purpose !== "unlock" || descriptor?.kind !== request.kind))
          return factorError("DB_FACTOR_CHANGED");
        if (purpose === "unlock" && !descriptor && (saved || request.kind !== "keyfile"))
          return factorError("DB_FACTOR_REQUIRED");
        if (
          purpose === "enroll" &&
          saved?.current.kind === "alternatives" &&
          descriptorsOf(saved.current).some((item) => item.kind === request.kind)
        )
          return factorError("DB_FACTOR_REMOVE_FIRST");
        const checkPreparation = () => {
          if (
            epoch !== expectedEpoch ||
            preparationEpoch !== expectedPreparationEpoch ||
            (override === undefined && descriptorRevision(manifest()) !== revision)
          )
            return factorError("DB_FACTOR_CHANGED");
        };
        if (request.removal) {
          if (
            purpose !== "enroll" ||
            request.kind !== "none" ||
            override !== undefined ||
            !saved ||
            saved.previous ||
            !session ||
            sessionOwner !== 0 ||
            request.removal.expectedRevision !== revision ||
            !isDeepStrictEqual(session.descriptor, saved.current)
          )
            return factorError("DB_FACTOR_CHANGED");
          const current = session;
          held = await retainedAccessMaterial(current, request.removal.kinds, (method) => {
            checkPreparation();
            if (session !== current) return factorError("DB_FACTOR_CHANGED");
            return unlockMethod(method, request.language);
          });
          checkPreparation();
          if (session !== current) return factorError("DB_FACTOR_CHANGED");
        } else {
          if (request.kind === "none") {
            // Password-only unlock can still be a recovery candidate. Enrollment
            // must always name the methods being removed, even for the last key.
            if (purpose !== "unlock") return factorError("DB_FACTOR_INVALID");
            material = { descriptor: { kind: "none" }, secret: null };
          } else if (purpose === "unlock" && descriptor) {
            material = await unlockMethod(descriptor, request.language);
          } else if (request.kind === "keyfile") {
            material = await keyFile(request.language, purpose === "enroll" && request.createFile === true);
          } else {
            if (!options.hardware) return factorError("DB_FACTOR_UNSUPPORTED");
            material = await options.hardware.enroll(request.kind, request.language, request.fingerprint);
            if (request.includePublicCertificate && material.descriptor.kind === "openpgp")
              certificate = await exportPublic(material.descriptor.fingerprint);
          }
          checkPreparation();
          if (material.descriptor.kind !== request.kind) return factorError("DB_FACTOR_INVALID");
          held = purpose === "unlock" && access ? openAccessMaterial(access, material) : material;
          if (held === material) material = null;
        }
        const token = randomUUID();
        const granted = held;
        const timer = setTimeout(() => {
          granted.secret?.fill(0);
          grants.delete(token);
        }, 300_000);
        timer.unref();
        grants.set(token, {
          token,
          owner,
          expires: now() + 300_000,
          material: granted,
          removal: Boolean(request.removal),
          certificate,
          revision,
          purpose,
          timer
        });
        held = null;
        return { token, kind: request.kind };
      } finally {
        preparing = false;
        preparingOwner = 0;
        material?.secret?.fill(0);
        held?.secret?.fill(0);
      }
    },
    cancel: (owner: number, token: string) => {
      const grant = grants.get(token);
      if (grant && grant.owner !== owner) return factorError("DB_FACTOR_CHANGED");
      if (grant) clearTimeout(grant.timer);
      grant?.material.secret?.fill(0);
      grants.delete(token);
      return null;
    },
    importPassword: (
      owner: number,
      password: string,
      token: string | undefined,
      saved: FactorManifest | null
    ) => {
      if (!saved) {
        if (token) return factorError("DB_FACTOR_CHANGED");
        return password;
      }
      if (!token) return factorError("DB_FACTOR_REQUIRED");
      const grant = materialFor(owner, token, "unlock");
      if (grant.revision !== descriptorRevision(saved)) return factorError("DB_FACTOR_CHANGED");
      return compositePassword(password, grant.material);
    },
    unlockPassword: (owner: number, password: string, token?: string) => {
      if (token) {
        const grant = materialFor(owner, token, "unlock");
        if (grant.revision !== descriptorRevision(manifest())) return factorError("DB_FACTOR_CHANGED");
        releaseSession();
        session = copyAccessMaterial(grant.material);
        sessionOwner = owner;
        sessionExpires = now() + 120_000;
        sessionTimer = setTimeout(releaseSession, 120_000);
        sessionTimer.unref();
      }
      if (session && sessionOwner === owner && sessionExpires > now())
        return compositePassword(password, session);
      if (session && sessionOwner !== owner && sessionExpires > now())
        return factorError("DB_FACTOR_REQUIRED");
      releaseSession();
      if ((manifest()?.current.kind ?? "none") !== "none") return factorError("DB_FACTOR_REQUIRED");
      return password;
    },
    authorized: async (beforeCleanup?: () => Promise<boolean>) => {
      clearTimeout(sessionTimer);
      sessionOwner = 0;
      sessionExpires = Infinity;
      clearGrants();
      if (beforeCleanup && !(await beforeCleanup())) return;
      const saved = manifest();
      if (saved?.previous && (session || saved.current.kind === "none")) {
        try {
          await writeFactorManifest(
            options.databasePath(),
            session && session.descriptor.kind !== "none"
              ? factorManifest(session.descriptor, undefined, saved.certificates)
              : null
          );
        } catch {
          /* Keep the public recovery candidates if cleanup fails. */
        }
      }
    },
    derive: (password: string) => {
      if (session) return compositePassword(password, session);
      if ((manifest()?.current.kind ?? "none") !== "none") return factorError("DB_FACTOR_REQUIRED");
      return password;
    },
    change: async (
      owner: number,
      token: string,
      password: string,
      revision: string,
      rekey: (oldKey: string, newKey: string) => Promise<void>,
      prepareBackups?: (
        oldKey: string,
        newKey: string,
        final: FactorManifest | null,
        transitional: FactorManifest | null
      ) => Promise<void>
    ) => {
      if (disposed || changing) return factorError("DB_FACTOR_CHANGED");
      const grant = materialFor(owner, token, "enroll");
      const saved = manifest();
      if (grant.revision !== revision || descriptorRevision(saved) !== revision)
        return factorError("DB_FACTOR_CHANGED");
      if (!session && saved?.current && saved.current.kind !== "none")
        return factorError("DB_FACTOR_REQUIRED");
      const oldDescriptor = session?.descriptor ?? { kind: "none" };
      const oldKey = session ? compositePassword(password, session) : password;
      const expectedEpoch = epoch,
        databasePath = options.databasePath();
      // An accepted rekey owns its material until completion. Losing the requesting
      // window may clear its grant, but must not corrupt a committed session key.
      const material = grant.removal
        ? copyAccessMaterial(grant.material)
        : updatedAccessMaterial(session, grant.material);
      const newKey = compositePassword(password, material);
      changing = material;
      clearTimeout(grant.timer);
      // The previous descriptor contains no secret. If the atomic SQLite rekey is
      // interrupted, either credential can be tried, only the actual file key works.
      // Replacing a card must respect the new opt-out even if the same card was selected.
      const selectedPgp = grant.removal ? undefined : pgpMethod(grant.material.descriptor);
      const certificates = (saved?.certificates ?? []).filter(
        (cert) => cert.fingerprint !== selectedPgp?.fingerprint
      );
      if (grant.certificate) certificates.push(grant.certificate);
      const final =
        material.descriptor.kind === "none"
          ? null
          : factorManifest(material.descriptor, undefined, certificates);
      const rekeyNeeded = oldKey !== newKey;
      let committed = false;
      try {
        const transitional = rekeyNeeded
          ? factorManifest(material.descriptor, oldDescriptor, certificates)
          : final;
        if (prepareBackups) {
          await prepareBackups(oldKey, newKey, final, transitional);
          if (epoch !== expectedEpoch || descriptorRevision(manifest()) !== revision)
            return factorError("DB_FACTOR_CHANGED");
        }
        await writeFactorManifest(databasePath, transitional);
        if (rekeyNeeded) {
          if (epoch !== expectedEpoch) return factorError("DB_FACTOR_CHANGED");
          await rekey(oldKey, newKey);
        }
        committed = true;
        // A reset or shutdown during native I/O must not resurrect the session.
        // Finish the accepted commit, retaining both public recovery candidates.
        if (epoch === expectedEpoch) {
          releaseSession();
          session = copyAccessMaterial(material);
          sessionExpires = Infinity;
          // Failure to trim the public recovery descriptor does not undo a successful
          // cryptographic change. Its presence is reported and both paths stay usable.
          // A managed change keeps both candidates until backups are published.
          // The profile service then finalizes through authorized(), as on restart.
          if (rekeyNeeded && !prepareBackups)
            try {
              await writeFactorManifest(databasePath, final);
            } catch {
              /* Recoverable pending descriptor. */
            }
        }
      } finally {
        material.secret?.fill(0);
        changing = null;
        // A native rekey can commit before reporting an I/O failure. Retain both
        // public descriptors until an actual successful unlock resolves the state.
        if (committed) clearGrants();
        else if (epoch === expectedEpoch && grants.get(token) === grant) {
          grant.timer = setTimeout(
            () => {
              grant.material.secret?.fill(0);
              grants.delete(token);
            },
            Math.max(1, grant.expires - now())
          );
          grant.timer.unref();
        }
      }
      return { oldKey, newKey };
    },
    releaseOwner: (owner: number) => {
      if (preparingOwner === owner) {
        preparationEpoch++;
        options.hardware?.cancel?.();
      }
      clearGrants(owner);
      if (sessionOwner === owner) releaseSession();
    },
    reset: () => {
      epoch++;
      if (preparingOwner) options.hardware?.cancel?.();
      changing?.secret?.fill(0);
      clearGrants();
      releaseSession();
    },
    dispose: () => {
      epoch++;
      disposed = true;
      changing?.secret?.fill(0);
      clearGrants();
      releaseSession();
      options.hardware?.dispose();
    }
  };
}

import type { DatabaseFactorFault } from "../../shared/application/database-factor-contract";

// Only machine status records have stable meanings across GnuPG versions and languages.
// The upper bits of a libgpg-error number identify its source.
const gpgFaults = new Map<number, DatabaseFactorFault>([
  [99, "DB_FACTOR_CANCELLED"],
  [198, "DB_FACTOR_CANCELLED"],
  [277, "DB_FACTOR_CANCELLED"],
  [62, "DB_FACTOR_TIMEOUT"],
  [87, "DB_FACTOR_PGP_PIN"],
  [130, "DB_FACTOR_PGP_PIN_BLOCKED"],
  [85, "DB_FACTOR_PIN_DIALOG"],
  [86, "DB_FACTOR_PIN_DIALOG"],
  [77, "DB_FACTOR_PGP_UNAVAILABLE"],
  [78, "DB_FACTOR_PGP_UNAVAILABLE"],
  [110, "DB_FACTOR_CERTIFICATE_CARD"],
  [112, "DB_FACTOR_CERTIFICATE_CARD"]
]);
export function gpgFault(status: string): DatabaseFactorFault {
  for (const line of status.split(/\r?\n/)) {
    const record = /^\[GNUPG:\] (?:ERROR|FAILURE) \S+ (\d{1,10})(?:_\w+)?(?:\s|$)/.exec(line);
    if (record) {
      const fault = gpgFaults.get(Number(record[1]) & 0xffff);
      if (fault) return fault;
    }
    if (/^\[GNUPG:\] (?:SC_OP_FAILURE 1|CANCELED_BY_USER)(?:\s|$)/.test(line)) return "DB_FACTOR_CANCELLED";
    if (/^\[GNUPG:\] SC_OP_FAILURE 2(?:\s|$)/.test(line)) return "DB_FACTOR_PGP_PIN";
  }
  return "DB_FACTOR_DEVICE";
}

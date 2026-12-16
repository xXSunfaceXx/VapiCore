import { sanitizeLogMetaValue, sanitizeLogText } from "../log-sanitizer";

type DiagnosticDirectories = { application?: string; profile?: string; logs?: string };
const sensitiveKeys = [
  "pin",
  "fingerprint",
  "keygrip",
  "credential",
  "credentialid",
  "serial",
  "serialnumber",
  "privatekey",
  "recoverycode",
  "recoverycodes",
  "user",
  "username",
  "userid",
  "uid",
  "gid",
  "homedir",
  "homedirectory",
  "hostname",
  "computername",
  "machinename",
  "volumename",
  "volumelabel",
  "drivename",
  "drive",
  "servername",
  "sharename",
  "email",
  "ip",
  "ipaddress",
  "homedrive",
  "userprofile",
  "computer",
  "host",
  "volume",
  "server",
  "share"
];
const pathPattern =
  /(?:[a-z][a-z\d+.-]*:\/\/|file:|^\/|(?<![\p{L}\p{N}_./\\])(?:[a-z]:(?=\S)|\\|\/\/|\/(?!\s)|~[\p{L}\p{N}_.-]*\/|\.{1,2}[\\/]))[^\r\n]*/gimu;
const normalize = (value: string) => value.replace(/\\/g, "/").replace(/\/+$/, "");
const sourcePath =
  /^(?:src|dist|desktop|\.runtime|node_modules)\/(?:[\w@.+-]+\/)*[\w@.+-]+\.(?:[cm]?js|jsx|tsx?|css|html|map)$/;

export function createDiagnosticSanitizer(directories: DiagnosticDirectories = {}) {
  const roots = Object.entries(directories)
    .filter((entry): entry is [keyof DiagnosticDirectories, string] => Boolean(entry[1]))
    .map(([label, directory]) => ({ label, directory: normalize(directory) }))
    .sort((first, second) => second.directory.length - first.directory.length);
  const redactPath = (raw: string): string => {
    const coordinate = raw.match(/:\d+(?::\d+)?$/)?.[0] ?? "";
    let filename = coordinate ? raw.slice(0, -coordinate.length) : raw;
    if (/^[a-z][a-z\d+.-]*:\/\//i.test(filename) || /^file:/i.test(filename)) {
      try {
        const url = new URL(filename);
        if (url.protocol !== "file:" || (url.hostname && url.hostname !== "localhost")) return "[url]";
        filename = decodeURIComponent(url.pathname);
        if (/^\/[a-z]:\//i.test(filename)) filename = filename.slice(1);
      } catch {
        return "[url]";
      }
    }
    filename = normalize(filename);
    for (const root of roots) {
      const windows = /^[a-z]:\//i.test(root.directory) || root.directory.startsWith("//");
      const comparison = windows ? filename.toLowerCase() : filename;
      const prefix = windows ? root.directory.toLowerCase() : root.directory;
      if (comparison !== prefix && !comparison.startsWith(prefix + "/")) continue;
      const relative = filename.slice(root.directory.length).replace(/^\//, "");
      if (relative.split("/").some((segment) => segment === "..")) return "[path]" + coordinate;
      if (root.label === "application" && sourcePath.test(relative)) return "[app]/" + relative + coordinate;
      return (
        "[" +
        (root.label === "application" ? "app" : root.label) +
        "]" +
        (relative ? "/[file]" : "") +
        coordinate
      );
    }
    return "[path]" + coordinate;
  };
  const text = (input: string, maxLength = 24000): string => {
    const bounded = String(input ?? "").slice(0, Math.max(1000, maxLength * 2));
    const redacted = bounded.replace(pathPattern, (raw) => {
      const suffix = raw.match(/[)\]}'"\s]+$/)?.[0] ?? "";
      return redactPath(suffix ? raw.slice(0, -suffix.length) : raw) + suffix;
    });
    return sanitizeLogText(redacted, maxLength);
  };
  const metadata = (value: unknown) => sanitizeLogMetaValue(value, { text, sensitiveKeys });
  return { text, metadata };
}

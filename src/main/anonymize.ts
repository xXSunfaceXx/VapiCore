export const anonymizePathLike = (value: string) =>
  value
    .replace(/\/home\/[^/\s]+/gi, "/home/<user>")
    .replace(/\/Users\/[^/\s]+/gi, "/Users/<user>")
    .replace(/([A-Za-z]:\\Users\\)[^\\\s]+/g, "$1<user>")
    .replace(/([A-Za-z]:\\Documents and Settings\\)[^\\\s]+/g, "$1<user>");

export const anonymizeUrls = (value: string) =>
  value.replace(/https?:\/\/[^\s"]+/gi, (rawUrl) => {
    try {
      const parsed = new URL(rawUrl);
      const trimmedPath = parsed.pathname.split("/").filter(Boolean).slice(0, 4).join("/");
      const safePath = trimmedPath ? `/${trimmedPath}` : "/";
      return `${parsed.protocol}//${parsed.host}${safePath}`;
    } catch {
      return "<url>";
    }
  });

export const anonymizeSensitiveTokens = (value: string) =>
  value
    .replace(/(?<![A-Z0-9._%+-])[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "<email>")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi, "<uuid>")
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|[A-Za-z0-9_-]{40,})\b/g, "<token>")
    .replace(/\b[0-9a-f]{32,}\b/gi, "<hex>");

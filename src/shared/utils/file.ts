export const sanitizeFileSegment = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/[^\w\s.-]/g, "")
    .trim()
    .replace(/\s+/g, "_")
    .slice(0, 90) || "export";

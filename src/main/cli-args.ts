export const readArgValue = (argv: string[], flag: string) => {
  for (let idx = 0; idx < argv.length; idx += 1) {
    const current = argv[idx];
    if (!current) continue;
    if (current === flag) {
      const next = argv[idx + 1]?.trim();
      if (next && !next.startsWith("--")) return next;
      return "";
    }
    if (current.startsWith(`${flag}=`)) {
      return current.slice(flag.length + 1).trim();
    }
  }
  return "";
};

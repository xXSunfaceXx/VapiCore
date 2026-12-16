export function formatApplicationVersion(version: string): string {
  const beta = /^(\d+\.\d+)\.(\d+)-beta(?:\.(\d+))?$/.exec(version);
  if (!beta) return `v${version}`;
  const [, series, patch, iteration] = beta;
  return `v${series}${patch === "0" ? "" : `.${patch}`} Beta${iteration ? ` ${iteration}` : ""}`;
}

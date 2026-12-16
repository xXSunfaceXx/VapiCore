export const PORTABLE_LAYOUT_VERSION = 1;
export const PORTABLE_DATA_DIRECTORY = "VapiCore_Data";
export const LEGACY_PORTABLE_DATA_DIRECTORY = "VapiCore2_Data";
export const PORTABLE_LAYOUT_MARKER = "vapicore-portable.json";
export const portableDirectoryNames = {
  "linux-x64": "Linux-x64",
  "linux-arm64": "Linux-arm64",
  "win32-x64": "Windows-x64",
  "win32-arm64": "Windows-arm64"
} as const;

export type PortableTarget = keyof typeof portableDirectoryNames;

export const portableLayoutMarker = (target: PortableTarget) => ({
  version: PORTABLE_LAYOUT_VERSION,
  target,
  dataDirectory: `../${PORTABLE_DATA_DIRECTORY}`
});

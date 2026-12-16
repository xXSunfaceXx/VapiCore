// Keep this compatible with older Node installations. No npm dependencies yet.
const [major, minor] = process.versions.node.split(".").map(Number);
if (
  process.platform !== process.argv[2] ||
  process.arch !== process.argv[3] ||
  !(major >= 24 || (major === 22 && minor >= 13))
)
  process.exitCode = 1;

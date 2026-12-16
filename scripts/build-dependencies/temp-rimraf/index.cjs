const fs = require("node:fs");
const path = require("node:path");

// temp passes the paths it created to these two methods, with maxBusyTries for Windows.
function cleanupPath(target) {
  const resolved = path.resolve(target);
  if (!path.isAbsolute(target) || resolved === path.parse(resolved).root) {
    throw new TypeError("Expected the absolute path of a temporary file or directory.");
  }
  return resolved;
}

function options({ maxBusyTries }) {
  return { recursive: true, force: true, maxRetries: maxBusyTries };
}

function remove(target, settings, callback) {
  fs.rm(cleanupPath(target), options(settings), callback);
}

remove.sync = (target, settings) => fs.rmSync(cleanupPath(target), options(settings));
module.exports = remove;

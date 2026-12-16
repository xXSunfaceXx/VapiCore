const path = require("node:path");
const { fileURLToPath } = require("node:url");

const isLocalRendererAsset = (url, rendererDirectory) => {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "file:" || parsed.hostname) return false;
    const relative = path.relative(rendererDirectory, fileURLToPath(parsed));
    return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
  } catch {
    return false;
  }
};

const applyRendererSecurity = (session, rendererDirectory) => {
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
  session.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !isLocalRendererAsset(details.url, rendererDirectory) });
  });
};

module.exports = { isLocalRendererAsset, applyRendererSecurity };

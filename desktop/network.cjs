const isAtfRequest = (address, method) => {
  try {
    const url = new URL(address);
    const flavorPath = /^\/flavors?\/([^/]+)\/?$/.exec(url.pathname);
    const slug = flavorPath ? decodeURIComponent(flavorPath[1]) : null;
    const flavorPage =
      slug &&
      slug.length <= 512 &&
      !/[\\/]/.test(slug) &&
      [...slug].every((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127);
    return (
      url.protocol === "https:" &&
      ["alltheflavors.com", "www.alltheflavors.com"].includes(url.hostname) &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.search &&
      !url.hash &&
      ((method === "POST" && url.pathname === "/api") || (method === "GET" && Boolean(flavorPage)))
    );
  } catch {
    return false;
  }
};
const createAtfTransport = (session) => {
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
  session.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !isAtfRequest(details.url, details.method) });
  });
  return (input, options = {}) => {
    const address = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!isAtfRequest(address, options.method)) return Promise.reject(new Error("ATF request denied."));
    return session.fetch(address, { ...options, redirect: "manual", credentials: "omit", cache: "no-store" });
  };
};
module.exports = { isAtfRequest, createAtfTransport };

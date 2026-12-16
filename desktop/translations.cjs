const { dialog } = require("electron");
exports.createTranslationPorts = (getWindow) => {
  const show = (method, options) => {
    const parent = getWindow();
    return parent && !parent.isDestroyed() ? dialog[method](parent, options) : dialog[method](options);
  };
  return {
    pickImport: async (title) => {
      const result = await show("showOpenDialog", {
        title,
        properties: ["openFile"],
        filters: [{ name: "JSON", extensions: ["json"] }]
      });
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    pickExport: async ({ title, name }) => {
      const result = await show("showSaveDialog", {
        title,
        defaultPath: name,
        filters: [{ name: "JSON", extensions: ["json"] }],
        properties: ["createDirectory", "showOverwriteConfirmation"]
      });
      return result.canceled ? null : (result.filePath ?? null);
    }
  };
};

const path = require("node:path");
const { renderRecipeCard } = require("./recipe-qr-card.cjs");
const { createQrClipboard } = require("./qr-clipboard.cjs");
const { dialog, shell, utilityProcess, clipboard } = require("electron");
const {
  createImportParserService,
  parseRecipeTextInUtility,
  detectImportInUtility,
  renderRecipeQrInUtility,
  ingredientQrCaption,
  recipeQrTexts,
  exchangeTexts
} = require("../dist/core/index.cjs");
exports.createExchangePorts = (getWindow, translate) => {
  const children = new Set();
  let renderLifetime = new AbortController();
  const parser = createImportParserService({
    utilityModulePath: path.join(__dirname, "../dist/core/import-parser-utility.cjs"),
    forkUtility: (filename) => {
      const child = utilityProcess.fork(filename, [], { stdio: "ignore", serviceName: "VapiCore Import" });
      children.add(child);
      child.once("exit", () => children.delete(child));
      return child;
    }
  });
  const nativeDialog = (method, options) => {
    const parent = getWindow();
    return parent && !parent.isDestroyed() ? dialog[method](parent, options) : dialog[method](options);
  };
  const dictionary = (scope, bundle, language) =>
    Object.fromEntries(
      Object.keys(bundle.en).map((key) => [
        key,
        translate ? translate(scope, language, key) : (bundle[language] ?? bundle.en)[key]
      ])
    );
  const copy = (language) => dictionary("exchange", exchangeTexts, language);
  return {
    pickRecipeFolder: async (language) => {
      const result = await nativeDialog("showOpenDialog", {
        title: copy(language).chooseRecipeFolder,
        properties: ["openDirectory"]
      });
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    readRecipeClipboard: () => clipboard.readText(),
    pickQrImage: async (language) => {
      const labels = dictionary("recipe-qr", recipeQrTexts, language);
      const result = await nativeDialog("showOpenDialog", {
        title: labels["ui.recipeImport.qrTitle"],
        properties: ["openFile"],
        filters: [{ name: "PNG / JPEG / WebP", extensions: ["png", "jpg", "jpeg", "webp"] }]
      });
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    renderQr: async (text, card) => {
      const signal = renderLifetime.signal;
      const symbol = await renderRecipeQrInUtility(text, () => {
        const child = utilityProcess.fork(path.join(__dirname, "../dist/core/recipe-qr-utility.cjs"), [], {
          stdio: "ignore",
          serviceName: "VapiCore QR Export"
        });
        children.add(child);
        child.once("exit", () => children.delete(child));
        return child;
      });
      if (card.ingredient)
        return renderRecipeCard(
          symbol,
          ingredientQrCaption(card.ingredient, card.language, translate),
          signal
        );
      const totalLabel = translate("workflow", card.language, "ui.recipe.totalFlavorPercent");
      return renderRecipeCard(symbol, { ...card, totalLabel }, signal);
    },
    copyQr: createQrClipboard(),
    pickImport: async (kind, language) => {
      const labels = copy(language);
      const title =
        labels[
          kind === "recipe-file"
            ? "ui.native.recipeImport"
            : kind === "stash-atf"
              ? "ui.native.atfImport"
              : kind === "stash-elr"
                ? "ui.native.elrImport"
                : "ui.native.vccImport"
        ];
      const filter =
        labels[
          kind === "recipe-file"
            ? "ui.native.recipeFiles"
            : kind === "stash-atf"
              ? "ui.native.atfFiles"
              : kind === "stash-elr"
                ? "ui.native.elrFiles"
                : "ui.native.vccFiles"
        ];
      const result = await nativeDialog("showOpenDialog", {
        title: kind === "auto" ? labels.importTitle : title,
        properties: ["openFile"],
        filters: [
          {
            name: kind === "auto" ? "JSON / CSV" : filter,
            extensions: kind === "stash-vcc" ? ["csv"] : ["json", "csv"]
          }
        ]
      });
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    detectFile: (filename) =>
      detectImportInUtility(filename, () => {
        const child = utilityProcess.fork(
          path.join(__dirname, "../dist/core/import-detection-utility.cjs"),
          [],
          { stdio: "ignore", serviceName: "VapiCore Import Detection" }
        );
        children.add(child);
        child.once("exit", () => children.delete(child));
        return child;
      }),
    parseText: (text) =>
      parseRecipeTextInUtility(text, () => {
        const child = utilityProcess.fork(path.join(__dirname, "../dist/core/recipe-text-utility.cjs"), [], {
          stdio: "ignore",
          serviceName: "VapiCore Recipe Import"
        });
        children.add(child);
        child.once("exit", () => children.delete(child));
        return child;
      }),
    parseFile: (task) =>
      task.kind === "stash-template"
        ? parser.parseTemplateIngredients(task.filePath)
        : task.kind === "recipe-template"
          ? parser.parseTemplateRecipes(task.filePath)
          : task.kind === "recipe-file"
            ? parser.parseRecipeFile(task.filePath)
            : task.kind === "stash-atf"
              ? parser.parseAtfStash(task.filePath)
              : task.kind === "stash-elr"
                ? parser.parseElrStash(task.filePath)
                : parser.parseVccStash(task.filePath),
    pickExport: async ({ name, extension, language }) => {
      if (extension === "pair") {
        const result = await nativeDialog("showOpenDialog", {
          title: copy(language).export,
          buttonLabel: copy(language)["ui.native.exportHere"],
          properties: ["openDirectory", "createDirectory"]
        });
        return result.canceled ? null : (result.filePaths[0] ?? null);
      }
      const result = await nativeDialog("showSaveDialog", {
        ...(extension === "tar.gz" ? {} : { title: copy(language).export }),
        defaultPath: name,
        filters: [{ name: extension.toUpperCase(), extensions: [extension === "tar.gz" ? "gz" : extension] }]
      });
      return result.canceled ? null : (result.filePath ?? null);
    },
    openExternal: (address) => shell.openExternal(address),
    cancelParsing: () => {
      renderLifetime.abort();
      renderLifetime = new AbortController();
      for (const child of children) child.kill();
      children.clear();
    }
  };
};

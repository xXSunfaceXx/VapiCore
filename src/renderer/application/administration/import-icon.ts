import {
  categoryIconFileTypes,
  categoryIconExtensionSchema,
  MAX_CATEGORY_ICON_SOURCE_BYTES
} from "../../../shared/application/administration-contract";

const ACCEPTED_IMAGE_TYPES = new Set<string>(Object.values(categoryIconFileTypes));
const CATEGORY_ICON_OUTPUT_SIZE_PX = 64;
const MAX_CATEGORY_ICON_SOURCE_DIMENSION_PX = 8192;
export class CategoryIconImportError extends Error {
  constructor(readonly code: "empty" | "format" | "invalid" | "size" | "dimensions") {
    super(code);
  }
}
const isCustomCategoryIconDataUrl = (value: string) =>
  value.length <= 32768 && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
const hasExternalCssUrl = (value: string) => /url\(\s*(['"]?)(?!#)[^)]+\1\s*\)/i.test(value);
const hasDangerousInlineStyle = (value: string) =>
  /(?:javascript|https?|file):|@import|expression\s*\(/i.test(value) || hasExternalCssUrl(value);

export const sanitizeCategorySvgMarkup = (source: string) => {
  if (/<!DOCTYPE/i.test(source)) throw new CategoryIconImportError("invalid");
  const document = new DOMParser().parseFromString(source, "image/svg+xml");
  const root = document.documentElement;
  if (!root || root.localName.toLowerCase() !== "svg" || document.querySelector("parsererror")) {
    throw new CategoryIconImportError("invalid");
  }

  document
    .querySelectorAll(
      "script, foreignObject, iframe, object, embed, image, use, style, link, meta, audio, video, animate, animateMotion, animateTransform, set"
    )
    .forEach((node) => node.remove());

  for (const element of Array.from(document.querySelectorAll("*"))) {
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim();
      if (
        name.startsWith("on") ||
        name === "href" ||
        name === "xlink:href" ||
        (name === "style" && hasDangerousInlineStyle(value)) ||
        hasExternalCssUrl(value)
      ) {
        element.removeAttribute(attribute.name);
      }
    }
  }

  return new XMLSerializer().serializeToString(root);
};

const resolveFileKind = (file: File) => {
  const mimeType = String(file.type ?? "")
    .trim()
    .toLowerCase()
    .split(";", 1)[0];
  if (mimeType) return ACCEPTED_IMAGE_TYPES.has(mimeType) ? mimeType : "";
  const extension = categoryIconExtensionSchema.safeParse(file.name.trim().toLowerCase().split(".").pop());
  return extension.success ? categoryIconFileTypes[extension.data] : "";
};

export const selectedCategoryIconFile = (extension: keyof typeof categoryIconFileTypes, base64: string) => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return new File([bytes], "icon." + extension, { type: categoryIconFileTypes[extension] });
};

const loadImage = (source: Blob) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    const reader = new FileReader();
    const cleanup = () => {
      clearTimeout(timeout);
      image.onload = null;
      image.onerror = null;
      reader.onload = null;
      reader.onerror = null;
    };
    const fail = () => {
      cleanup();
      if (reader.readyState === FileReader.LOADING) reader.abort();
      image.src = "";
      reject(new CategoryIconImportError("invalid"));
    };
    const timeout = setTimeout(fail, 10000);
    image.onload = () => {
      cleanup();
      resolve(image);
    };
    image.onerror = fail;
    reader.onerror = fail;
    reader.onload = () => {
      if (typeof reader.result !== "string") fail();
      else image.src = reader.result;
    };
    reader.readAsDataURL(source);
  });

export const importCategoryIconFile = async (file: File) => {
  if (!file || file.size <= 0) throw new CategoryIconImportError("empty");
  if (file.size > MAX_CATEGORY_ICON_SOURCE_BYTES) throw new CategoryIconImportError("size");
  const fileKind = resolveFileKind(file);
  if (!fileKind) throw new CategoryIconImportError("format");

  const source =
    fileKind === "image/svg+xml"
      ? new Blob([sanitizeCategorySvgMarkup(await file.text())], { type: "image/svg+xml" })
      : file;
  const image = await loadImage(source);
  const width = Math.max(0, Math.trunc(image.naturalWidth));
  const height = Math.max(0, Math.trunc(image.naturalHeight));
  if (!width || !height) throw new CategoryIconImportError("invalid");
  if (width > MAX_CATEGORY_ICON_SOURCE_DIMENSION_PX || height > MAX_CATEGORY_ICON_SOURCE_DIMENSION_PX) {
    throw new CategoryIconImportError("dimensions");
  }

  const canvas = document.createElement("canvas");
  canvas.width = CATEGORY_ICON_OUTPUT_SIZE_PX;
  canvas.height = CATEGORY_ICON_OUTPUT_SIZE_PX;
  const context = canvas.getContext("2d");
  if (!context) throw new CategoryIconImportError("invalid");

  const scale = Math.min(CATEGORY_ICON_OUTPUT_SIZE_PX / width, CATEGORY_ICON_OUTPUT_SIZE_PX / height);
  const drawWidth = Math.max(1, Math.round(width * scale));
  const drawHeight = Math.max(1, Math.round(height * scale));
  const drawX = Math.round((CATEGORY_ICON_OUTPUT_SIZE_PX - drawWidth) / 2);
  const drawY = Math.round((CATEGORY_ICON_OUTPUT_SIZE_PX - drawHeight) / 2);
  context.clearRect(0, 0, CATEGORY_ICON_OUTPUT_SIZE_PX, CATEGORY_ICON_OUTPUT_SIZE_PX);
  context.drawImage(image, drawX, drawY, drawWidth, drawHeight);
  const dataUrl = canvas.toDataURL("image/png");
  canvas.width = 0;
  canvas.height = 0;
  if (!isCustomCategoryIconDataUrl(dataUrl)) throw new CategoryIconImportError("invalid");
  return dataUrl;
};

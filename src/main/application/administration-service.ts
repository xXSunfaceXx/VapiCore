import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { readBoundedFile } from "../bounded-file";
import type { VapiDB } from "../db";
import { normalizeManufacturerIdentityLabel } from "../../shared/manufacturer";
import {
  manufacturerPreferencesSchema,
  manufacturerContextSchema,
  manufacturerCommandSchema,
  manufacturerEnabled,
  MAX_CATEGORY_ICON_SOURCE_BYTES,
  categoryIconExtensionSchema,
  categoryAdministrationSchema,
  categoryAdministrationCommandSchema,
  categoryIconsSchema,
  categoryIconLibrarySchema
} from "../../shared/application/administration-contract";
import { findBundledCategoryIcon } from "../../shared/category-catalog";
import { owner, ProfileServiceError, type ProfileCommandContext } from "./profile-command-context";
import { storageConflict } from "./storage-service";

export type CategoryIconPicker = (
  owner: number,
  title: string,
  filter: { name: string; extensions: string[] }
) => Promise<string | null>;

export function createCategoryIconPicker(
  deps: ProfileCommandContext & {
    pick?: CategoryIconPicker;
    title: () => string;
    epoch: () => number;
  }
) {
  let busy = false;
  return async (ownerId: number, current: () => boolean) => {
    if (!deps.pick) throw new ProfileServiceError("PROFILE_OPERATION_FAILED");
    if (busy) throw new ProfileServiceError("WORKSPACE_BUSY");
    busy = true;
    try {
      const source = await deps.run(() => {
        if (!current()) throw new ProfileServiceError("PROFILE_NOT_READY");
        return { db: deps.requireDatabase(), epoch: deps.epoch(), title: deps.title() };
      });
      const extensions = [...categoryIconExtensionSchema.options];
      const name = extensions.map((ext) => (ext === "webp" ? "WebP" : ext.toUpperCase())).join(", ");
      const filename = await deps.pick(owner(ownerId), source.title, { name, extensions });
      if (!filename) return null;
      return await deps.run(() => {
        if (!current() || source.epoch !== deps.epoch() || source.db !== deps.requireDatabase())
          throw new ProfileServiceError("PROFILE_NOT_READY");
        const extension = categoryIconExtensionSchema.safeParse(
          path.extname(filename).slice(1).toLowerCase()
        );
        if (!path.isAbsolute(filename) || !extension.success) return { error: "format" } as const;
        if (fs.lstatSync(filename).size > MAX_CATEGORY_ICON_SOURCE_BYTES) return { error: "size" } as const;
        const bytes = readBoundedFile(filename, MAX_CATEGORY_ICON_SOURCE_BYTES);
        return { extension: extension.data, base64: bytes.toString("base64") };
      });
    } finally {
      busy = false;
    }
  };
}

const manufacturerKey = "flat_manufacturers_v1";
const iconsKey = "flat_category_icons_v1";
const iconLibraryKey = "flat_category_icon_library_v1";
const revision = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const readManufacturers = (db: VapiDB) =>
  manufacturerPreferencesSchema.parse(
    JSON.parse(db.getAppState(manufacturerKey) ?? '{"enabled":null,"custom":[]}')
  );
export const readCategoryIcons = (db: VapiDB) =>
  categoryIconsSchema.parse(JSON.parse(db.getAppState(iconsKey) ?? "{}"));

export function getManufacturerContext(db: VapiDB) {
  const preferences = readManufacturers(db);
  const directory = new Map<string, { code: string; name: string; custom: boolean; enabled: boolean }>();
  for (const vendor of db.listAtfCatalogVendors()) {
    const code = normalizeManufacturerIdentityLabel(
      vendor.vendor_abbr?.trim() || vendor.vendor_name?.trim() || ""
    );
    if (code)
      directory.set(code, {
        code,
        name: vendor.vendor_name?.trim() || code,
        custom: false,
        enabled: manufacturerEnabled(code, preferences.enabled)
      });
  }
  for (const vendor of preferences.custom)
    directory.set(vendor.code, {
      ...vendor,
      custom: true,
      enabled: manufacturerEnabled(vendor.code, preferences.enabled)
    });
  const entries = [...directory.values()].sort(
    (left, right) =>
      Number(right.custom) - Number(left.custom) ||
      left.code.localeCompare(right.code, "en", { sensitivity: "base", numeric: true })
  );
  return manufacturerContextSchema.parse({ revision: revision([preferences, entries]), entries });
}

export function changeManufacturer(db: VapiDB, input: unknown) {
  const command = manufacturerCommandSchema.parse(input);
  return db.runIdempotentMutation("flat-manufacturers", command.operationId, command, () => {
    const current = getManufacturerContext(db);
    if (current.revision !== command.revision) throw storageConflict();
    const preferences = readManufacturers(db);
    const change = command.change;
    if (change.kind === "all") preferences.enabled = change.enabled ? null : [];
    else if (change.kind === "save") {
      if (preferences.custom.length >= 1000 && !preferences.custom.some((row) => row.code === change.code))
        throw new Error("Invalid administration change.");
      preferences.custom = preferences.custom
        .filter((row) => row.code !== change.code)
        .concat({ code: change.code, name: change.name || change.code });
      const enabled =
        change.enabled ?? current.entries.find((row) => row.code === change.code)?.enabled ?? true;
      if (preferences.enabled !== null || !enabled) {
        const selected = new Set(preferences.enabled ?? current.entries.map((row) => row.code));
        if (enabled) selected.add(change.code);
        else selected.delete(change.code);
        preferences.enabled = [...selected].sort();
      }
    } else {
      const entry = current.entries.find((row) => row.code === change.code);
      if (!entry || (change.kind === "delete" && !entry.custom)) throw storageConflict();
      if (change.kind === "delete") {
        preferences.custom = preferences.custom.filter((row) => row.code !== change.code);
        if (preferences.enabled !== null)
          preferences.enabled = preferences.enabled.filter((code) => code !== change.code);
      } else {
        const enabled = new Set(preferences.enabled ?? current.entries.map((row) => row.code));
        if (change.enabled) enabled.add(change.code);
        else enabled.delete(change.code);
        preferences.enabled = current.entries.every((row) => enabled.has(row.code))
          ? null
          : [...enabled].sort();
      }
    }
    db.setAppState(manufacturerKey, JSON.stringify(manufacturerPreferencesSchema.parse(preferences)));
    return getManufacturerContext(db);
  });
}

export function getCategoryAdministration(db: VapiDB) {
  const catalog = db.getCategoryCatalog();
  const icons = readCategoryIcons(db);
  const library = categoryIconLibrarySchema.parse(JSON.parse(db.getAppState(iconLibraryKey) ?? "{}"));
  // Existing assigned images are available immediately; reads do not migrate the profile.
  for (const dataUrl of Object.values(icons)) library[revision(dataUrl)] = dataUrl;
  return categoryAdministrationSchema.parse({
    revision: revision([catalog, icons, library]),
    catalog,
    icons,
    library
  });
}

export function validCategoryPng(dataUrl: string) {
  const base64 = dataUrl.slice("data:image/png;base64,".length);
  const bytes = Buffer.from(base64, "base64");
  return (
    bytes.length >= 45 &&
    bytes.toString("base64") === base64 &&
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
    bytes.readUInt32BE(8) === 13 &&
    bytes.toString("ascii", 12, 16) === "IHDR" &&
    bytes.readUInt32BE(16) === 64 &&
    bytes.readUInt32BE(20) === 64 &&
    bytes.toString("hex", bytes.length - 12) === "0000000049454e44ae426082"
  );
}

export function changeCategoryAdministration(db: VapiDB, input: unknown) {
  const command = categoryAdministrationCommandSchema.parse(input);
  return db.runIdempotentMutation("flat-categories", command.operationId, command, () => {
    const current = getCategoryAdministration(db);
    if (current.revision !== command.revision) throw storageConflict();
    const change = command.change;
    if (change.kind === "add" && current.catalog.entries.length >= 512)
      throw new Error("Invalid administration change.");
    if (change.kind === "reset" && change.expectedRevision !== current.catalog.revision)
      throw storageConflict();
    const icons = { ...current.icons };
    const library = { ...current.library };
    if (
      change.kind !== "add" &&
      change.kind !== "reset" &&
      change.kind !== "deleteIcon" &&
      !current.catalog.entries.some((row) => row.id === change.id)
    )
      throw storageConflict();
    if (change.kind === "add" && current.catalog.entries.some((row) => row.id === change.id))
      throw storageConflict();
    if (change.kind === "deleteIcon") {
      const dataUrl = library[change.iconId];
      if (!dataUrl) throw storageConflict();
      delete library[change.iconId];
      for (const [id, source] of Object.entries(icons)) {
        if (source !== dataUrl) continue;
        delete icons[id];
        if (
          current.catalog.entries.some(
            (entry) => entry.id === id && entry.iconFile === "custom-category-icon:" + id
          )
        )
          db.changeCategoryCatalog({ kind: "patch", id, patch: { iconFile: "" } });
      }
    } else if (change.kind === "upload" || change.kind === "reuseIcon") {
      const dataUrl = change.kind === "upload" ? change.dataUrl : library[change.iconId];
      if (!dataUrl || !validCategoryPng(dataUrl)) throw new Error("Invalid category image.");
      library[revision(dataUrl)] = dataUrl;
      categoryIconLibrarySchema.parse(library);
      icons[change.id] = dataUrl;
      db.changeCategoryCatalog({
        kind: "patch",
        id: change.id,
        patch: { iconFile: "custom-category-icon:" + change.id }
      });
    } else {
      if (change.kind === "patch" && change.patch.iconFile !== undefined) {
        const icon = change.patch.iconFile;
        if (icon !== "" && !findBundledCategoryIcon(icon)) throw new Error("Invalid category icon.");
        delete icons[change.id];
      }
      db.changeCategoryCatalog(change);
      if (change.kind === "delete") delete icons[change.id];
      if (change.kind === "reset") for (const id of Object.keys(icons)) delete icons[id];
    }
    db.setAppState(iconsKey, JSON.stringify(categoryIconsSchema.parse(icons)));
    db.setAppState(iconLibraryKey, JSON.stringify(categoryIconLibrarySchema.parse(library)));
    return getCategoryAdministration(db);
  });
}

import { normalizeIdentityText } from "./utils/text-normalize";

type ManufacturerAlias = {
  key: string;
  label: string;
};

const MANUFACTURER_ALIAS_ENTRIES: Array<[string[], ManufacturerAlias]> = [
  [["cap", "capella"], { key: "cap", label: "CAP" }],
  [["tfa", "tpa", "the flavor apprentice", "theflavorapprentice"], { key: "tpa", label: "TPA" }],
  [["fa", "flavourart", "flavorart"], { key: "fa", label: "FA" }],
  [["cf", "craft flavor", "craft flavour", "craftflavor", "craftflavour"], { key: "cf", label: "CF" }],
  [["inw", "inawera"], { key: "inw", label: "INW" }],
  [["flv", "flavorah"], { key: "flv", label: "FLV" }],
  [["wf", "wonder flavours", "wonder flavors"], { key: "wf", label: "WF" }],
  [["ssa", "sobucky", "sobucky super aromas", "sobucky super aromas ssa"], { key: "ssa", label: "SSA" }],
  [["ooo", "one on one", "oneonone"], { key: "ooo", label: "OOO" }],
  [["fw", "flavor west"], { key: "fw", label: "FW" }],
  [["mb", "molinberry", "molin berry"], { key: "mb", label: "MB" }],
  [["pur", "purilum"], { key: "pur", label: "PUR" }],
  [["lb", "liquid barn"], { key: "lb", label: "LB" }],
  [["vt", "vape train", "vapetrain", "vape train australia"], { key: "vt", label: "VT" }],
  [["dv", "delosi", "delosi flavors"], { key: "dv", label: "DV" }],
  [["dfs", "delosi flavor shack"], { key: "dfs", label: "DFS" }],
  [["cnv", "chef's flavours", "chefs flavours", "chefsflavours"], { key: "cnv", label: "CNV" }]
];

const aliasMap = new Map<string, ManufacturerAlias>();
const labelByKey = new Map<string, string>();

const normalizeIdentityPart = normalizeIdentityText;

for (const [aliases, manufacturer] of MANUFACTURER_ALIAS_ENTRIES) {
  labelByKey.set(manufacturer.key, manufacturer.label);
  for (const alias of aliases) {
    const normalized = normalizeIdentityPart(alias);
    if (normalized) aliasMap.set(normalized, manufacturer);
  }
}

export const normalizeManufacturerIdentityKey = (value: string) => {
  const normalized = normalizeIdentityPart(value);
  if (!normalized) return "";
  return aliasMap.get(normalized)?.key ?? normalized;
};

export const normalizeManufacturerIdentityLabel = (value: string) => {
  const normalized = normalizeIdentityPart(value);
  if (!normalized) return "";
  const alias = aliasMap.get(normalized);
  if (alias) return alias.label;
  const knownLabel = labelByKey.get(normalized);
  if (knownLabel) return knownLabel;
  const trimmed = value.trim();
  if (!trimmed) return "";
  return trimmed.replace(/\s+/g, " ");
};

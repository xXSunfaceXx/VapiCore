import { mixingChapters } from "./mixing-chapters";
import { libraryChapters } from "./library-chapters";
import { settingsChapters } from "./settings-chapters";
import { manualGroups } from "./model";

const all = [...mixingChapters, ...libraryChapters, ...settingsChapters];
const order = [
  "basics",
  "setup",
  "interface",
  "ingredients",
  "calculator",
  "base-calculator",
  "recipes",
  "premixes",
  "liquids",
  "labels",
  "packages",
  "storage",
  "shopping",
  "statistics",
  "aroma-map",
  "appearance",
  "language",
  "colors",
  "features",
  "manufacturers",
  "categories",
  "defaults",
  "exchange",
  "atf",
  "network",
  "database",
  "security",
  "backups",
  "reset",
  "debug"
];
export const manualChapters = manualGroups.flatMap((group) =>
  all.filter((chapter) => chapter.groupId === group).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
);

import { Show } from "solid-js";

const navigationIconPaths = {
  tabLabels: "navigation/Etiketten.svg",
  tabSettings: "navigation/Einstellungen.svg",
  tabStorage: "navigation/Lagermanager.svg",
  tabStatistics: "navigation/Statistik.svg",
  tabAromaMap: "navigation/Aromakarte.svg"
} as const;

export const iconPaths = {
  ...navigationIconPaths,
  copy: "vapicore/copy.svg",
  updateBell: "fluent/bell_high_contrast.svg",
  calculator: "fluent/cupcake_high_contrast.svg",
  ingredients: "fluent/dagger_high_contrast.svg",
  recipes: "fluent/card_index_dividers_high_contrast.svg",
  premixes: "fluent/baby_bottle_high_contrast.svg",
  liquids: "fluent/jar_high_contrast.svg",
  shopping: "fluent/heavy_dollar_sign_high_contrast.svg",
  statistics: "fluent/bar_chart_high_contrast.svg",
  settings: "fluent/gear_high_contrast.svg",
  collapse: "fluent/left_arrow_high_contrast.svg",
  expand: "fluent/right_arrow_high_contrast.svg",
  close: "fluent/cross_mark_high_contrast.svg",
  add: "actions/add.svg",
  search: "actions/search.svg",
  edit: "fluent/pencil_high_contrast.svg",
  save: "actions/save.svg",
  price: "actions/price.svg",
  down: "fluent/down_arrow_high_contrast.svg",
  up: "fluent/up_arrow_high_contrast.svg",
  remove: "fluent/wastebasket_high_contrast.svg",
  info: "fluent/information_high_contrast.svg",
  columns: "original/overview.svg",
  density: "original/sort.svg",
  reset: "actions/reset.svg",
  remix: "actions/context-remix.svg",
  import: "actions/import.svg",
  export: "actions/export.svg",
  exportQr: "actions/context-qr-export.svg",
  detach: "actions/context-detach.svg",
  baseCalculator: "actions/base-calculator.svg",
  recipeName: "actions/recipe-name.svg",
  steepDays: "actions/steep-days.svg",
  tags: "actions/tags.svg",
  aromaMap: "navigation/Aromakarte.svg",
  aromaCategory: "actions/aroma-category.svg",
  starFull: "actions/star-full.svg",
  starHalf: "actions/star-half.svg",
  starEmpty: "actions/star-empty.svg",
  brandDiscord: "actions/brand-discord.svg",
  brandGitLab: "actions/brand-gitlab.svg",
  brandGithub: "actions/brand-github.svg",
  databaseEncrypt: "actions/database-encrypt.svg",
  databaseDecrypt: "actions/database-decrypt.svg",
  databaseLock: "actions/database-lock.svg",
  footerLock: "actions/footer-lock.svg",
  networkAccess: "actions/network-access.svg",
  databaseUnlock: "actions/database-unlock.svg",
  totpAuthenticator: "actions/totp-authenticator.svg",
  totpCode: "actions/totp-code.svg",
  backup: "actions/backup.svg",
  keyfile: "actions/keyfile.svg",
  fido: "actions/fido.svg",
  openpgp: "actions/openpgp.svg",
  appearanceTheme: "actions/appearance-theme.svg",
  interfaceScale: "actions/interface-scale.svg",
  notifications: "actions/notifications.svg",
  tray: "actions/tray.svg",
  ingredientInventory: "actions/ingredient-inventory.svg",
  appUpdate: "actions/app-update.svg",
  internetConnection: "actions/internet-connection.svg",
  calculationAccuracy: "actions/calculation-accuracy.svg",
  languageTranslation: "actions/language-translation.svg",
  debugBug: "actions/debug-bug.svg",
  databaseFolder: "actions/database-folder.svg",
  userDatabase: "actions/user-database.svg",
  densityRho: "actions/density-rho.svg",
  defaultBaseRatio: "actions/default-base-ratio.svg",
  defaultNicotineRatio: "actions/default-nicotine-ratio.svg",
  storage: "fluent/baggage_claim_high_contrast.svg"
} as const;
export type IconName = keyof typeof iconPaths;

export function BackArrow() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      stroke-width="2.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      style={{ "vertical-align": "middle" }}
    >
      <path d="M16.5 10h-13M9.5 4l-6 6 6 6" />
    </svg>
  );
}

export const contextIconPaths: Partial<Record<IconName, string>> = {
  tabLabels: "actions/context-create-label.svg",
  aromaMap: "actions/context-aroma-map.svg",
  storage: "actions/context-storage.svg",
  calculator: "actions/context-calculator.svg",
  remove: "actions/context-remove.svg",
  edit: "actions/context-edit.svg",
  info: "actions/context-info.svg",
  shopping: "actions/context-shopping.svg",
  liquids: "actions/context-packages.svg",
  statistics: "actions/context-atf.svg"
};

export function Icon(props: { name: IconName; class?: string; context?: boolean }) {
  const path = () => (props.context && contextIconPaths[props.name]) || iconPaths[props.name];
  const source = () => `${import.meta.env.BASE_URL}ui-icons/${path()}`;
  return (
    <Show
      when={path().startsWith("actions/") || props.name in navigationIconPaths}
      fallback={
        <span
          class={"ui-icon " + (props.class ?? "")}
          aria-hidden="true"
          style={{ "mask-image": `url(${source()})`, "mask-mode": "alpha" }}
        />
      }
    >
      <img
        class={"ui-icon ui-icon-image " + (props.class ?? "")}
        src={source()}
        alt=""
        aria-hidden="true"
        draggable={false}
      />
    </Show>
  );
}

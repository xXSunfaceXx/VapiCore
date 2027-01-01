import { z } from "zod";

export const resetActions = [
  "flavors",
  "nicotine",
  "bases",
  "statistics",
  "prices",
  "ratings",
  "recipes",
  "premixes",
  "liquids"
] as const;
export const resetActionSchema = z.enum(resetActions);
export type ResetAction = z.infer<typeof resetActionSchema>;
const resetSelectionSchema = z
  .array(resetActionSchema)
  .min(1)
  .max(resetActions.length)
  .refine((actions) => new Set(actions).size === actions.length);
export const resetRequestSchema = z.object({ actions: resetSelectionSchema }).strict();
export const resetTokenSchema = z.object({ token: z.uuid() }).strict();
const resetAreaSchema = z
  .object({
    action: resetActionSchema,
    count: z.number().int().nonnegative(),
    packages: z.number().int().nonnegative()
  })
  .strict();
const selectedAreas = <Schema extends z.ZodType<{ action: ResetAction }>>(schema: Schema) =>
  z
    .array(schema)
    .min(1)
    .max(resetActions.length)
    .refine((areas) => new Set(areas.map((area) => area.action)).size === areas.length);
export const resetPreviewSchema = z
  .object({
    token: z.uuid(),
    areas: selectedAreas(resetAreaSchema)
  })
  .strict();
export const resetResultSchema = z
  .object({
    areas: selectedAreas(
      z.object({ action: resetActionSchema, changed: z.number().int().nonnegative() }).strict()
    )
  })
  .strict();
export type ResetPreview = z.infer<typeof resetPreviewSchema>;
export type ResetResult = z.infer<typeof resetResultSchema>;
export const applicationLinks = [
  "website",
  "discord",
  "gitlab",
  "github",
  "atf",
  "vapicon",
  "license"
] as const;
export const projectRepositories = Object.freeze({
  github: "https://github.com/xXSunfaceXx/VapiCore",
  gitlab: "https://gitlab.com/xXSunfaceXx/VapiCore"
});
export const updatePages = Object.freeze({
  github: `${projectRepositories.github}/releases`,
  gitlab: `${projectRepositories.gitlab}/-/releases`,
  flatpakHelper: "https://github.com/xXSunfaceXx/VapiCore-Flatpak-Helper"
});
export const updatePageSchema = z.strictObject({ link: z.enum(["github", "gitlab", "flatpakHelper"]) });
export type UpdatePage = z.infer<typeof updatePageSchema>["link"];
export const issueTrackerTargets = Object.freeze({
  githubIssues: `${projectRepositories.github}/issues`,
  gitlabIssues: `${projectRepositories.gitlab}/-/issues`
});
export type IssueTracker = keyof typeof issueTrackerTargets;
export const applicationLinkSchema = z
  .object({ link: z.enum([...applicationLinks, "gitlabIssues", "githubIssues"]) })
  .strict();
export type ApplicationLink = z.infer<typeof applicationLinkSchema>["link"];
export const applicationInfoSchema = z.strictObject({
  version: z.string().min(1).max(80),
  menuEntry: z.enum(["missing", "installed", "blocked", "appimage-required"]).optional()
});
export type ApplicationInfo = z.infer<typeof applicationInfoSchema>;
export const settingsFaultSchema = z.enum([
  "RESET_CHANGED",
  "RESET_EXPIRED",
  "APPLICATION_LINK_FAILED",
  "MENU_ENTRY_FAILED"
]);

export const resetLabelKeys = {
  flavors: "resetDeleteFlavors",
  nicotine: "resetDeleteNicotine",
  bases: "resetDeleteBases",
  statistics: "resetClearStatistics",
  prices: "resetClearPrices",
  ratings: "resetClearRatings",
  recipes: "resetDeleteRecipes",
  premixes: "resetDeletePremixes",
  liquids: "resetDeleteLiquids"
} as const;

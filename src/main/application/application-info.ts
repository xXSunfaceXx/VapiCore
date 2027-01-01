import {
  applicationLinkSchema,
  issueTrackerTargets,
  projectRepositories,
  updatePages,
  type ApplicationLink,
  type UpdatePage
} from "../../shared/application/settings-contract";
import { SettingsError } from "./reset-service";

export const applicationLinkTargets: Readonly<Record<ApplicationLink, string>> = Object.freeze({
  ...issueTrackerTargets,
  website: "https://vapicore.xyz",
  discord: "https://discord.gg/Pq2Xt9q2NN",
  ...projectRepositories,
  atf: "https://alltheflavors.com/",
  vapicon: "https://vapicon.de/",
  license: "https://www.gnu.org/licenses/agpl-3.0.html"
});
type OpenExternal = ((target: string) => Promise<void>) | undefined;

export async function openApplicationLink(input: unknown, open: OpenExternal) {
  const command = applicationLinkSchema.parse(input);
  return openLink(applicationLinkTargets[command.link], open);
}

export function openUpdatePage(link: UpdatePage, open: OpenExternal) {
  return openLink(updatePages[link], open);
}

async function openLink(target: string, open: OpenExternal) {
  if (!open) throw new SettingsError("APPLICATION_LINK_FAILED");
  try {
    await open(target);
  } catch {
    throw new SettingsError("APPLICATION_LINK_FAILED");
  }
  return true;
}

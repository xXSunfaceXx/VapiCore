import {
  applicationLinkSchema,
  issueTrackerTargets,
  projectRepositories,
  type ApplicationLink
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
export async function openApplicationLink(
  input: unknown,
  open: ((target: string) => Promise<void>) | undefined
) {
  const command = applicationLinkSchema.parse(input);
  if (!open) throw new SettingsError("APPLICATION_LINK_FAILED");
  try {
    await open(applicationLinkTargets[command.link]);
  } catch {
    throw new SettingsError("APPLICATION_LINK_FAILED");
  }
  return true;
}

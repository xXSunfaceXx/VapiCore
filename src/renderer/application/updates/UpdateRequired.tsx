import { Show, createSignal } from "solid-js";
import { formatApplicationVersion } from "../../../shared/application/application-version";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { ProfileStatus } from "../../../shared/application/profile-contract";
import { updatePages, type UpdatePage } from "../../../shared/application/settings-contract";
import type { BundledLanguage } from "../../../shared/language";
import { Icon } from "../../components/Icon";
import { StatusMessage } from "../../status/Status";
import { createOperation, unwrap } from "../operation";
import { updateText } from "./text";

export function UpdateRequired(props: {
  bridge: Pick<ProfileBridge, "openUpdatePage">;
  status: Extract<ProfileStatus, { phase: "update-required" }>;
  language: BundledLanguage;
}) {
  const text = () => updateText(props.language);
  const [expanded, setExpanded] = createSignal(false);
  const [address, setAddress] = createSignal("");
  const operation = createOperation();
  const toggle = () => {
    operation.clearError();
    setAddress("");
    setExpanded((open) => !open);
  };
  const openPage = (link: UpdatePage) =>
    operation.runAction(async () => {
      setAddress(updatePages[link]);
      await unwrap(props.bridge.openUpdatePage({ link }));
    });

  return (
    <section class="access-content unlock-content update-required" aria-labelledby="update-heading">
      <Icon name="appUpdate" class="unlock-emblem" />
      <h1 id="update-heading">{text()("required")}</h1>
      <p>{text()("installedVersion", { version: formatApplicationVersion(props.status.version) })}</p>
      <p>{text()("newerDatabase")}</p>
      <Show
        when={expanded()}
        fallback={
          <button type="button" onClick={toggle}>
            {text()("showDownloads")}
          </button>
        }
      >
        <div class="update-required-downloads" aria-busy={operation.busy()}>
          <p>{text()(props.status.flatpak ? "flatpakInstructions" : "installInstructions")}</p>
          <button
            type="button"
            data-update-page="github"
            disabled={operation.busy()}
            onClick={() => void openPage("github")}
          >
            <Icon name="brandGithub" /> GitHub
          </button>
          <button
            type="button"
            data-update-page="gitlab"
            disabled={operation.busy()}
            onClick={() => void openPage("gitlab")}
          >
            <Icon name="brandGitLab" /> GitLab
          </button>
          <Show when={props.status.flatpak}>
            <button
              type="button"
              data-update-page="flatpakHelper"
              disabled={operation.busy()}
              onClick={() => void openPage("flatpakHelper")}
            >
              VapiCore Flatpak Helper
            </button>
          </Show>
          <Show when={operation.error()}>
            <p role="alert">
              {text()("manualAddress")}
              <br />
              <code>{address()}</code>
            </p>
          </Show>
        </div>
      </Show>
      <StatusMessage
        active
        level={operation.error() ? "error" : expanded() ? "info" : "warning"}
        source="update-required"
        actions={[
          {
            id: expanded() ? "close-downloads" : "update-app",
            label: text()(expanded() ? "close" : "accessUpdate"),
            run: toggle,
            disabled: operation.busy()
          }
        ]}
      >
        {text()(operation.error() ? "manualAddress" : expanded() ? "externalPage" : "required")}
      </StatusMessage>
    </section>
  );
}

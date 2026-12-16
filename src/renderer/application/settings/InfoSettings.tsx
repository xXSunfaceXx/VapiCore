import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import type { ApplicationLink, ApplicationInfo } from "../../../shared/application/settings-contract";
import { formatApplicationVersion } from "../../../shared/application/application-version";
import { SettingsLayout } from "../../components/SettingsPage";
import { Icon, type IconName } from "../../components/Icon";
import { StatusMessage } from "../../status/Status";
import { createOperation, unwrap } from "../operation";
import type { WorkflowText } from "../text";
import type { SettingsText } from "./text";
import "./settings.css";

const communityLinks = [
  { id: "discord", link: "discord", icon: "brandDiscord", label: "infoDiscord" },
  { id: "gitlab", link: "gitlab", icon: "brandGitLab", label: "infoGitLab" },
  { id: "github", link: "github", icon: "brandGithub", label: "infoGithub" }
] as const satisfies ReadonlyArray<{
  id: string;
  link: ApplicationLink;
  icon: IconName;
  label: Parameters<SettingsText>[0];
}>;

export function InfoSettings(props: {
  bridge: Pick<ProfileBridge, "getApplicationInfo" | "openApplicationLink">;
  text: SettingsText;
  workflow: WorkflowText;
}) {
  const operation = createOperation();
  const [info, setInfo] = createSignal<ApplicationInfo>();
  const [opened, setOpened] = createSignal(false);
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const load = () =>
    operation.runAction(async () => {
      const value = await unwrap(props.bridge.getApplicationInfo());
      if (!disposed) setInfo(value);
    });
  onMount(() => void load());
  const open = (link: ApplicationLink) => {
    setOpened(false);
    return operation.runAction(async () => {
      await unwrap(props.bridge.openApplicationLink({ link }));
      if (!disposed) setOpened(true);
    });
  };
  return (
    <SettingsLayout title={props.text("infoTitle")} settingsIcon={false}>
      <div
        class="maintenance-settings application-info"
        data-flow="application-info"
        inert={operation.busy()}
      >
        <section class="about-project-links" aria-label={props.text("infoLinksTitle")}>
          <For each={communityLinks}>
            {({ id, link, icon, label }) => (
              <button
                type="button"
                class="about-logo-link"
                data-application-link={id}
                aria-label={props.text(label)}
                title={props.text(label)}
                onClick={() => void open(link)}
              >
                <Icon name={icon} />
              </button>
            )}
          </For>
        </section>
        <section class="about-description">
          <Show when={info()}>
            <div class="about-release">
              <div class="about-version" data-app-version>
                <strong>VapiCore</strong>
                <span>{formatApplicationVersion(info()!.version)}</span>
              </div>
              <button
                type="button"
                class="about-logo-link about-license-link"
                data-application-link="license"
                aria-label={props.text("infoLicense")}
                title={props.text("infoLicense")}
                onClick={() => void open("license")}
              >
                <img
                  class="about-license-light"
                  src={`${import.meta.env.BASE_URL}ui-icons/brands/agplv3-plus-dark.svg`}
                  alt=""
                  draggable={false}
                />
                <img
                  class="about-license-dark"
                  src={`${import.meta.env.BASE_URL}ui-icons/brands/agplv3-plus-light.svg`}
                  alt=""
                  draggable={false}
                />
              </button>
            </div>
          </Show>
          <button
            type="button"
            class="about-logo-link about-website-link"
            data-application-link="website"
            aria-label={props.text("infoWebsite")}
            title={props.text("infoWebsite")}
            onClick={() => void open("website")}
          >
            <img src={`${import.meta.env.BASE_URL}vapicore.svg`} alt="" draggable={false} />
          </button>
          <h2>{props.text("infoSuiteTitle")}</h2>
          <p>{props.text("infoSuiteDescription")}</p>
          <p class="about-craft">
            <strong>{props.text("infoCraft")}</strong>
            <span>{props.text("infoPurpose")}</span>
          </p>
        </section>
        <section class="about-acknowledgements" aria-label={props.text("infoAcknowledgements")}>
          <p>{props.text("infoThanks")}</p>
          <div class="about-supporter-links">
            <button
              type="button"
              class="about-logo-link about-supporter-link"
              data-application-link="atf"
              aria-label={props.text("infoAtf")}
              title={props.text("infoAtf")}
              onClick={() => void open("atf")}
            >
              <img
                class="about-atf-logo-light"
                src={`${import.meta.env.BASE_URL}ui-icons/brands/atf-light.svg`}
                alt=""
                draggable={false}
              />
              <img
                class="about-atf-logo-dark"
                src={`${import.meta.env.BASE_URL}ui-icons/brands/atf-dark.svg`}
                alt=""
                draggable={false}
              />
            </button>
            <button
              type="button"
              class="about-logo-link about-supporter-link"
              data-application-link="vapicon"
              aria-label={props.text("infoVapicon")}
              title={props.text("infoVapicon")}
              onClick={() => void open("vapicon")}
            >
              <img src={`${import.meta.env.BASE_URL}ui-icons/brands/vapicon.svg`} alt="" draggable={false} />
            </button>
          </div>
        </section>
      </div>
      <Show when={operation.busy()}>
        <StatusMessage source="info-loading" active level="info">
          {props.workflow("ui.common.loading")}
        </StatusMessage>
      </Show>
      <Show when={operation.error() && !operation.busy()}>
        <StatusMessage
          source="info-error"
          level="error"
          actions={
            !info() ? [{ id: "retry", label: props.workflow("ui.common.retry"), run: () => void load() }] : []
          }
        >
          {props.text(
            operation.error() === "NETWORK_DISABLED"
              ? "networkRequired"
              : info()
                ? "linkFailed"
                : "infoFailed"
          )}
        </StatusMessage>
      </Show>
      <Show when={opened() && !operation.busy() && !operation.error()}>
        <StatusMessage source="info-opened" level="success">
          {props.text("linkOpened")}
        </StatusMessage>
      </Show>
    </SettingsLayout>
  );
}

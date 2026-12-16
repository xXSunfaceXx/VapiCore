import { CopyablePath } from "../../components/CopyablePath";
import { SettingsHeadingContent } from "../../components/SettingsHeadingContent";
import type { LocationStore } from "./store";
import { Show, createSignal, onMount, onCleanup } from "solid-js";
import type { ProfileBridge } from "../../../shared/application/profile-bridge";
import {
  canChooseProfile,
  type ProfileLocation as Location
} from "../../../shared/application/location-contract";
import type texts from "../../../shared/application/location-texts.json";
import type { Language } from "../../labels";
import { locationText } from "./text";
import { StatusMessage } from "../../status/Status";
import { ApplicationError, unwrap } from "../operation";
import "./location.css";
export function ProfileLocation(props: {
  bridge: Pick<ProfileBridge, "getProfileLocation" | "copyProfileLocation">;
  language: Language;
  selection?: LocationStore;
  compact?: boolean;
  chooseLabel?: string;
  chooseDatabase?: boolean;
}) {
  const [location, setLocation] = createSignal<Location | null>(null);
  const [failed, setFailed] = createSignal<"failed" | "writeFailed" | "copyFailed" | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [copied, setCopied] = createSignal(false);
  let disposed = false;
  const text = (key: keyof typeof texts.de) => locationText(props.language)(key);
  const refresh = async () => {
    if (disposed || busy()) return;
    setBusy(true);
    setFailed(null);
    try {
      const result = await unwrap(props.bridge.getProfileLocation());
      if (!disposed) setLocation(result);
    } catch (error) {
      if (!disposed)
        setFailed(
          error instanceof ApplicationError && error.code === "LOCATION_WRITE_FAILED"
            ? "writeFailed"
            : "failed"
        );
    } finally {
      if (!disposed) setBusy(false);
    }
  };
  const copy = async (field: "directory" | "profileDirectory", confirm?: () => void) => {
    if (disposed || busy()) return;
    setBusy(true);
    setFailed(null);
    setCopied(false);
    try {
      await unwrap(props.bridge.copyProfileLocation({ field }));
      if (!disposed) {
        setCopied(true);
        confirm?.();
      }
    } catch {
      if (!disposed) setFailed("copyFailed");
    } finally {
      if (!disposed) setBusy(false);
    }
  };
  onMount(() => void refresh());
  onCleanup(() => {
    disposed = true;
  });
  return (
    <>
      <Show when={location()}>
        {(current) => (
          <section class="profile-location" data-profile-location>
            <Show when={props.compact}>
              <h2 class="setup-directory-heading">
                <SettingsHeadingContent icon="databaseFolder">{text("title")}</SettingsHeadingContent>
              </h2>
            </Show>
            <Show when={!props.compact}>
              <dl>
                <dt>
                  <SettingsHeadingContent icon="databaseFolder">{text("title")}</SettingsHeadingContent>
                </dt>
                <dd>
                  <CopyablePath
                    value={current().directory}
                    label={text("title")}
                    copyLabel={text("copy")}
                    field="directory"
                    disabled={busy()}
                    onCopy={(confirm) => void copy("directory", confirm)}
                  />
                </dd>
                <dt>
                  <SettingsHeadingContent icon="userDatabase">{text("profile")}</SettingsHeadingContent>
                </dt>
                <dd>
                  <CopyablePath
                    value={current().profileDirectory}
                    label={text("profile")}
                    copyLabel={text("copy")}
                    field="profileDirectory"
                    disabled={busy()}
                    onCopy={(confirm) => void copy("profileDirectory", confirm)}
                  />
                </dd>
              </dl>
            </Show>
            <Show when={props.selection}>
              <Show when={canChooseProfile(current())} fallback={<p>{text("launchControlled")}</p>}>
                <div class="profile-location-actions">
                  <Show when={props.chooseDatabase}>
                    <button
                      type="button"
                      data-database-choose
                      disabled={props.selection!.blocked() || props.selection!.active()}
                      onClick={() => void props.selection!.pick(props.language, "database")}
                    >
                      {text("chooseDatabase")}
                    </button>
                  </Show>
                  <button
                    type="button"
                    data-location-choose
                    disabled={props.selection!.blocked() || props.selection!.active()}
                    onClick={() => void props.selection!.pick(props.language)}
                  >
                    {props.chooseLabel ?? text("choose")}
                  </button>
                </div>
              </Show>
            </Show>
            <Show when={props.compact}>
              <p class="setup-selected-directory">
                <code>{current().directory}</code>
              </p>
            </Show>
            <Show when={current().portable}>
              <p>{text("portableHint")}</p>
            </Show>
          </section>
        )}
      </Show>
      <Show when={copied()}>
        <StatusMessage source="profile-location-copied" level="success">
          {text("copied")}
        </StatusMessage>
      </Show>
      <Show when={failed()}>
        <StatusMessage
          source="profile-location-error"
          level="error"
          actions={[{ id: "retry", label: text("retry"), disabled: busy(), run: () => void refresh() }]}
        >
          {text(failed() ?? "failed")}
        </StatusMessage>
      </Show>
    </>
  );
}

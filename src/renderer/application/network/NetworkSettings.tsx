import { formatDate } from "../../format-date";
import { For, Show, onMount } from "solid-js";
import { SettingsLayout } from "../../components/SettingsPage";
import { Icon } from "../../components/Icon";
import type { Language } from "../../labels";
import { UpdateSettings } from "../updates/UpdateSettings";
import type { UpdateStore } from "../updates/store";
import { updateText } from "../updates/text";
import type { NetworkStore } from "./store";
import type { NetworkText } from "./text";
import "./network.css";
export function NetworkSettings(props: {
  updates?: UpdateStore;
  store: NetworkStore;
  title: string;
  text: NetworkText;
  language: Language;
}) {
  onMount(() => void props.store.load());
  const date = (raw: string | null | undefined) => formatDate(raw, props.language);
  return (
    <SettingsLayout title={props.title}>
      <div class="network-settings" inert={props.store.busy()} aria-busy={props.store.busy()}>
        <Icon name="networkAccess" class="network-permission-emblem" />
        <label class="network-permission">
          <input
            type="checkbox"
            checked={props.store.data()?.enabled ?? false}
            disabled={props.store.permissionDisabled()}
            onChange={(event) => {
              const enabled = event.currentTarget.checked;
              event.currentTarget.checked = props.store.data()?.enabled ?? false;
              void props.store.setEnabled(enabled);
            }}
          />
          <span>{props.text("networkToggle")}</span>
        </label>
        <p class="field-hint">{props.text("hint")}</p>
        <section class="network-catalog" aria-label={props.text("catalogTitle")}>
          <img
            class="network-atf-logo network-atf-logo-light"
            src={`${import.meta.env.BASE_URL}ui-icons/brands/atf-light.svg`}
            alt="All the Flavors"
            width="217"
            height="35"
          />
          <img
            class="network-atf-logo network-atf-logo-dark"
            src={`${import.meta.env.BASE_URL}ui-icons/brands/atf-dark.svg`}
            alt="All the Flavors"
            width="217"
            height="35"
          />
          <h2>{props.text("catalogTitle")}</h2>
          <p>{props.text("catalogCount", { count: props.store.data()?.count ?? "—" })}</p>
          <p>{props.text("lastSync", { value: date(props.store.data()?.lastSuccessAt) })}</p>
          <Show when={props.store.data()?.statisticsUpdatedAt}>
            <p>{props.text("lastStatistics", { value: date(props.store.data()?.statisticsUpdatedAt) })}</p>
          </Show>
          <Show when={!props.store.data()?.lastSuccessAt && props.store.data()?.seedUpdatedAt}>
            <p>{props.text("seed", { date: date(props.store.data()?.seedUpdatedAt) })}</p>
          </Show>
          <div class="network-selection" role="group" aria-label={props.text("selection")}>
            <label class="network-permission">
              <input
                type="checkbox"
                role="switch"
                checked={props.store.selection().catalog}
                disabled={!props.store.data() || props.store.data()?.job.phase === "running"}
                onChange={(event) =>
                  props.store.select({ ...props.store.selection(), catalog: event.currentTarget.checked })
                }
              />
              <span>{props.text("selectCatalog")}</span>
            </label>
            <For each={["owned", "all"] as const}>
              {(scope) => (
                <label class="network-permission">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={props.store.selection().curves === scope}
                    disabled={!props.store.data() || props.store.data()?.job.phase === "running"}
                    onChange={(event) =>
                      props.store.select({
                        ...props.store.selection(),
                        curves: event.currentTarget.checked ? scope : "none"
                      })
                    }
                  />
                  <span>{props.text(scope === "owned" ? "selectOwned" : "selectAll")}</span>
                </label>
              )}
            </For>
          </div>
          <div class="network-actions">
            <button
              type="button"
              class="primary-button"
              disabled={
                !props.store.data()?.enabled ||
                Boolean(props.store.error()) ||
                (!props.store.selection().catalog && props.store.selection().curves === "none") ||
                props.store.data()?.job.phase === "running"
              }
              onClick={() => void props.store.start()}
            >
              {props.text("update")}
            </button>
            <button
              type="button"
              disabled={props.store.data()?.job.phase !== "running"}
              onClick={() => void props.store.cancel()}
            >
              {props.text("cancel")}
            </button>
          </div>
          <Show when={props.store.selection().curves === "all"}>
            <p class="field-hint">{props.text("durationHint")}</p>
          </Show>
        </section>
        <Show when={props.updates}>
          {(store) => (
            <UpdateSettings
              embedded
              store={store()}
              text={updateText(props.language)}
              language={props.language}
            />
          )}
        </Show>
      </div>
    </SettingsLayout>
  );
}

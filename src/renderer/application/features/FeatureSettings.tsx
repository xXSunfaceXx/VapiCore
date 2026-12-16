import { For, onMount } from "solid-js";
import { SettingsLayout } from "../../components/SettingsPage";
import { SettingsHeadingContent } from "../../components/SettingsHeadingContent";
import type { IconName } from "../../components/Icon";
import type { FeatureKey } from "../../../shared/application/features-contract";
import type { FeatureStore } from "./store";
import type { FeatureText, FeatureTextKey } from "./text";
import "./features.css";

const sections: Array<{
  title: FeatureTextKey;
  icon: IconName;
  choices: Array<{ key: FeatureKey; label: FeatureTextKey; hints: FeatureTextKey[] }>;
}> = [
  {
    title: "inventoryTitle",
    icon: "ingredientInventory",
    choices: [
      {
        key: "inventoryAutomationEnabled",
        label: "inventoryAutomationToggle",
        hints: ["inventoryAutomationHint", "inventoryManualHint"]
      }
    ]
  },
  {
    title: "packageManagementTitle",
    icon: "tabStorage",
    choices: [
      {
        key: "packageManagementEnabled",
        label: "ingredientPackageManagementToggle",
        hints: ["packageManagementHint", "packageManagementStockHint"]
      },
      {
        key: "recipePackageManagementEnabled",
        label: "recipePackageManagementToggle",
        hints: ["recipePackageManagementHint", "recipePackageManagementStockHint"]
      }
    ]
  },
  {
    title: "statisticsTitle",
    icon: "tabStatistics",
    choices: [
      {
        key: "statisticsEnabled",
        label: "statisticsToggle",
        hints: ["statisticsHint", "statisticsInventoryHint"]
      }
    ]
  },
  {
    title: "aromaMapTitle",
    icon: "tabAromaMap",
    choices: [{ key: "aromaMapEnabled", label: "aromaMapToggle", hints: ["aromaMapHint"] }]
  }
];
export function FeatureSettings(props: { store: FeatureStore; title: string; text: FeatureText }) {
  onMount(() => void props.store.load());
  return (
    <SettingsLayout title={props.title}>
      <div
        class="feature-settings"
        data-flow="feature-settings"
        inert={props.store.busy()}
        aria-busy={props.store.busy()}
      >
        <For each={sections}>
          {(section) => (
            <section aria-label={props.text(section.title)}>
              <h2>
                <SettingsHeadingContent icon={section.icon}>
                  {props.text(section.title)}
                </SettingsHeadingContent>
              </h2>
              <For each={section.choices}>
                {(choice) => (
                  <div class="feature-settings-choice">
                    <label>
                      <input
                        type="checkbox"
                        role="switch"
                        name={choice.key}
                        checked={props.store.data()?.values[choice.key] ?? false}
                        disabled={
                          !props.store.data() ||
                          (!props.store.busy() && (props.store.active() || props.store.blocked())) ||
                          Boolean(props.store.error())
                        }
                        onChange={(event) => {
                          const enabled = event.currentTarget.checked;
                          event.currentTarget.checked = props.store.data()?.values[choice.key] ?? false;
                          void props.store.change(choice.key, enabled);
                        }}
                      />
                      <span>{props.text(choice.label)}</span>
                    </label>
                    <For each={choice.hints}>{(hint) => <p class="field-hint">{props.text(hint)}</p>}</For>
                  </div>
                )}
              </For>
            </section>
          )}
        </For>
      </div>
    </SettingsLayout>
  );
}

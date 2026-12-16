import { normalizeBundledLanguage } from "../../shared/language";
import { DatabaseFileSettings } from "./database-file/DatabaseFileSettings";
import type { DatabaseFileStore } from "./database-file/store";
import type { LocationStore } from "./location/store";
import { ProfileLocation } from "./location/ProfileLocation";
import { BackupSettings } from "./backups/BackupSettings";
import type { BackupStore } from "./backups/store";
import type { BackupText } from "./backups/text";
import type { Language } from "../labels";
import { Show } from "solid-js";
import type { ProfileBridge } from "../../shared/application/profile-bridge";
import type { ProfileStatus } from "../../shared/application/profile-contract";
import { SettingsLayout } from "../components/SettingsPage";
import { SecurityPanel } from "./SecurityPanel";
import type { workflowText } from "./text";
import { SecurityAction } from "./SecurityAction";

export function DatabaseSettings(props: {
  certificateUnknown?: import("solid-js").Signal<boolean>;
  files: DatabaseFileStore;
  backups: BackupStore;
  location: LocationStore;
  backupText: BackupText;
  language: Language;
  bridge: ProfileBridge;
  status: Extract<ProfileStatus, { phase: "ready" }>;
  title: string;
  text: ReturnType<typeof workflowText>;
  lockDisabled: boolean;
  blocked: boolean;
  onLock: () => void;
  onStatus: (status: ProfileStatus) => void;
  onCritical: (value: boolean) => void;
  onDirty: (value: boolean) => void;
}) {
  const busy = () => props.files.busy() || props.backups.busy() || props.location.busy();
  return (
    <SettingsLayout title={props.title}>
      <fieldset
        class="database-settings"
        inert={busy()}
        aria-busy={busy()}
        disabled={
          !busy() &&
          (props.blocked || props.files.active() || props.backups.active() || props.location.active())
        }
      >
        <ProfileLocation
          bridge={props.bridge}
          language={props.language}
          selection={props.location}
          chooseDatabase
        />
        <DatabaseFileSettings store={props.files} language={props.language} />
        <fieldset disabled={props.files.dirty()}>
          <SecurityPanel
            certificateUnknown={props.certificateUnknown}
            language={normalizeBundledLanguage(props.language)}
            bridge={props.bridge}
            status={props.status}
            text={props.text}
            onStatus={props.onStatus}
            onCritical={props.onCritical}
            onDirty={props.onDirty}
          />
        </fieldset>
        <Show when={props.status.encrypted}>
          <SecurityAction icon="databaseLock">
            <button
              type="button"
              data-database-lock
              disabled={props.lockDisabled}
              onClick={() => props.onLock()}
            >
              {props.text("lock")}
            </button>
          </SecurityAction>
        </Show>
        <BackupSettings
          zipBlocked={props.certificateUnknown?.[0]()}
          encrypted={props.status.encrypted}
          store={props.backups}
          text={props.backupText}
          language={props.language}
        />
      </fieldset>
    </SettingsLayout>
  );
}

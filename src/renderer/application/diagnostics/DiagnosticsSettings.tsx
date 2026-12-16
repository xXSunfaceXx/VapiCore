import { formatDate } from "../../format-date";
import { DiagnosticLog } from "./DiagnosticLog";
import { Show, onMount } from "solid-js";
import { SettingsLayout } from "../../components/SettingsPage";
import { CopyablePath } from "../../components/CopyablePath";
import { CopyButton } from "../../components/CopyButton";
import type { DiagnosticsStore } from "./store";
import type { DiagnosticsText } from "./text";
import "./diagnostics.css";
import { issueTrackerTargets, type IssueTracker } from "../../../shared/application/settings-contract";

export function DiagnosticsSettings(props: {
  store: DiagnosticsStore;
  text: DiagnosticsText;
  language: string;
}) {
  onMount(() => void props.store.load());
  const reportPreview = () => {
    const language = props.language;
    return (
      props.store
        .report()
        ?.content.replace(
          /^(GeneratedAt: |atfCatalogUpdatedAt=|measuredAt=)(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z)$/gm,
          (_line, label: string, timestamp: string) => label + formatDate(timestamp, language, true)
        ) ?? ""
    );
  };
  const disabled = () =>
    !props.store.data() || (!props.store.busy() && (props.store.active() || props.store.blocked()));
  const issueLink = (link: IssueTracker, label: string) => (
    <a
      href={issueTrackerTargets[link]}
      onClick={(event) => {
        event.preventDefault();
        if (!disabled()) void props.store.openIssue(link);
      }}
    >
      {label}
    </a>
  );
  return (
    <SettingsLayout title={props.text("title")} icon="debugBug">
      <div
        class="diagnostics-settings"
        data-flow="diagnostics"
        inert={props.store.busy()}
        aria-busy={props.store.busy()}
      >
        <label class="diagnostics-switch">
          <input
            type="checkbox"
            role="switch"
            name="debugMode"
            checked={props.store.data()?.enabled ?? false}
            disabled={disabled() || props.store.data()?.envEnabled || Boolean(props.store.error())}
            onChange={(event) => {
              const enabled = event.currentTarget.checked;
              event.currentTarget.checked = props.store.data()?.enabled ?? false;
              void props.store.change(enabled);
            }}
          />
          <span>{props.text("enable")}</span>
        </label>
        <Show when={props.store.data()?.envEnabled}>
          <p class="field-hint">{props.text("env")}</p>
        </Show>
        <section aria-label={props.text("logTitle")}>
          <h2>{props.text("logTitle")}</h2>
          <Show when={props.store.data()}>
            {(state) => (
              <>
                <Show when={state().fileStatus !== "ready"}>
                  <p>{props.text(state().fileStatus)}</p>
                </Show>
                <div class="diagnostics-path">
                  <p>{props.text("logPath")}</p>
                  <CopyablePath
                    value={state().path}
                    label={props.text("logPath")}
                    copyLabel={props.text("copyPath")}
                    field="diagnosticLog"
                    disabled={disabled()}
                    onCopy={(confirm) => void props.store.copyPath(confirm)}
                  />
                </div>
                <Show when={state().droppedEntries > 0}>
                  <p>{props.text("dropped", { count: state().droppedEntries })}</p>
                </Show>
              </>
            )}
          </Show>
          <div class="diagnostics-actions">
            <button
              type="button"
              data-action="read-log"
              disabled={disabled()}
              onClick={() => void props.store.read()}
            >
              {props.text("readLog")}
            </button>
            <button
              type="button"
              data-action="clear-log"
              disabled={disabled()}
              onClick={() => props.store.askClear()}
            >
              {props.text("clear")}
            </button>
          </div>
          <DiagnosticLog
            language={props.language}
            content={props.store.log()}
            label={props.text("logTitle")}
            empty={props.text("empty")}
          />
        </section>
        <section aria-label={props.text("reportTitle")}>
          <h2>{props.text("reportTitle")}</h2>
          <p class="field-hint">{props.text("reportHint")}</p>
          <p class="field-hint diagnostics-issue-links">
            {props.text("reportWhere")} {issueLink("githubIssues", "GitHub")} {props.text("reportOr")}{" "}
            {issueLink("gitlabIssues", "GitLab")}.
          </p>
          <div class="diagnostics-actions">
            <button
              type="button"
              data-action="create-report"
              class="primary-button"
              disabled={disabled()}
              onClick={() => void props.store.generate()}
            >
              {props.text("generate")}
            </button>
            <button
              type="button"
              data-action="save-report"
              disabled={disabled() || !props.store.report()}
              onClick={() => void props.store.finish("save")}
            >
              {props.text("saveReport")}
            </button>
            <CopyButton
              data-action="copy-report"
              disabled={disabled() || !props.store.report()}
              onCopy={(confirm) => void props.store.finish("copy", confirm)}
            >
              {props.text("copyReport")}
            </CopyButton>
          </div>
          <Show when={props.store.report()}>
            {(report) => (
              <p>
                {props.text("generatedAt")}:{" "}
                <time dateTime={report().generatedAt}>
                  {formatDate(report().generatedAt, props.language, true)}
                </time>
              </p>
            )}
          </Show>
          <textarea
            class="diagnostics-output"
            data-output="report"
            readOnly
            spellcheck={false}
            aria-label={props.text("reportTitle")}
            placeholder={props.text("emptyReport")}
            value={reportPreview()}
          />
        </section>
      </div>
    </SettingsLayout>
  );
}

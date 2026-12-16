import { HtmlNotePanel } from "../../components/RichNote";
import type { WorkflowText } from "../text";
import type { CalculatorStore } from "./store";

export function CalculatorNotesPanel(props: {
  store: CalculatorStore;
  text: WorkflowText;
  blocked: boolean;
}) {
  return (
    <HtmlNotePanel
      name="calc-notes"
      label={props.text("ui.recipe.notesLabel")}
      text={props.text}
      value={props.store.draft().notes}
      disabled={
        props.blocked || props.store.busy() || !props.store.persistence.ready() || props.store.retryPending()
      }
      onChange={(notes) => props.store.update({ ...props.store.draft(), notes })}
    />
  );
}

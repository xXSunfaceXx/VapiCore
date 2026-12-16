import { Show, createContext, createSignal, onCleanup, useContext, type JSX } from "solid-js";
import qrTexts from "../../shared/application/recipe-qr-texts.json";
import type { Language } from "../labels";
import { translate } from "../translations/runtime";

type Action = "copy" | "save";

export function pointerFeedbackPosition(
  event: MouseEvent & { currentTarget: HTMLElement }
): JSX.CSSProperties {
  const { innerWidth, innerHeight } = window;
  let x = event.clientX;
  let y = event.clientY;
  if (event.detail === 0) {
    const bounds = event.currentTarget.getBoundingClientRect();
    x = (Math.max(0, bounds.left) + Math.min(innerWidth, bounds.right)) / 2;
    y = (Math.max(0, bounds.top) + Math.min(innerHeight, bounds.bottom)) / 2;
  }
  return {
    [x < innerWidth / 2 ? "left" : "right"]: Math.min(x, innerWidth - x) + 10 + "px",
    [y < innerHeight / 2 ? "top" : "bottom"]: Math.min(y, innerHeight - y) + 10 + "px"
  };
}

export function createPointerFeedback() {
  const [position, setPosition] = createSignal<JSX.CSSProperties>();
  let timer: number | undefined;
  const clear = () => {
    window.clearTimeout(timer);
    setPosition(undefined);
  };
  onCleanup(clear);
  return {
    position,
    clear,
    show: (anchor: JSX.CSSProperties) => {
      window.clearTimeout(timer);
      setPosition(anchor);
      timer = window.setTimeout(clear, 1500);
    }
  };
}

function createActionFeedback() {
  const feedback = createPointerFeedback();
  const [kind, setKind] = createSignal<Action>("save");
  let generation = 0;
  onCleanup(() => generation++);
  return {
    position: feedback.position,
    kind,
    begin: (
      action: Action,
      event: MouseEvent & { currentTarget: HTMLButtonElement },
      owner: HTMLElement = event.currentTarget
    ) => {
      const anchor = pointerFeedbackPosition(event);
      const request = ++generation;
      feedback.clear();
      return () => {
        if (request !== generation || (action === "copy" && !owner.isConnected)) return;
        setKind(action);
        feedback.show(anchor);
      };
    }
  };
}

const ActionFeedbackContext = createContext<ReturnType<typeof createActionFeedback>>();
export const useActionFeedback = () => useContext(ActionFeedbackContext);
export function ActionFeedbackProvider(props: { children: JSX.Element }) {
  return (
    <ActionFeedbackContext.Provider value={createActionFeedback()}>
      {props.children}
    </ActionFeedbackContext.Provider>
  );
}

export function ActionFeedback(props: { language: Language; savedLabel: string }) {
  const feedback = useActionFeedback();
  return (
    <PointerFeedback
      kind={feedback?.kind() ?? "save"}
      position={feedback?.position()}
      label={
        feedback?.kind() === "copy"
          ? translate(qrTexts, "recipe-qr", props.language, "copied")
          : props.savedLabel
      }
    />
  );
}

export function PointerFeedback(props: {
  position?: JSX.CSSProperties;
  kind: "qr-copy" | Action;
  label: string;
}) {
  return (
    <Show when={props.position}>
      {(position) => (
        <span
          class="pointer-feedback"
          data-qr-copy-feedback={props.kind === "qr-copy" ? "" : undefined}
          data-copy-feedback={props.kind === "copy" ? "" : undefined}
          data-save-feedback={props.kind === "save" ? "" : undefined}
          aria-hidden="true"
          style={position()}
        >
          <b>✓</b> {props.label}
        </span>
      )}
    </Show>
  );
}

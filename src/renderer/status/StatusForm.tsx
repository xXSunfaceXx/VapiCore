import { Show, createSignal, splitProps, type JSX } from "solid-js";
import { StatusMessage } from "./Status";

type StatusFormProps = Omit<
  JSX.FormHTMLAttributes<HTMLFormElement>,
  "onSubmit" | "onInput" | "onChange" | "ref"
> & {
  errorText: string;
  onSubmit: JSX.EventHandler<HTMLFormElement, SubmitEvent>;
};

export function StatusForm(props: StatusFormProps) {
  const [local, attributes] = splitProps(props, ["errorText", "onSubmit", "children"]);
  const [invalid, setInvalid] = createSignal(false);
  let form!: HTMLFormElement;
  const clearResolved = () => {
    if (invalid() && form.matches(":valid")) setInvalid(false);
  };
  return (
    <form
      {...attributes}
      ref={form}
      noValidate
      data-invalid-fields={invalid() || undefined}
      onInput={clearResolved}
      onChange={clearResolved}
      onSubmit={(event) => {
        event.preventDefault();
        if (!form.checkValidity()) {
          setInvalid(true);
          form
            .querySelector<HTMLElement>("input:invalid,select:invalid,textarea:invalid")
            ?.focus({ preventScroll: true });
          return;
        }
        setInvalid(false);
        local.onSubmit(event);
      }}
    >
      {local.children}
      <Show when={invalid()}>
        <StatusMessage level="error" source="form-validation">
          {local.errorText}
        </StatusMessage>
      </Show>
    </form>
  );
}

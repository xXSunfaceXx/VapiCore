import { createSignal, Show } from "solid-js";

export function InlineName(props: {
  value: string;
  disabled?: boolean;
  onSave: (value: string) => Promise<unknown>;
  label: string;
}) {
  const [editing, setEditing] = createSignal(false);
  const [draft, setDraft] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  let field: HTMLInputElement | undefined;
  const save = async () => {
    if (busy() || props.disabled) return;
    const name = draft().trim();
    if (!name) return;
    if (name === props.value) {
      setEditing(false);
      return;
    }
    setBusy(true);
    try {
      if ((await props.onSave(name)) !== false) setEditing(false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Show
      when={editing()}
      fallback={
        <button
          type="button"
          class="table-name"
          disabled={props.disabled}
          onClick={() => {
            setDraft(props.value);
            setEditing(true);
            queueMicrotask(() => {
              field?.focus();
              field?.select();
            });
          }}
        >
          {props.value}
        </button>
      }
    >
      <input
        ref={field}
        class="inline-name"
        placeholder={props.value || props.label}
        aria-label={props.label}
        value={draft()}
        disabled={busy() || props.disabled}
        maxLength={200}
        onInput={(event) => setDraft(event.currentTarget.value)}
        onBlur={() => void save()}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void save();
          }
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            setEditing(false);
          }
        }}
      />
    </Show>
  );
}

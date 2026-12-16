import { createSignal } from "solid-js";

export type PrepareDrawerClose = () => Promise<boolean | "blocked">;

export function createDrawerState<Content>() {
  const [current, setCurrent] = createSignal<Content | null>(null);
  const [dirty, setDirty] = createSignal(false);
  const [pending, setPending] = createSignal<{ next: Content | null } | null>(null);
  let prepareClose: PrepareDrawerClose | null = null;
  let leaving = false;
  const beforeLeave = async (proceed: () => void) => {
    if (leaving) return;
    const prepare = prepareClose;
    if (prepare) {
      const owner = current();
      leaving = true;
      try {
        const ready = await prepare();
        if (prepare !== prepareClose || owner !== current() || ready === "blocked") return;
        if (!ready && !dirty()) return;
      } finally {
        leaving = false;
      }
    }
    proceed();
  };
  const apply = (next: Content | null) => {
    setCurrent(() => next);
    setDirty(false);
    setPending(null);
  };
  const request = (next: Content | null) => {
    if (current() !== null && dirty()) setPending({ next });
    else apply(next);
  };
  return {
    current,
    beforeLeave,
    setPrepareClose: (handler: PrepareDrawerClose | null) => {
      prepareClose = handler;
    },
    dirty,
    pending,
    setDirty,
    open: (content: Content) => request(content),
    close: () => request(null),
    saved: () => setDirty(false),
    keepEditing: () => setPending(null),
    discard: () => {
      const action = pending();
      if (action) apply(action.next);
    }
  };
}

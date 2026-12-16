import { createSignal } from "solid-js";

export function createNavigationGuard<Destination>(options: {
  busy: () => boolean;
  dirty: (destination: Destination) => boolean;
  apply: (destination: Destination) => void;
}) {
  const [pending, setPending] = createSignal<{ destination: Destination } | null>(null);
  const apply = (destination: Destination) => {
    setPending(null);
    options.apply(destination);
  };
  return {
    pending,
    request: (destination: Destination) => {
      if (options.busy()) return;
      if (options.dirty(destination)) setPending({ destination });
      else apply(destination);
    },
    keepEditing: () => setPending(null),
    discard: () => {
      const action = pending();
      if (action && !options.busy()) apply(action.destination);
    }
  };
}

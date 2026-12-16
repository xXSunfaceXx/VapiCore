import {
  Show,
  createComponent,
  createSignal,
  onCleanup,
  onMount,
  splitProps,
  type Component,
  type JSX
} from "solid-js";

export type ViewLoadState = {
  failed: () => boolean;
  retry: () => void;
};

export function deferredComponent<Props extends object>(loader: () => Promise<Component<Props>>) {
  let resolved: Component<Props> | undefined;
  let pending: Promise<Component<Props>> | undefined;
  const load = () => {
    if (resolved) return Promise.resolve(resolved);
    if (!pending)
      pending = Promise.resolve()
        .then(loader)
        .then((component) => {
          resolved = component;
          return component;
        })
        .finally(() => {
          pending = undefined;
        });
    return pending;
  };
  return (props: Props & { loadFallback: (state: ViewLoadState) => JSX.Element }) => {
    const [local, componentProps] = splitProps(props, ["loadFallback"]);
    const [component, setComponent] = createSignal<Component<Props> | undefined>(resolved);
    const [failed, setFailed] = createSignal(false);
    let disposed = false;
    let loading = false;
    const retry = () => {
      if (disposed || loading || component()) return;
      loading = true;
      setFailed(false);
      void load().then(
        (next) => {
          loading = false;
          if (!disposed) setComponent(() => next);
        },
        () => {
          loading = false;
          if (!disposed) setFailed(true);
        }
      );
    };
    onMount(retry);
    onCleanup(() => {
      disposed = true;
    });
    return (
      <Show when={component()} fallback={local.loadFallback({ failed, retry })}>
        {(loaded) => createComponent(loaded(), componentProps as Props)}
      </Show>
    );
  };
}

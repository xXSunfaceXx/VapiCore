import { createMemo, createSignal, onCleanup, untrack } from "solid-js";
import {
  defaultNotificationPolicy,
  notificationPolicy,
  type NotificationPolicy
} from "../../shared/application/notification-policy";

export type StatusLevel = "error" | "warning" | "success" | "info";
export type StatusAction = {
  id: string;
  label: string;
  run: () => void;
  disabled?: boolean;
  danger?: boolean;
};
export type StatusEntry = {
  level: StatusLevel;
  message: string;
  actions?: readonly StatusAction[];
  decision?: boolean;
  active?: boolean;
  source?: string;
  transient?: boolean;
  progress?: { completed: number; total: number } | null;
};
type RegisteredStatus = StatusEntry & { id: string; order: number };
const priorities: Record<StatusLevel, number> = { error: 4, warning: 3, success: 2, info: 1 };
const priority = (entry: StatusEntry) => (entry.decision ? 5 : priorities[entry.level]);
const ongoing = (entry: StatusEntry) => entry.decision || entry.active || entry.progress !== undefined;
const signature = (entry: StatusEntry) => JSON.stringify([entry.level, entry.message]);
const optionalNotice = (entry: StatusEntry) =>
  !ongoing(entry) &&
  !entry.actions?.length &&
  (entry.level === "success" || (entry.level === "info" && entry.transient === true));

export function createStatusState() {
  const [entries, setEntries] = createSignal<RegisteredStatus[]>([]);
  const [selection, setSelection] = createSignal<string | null>(null);
  const [policy, setPolicy] = createSignal(defaultNotificationPolicy);
  const lifetimes = new Map<string, { started: number; timer?: ReturnType<typeof setTimeout> }>();
  const expired = new Map<string, string>();
  let sequence = 0;
  let disposed = false;
  const messages = createMemo(() =>
    [...entries()].sort((first, second) => priority(second) - priority(first) || second.order - first.order)
  );
  const current = createMemo(() => {
    const ordered = messages();
    return ordered[0]?.decision
      ? ordered[0]
      : (ordered.find((entry) => entry.id === selection()) ?? ordered[0]);
  });
  const clearLifetime = (id: string) => {
    const time = lifetimes.get(id);
    if (time?.timer !== undefined) clearTimeout(time.timer);
    lifetimes.delete(id);
  };
  const hide = (id: string) => {
    clearLifetime(id);
    setEntries((previous) => previous.filter((entry) => entry.id !== id));
    if (untrack(selection) === id) setSelection(null);
  };
  const remove = (id: string) => {
    expired.delete(id);
    hide(id);
  };
  const schedule = (entry: RegisteredStatus) => {
    const time = lifetimes.get(entry.id) ?? { started: Date.now() };
    if (time.timer !== undefined) clearTimeout(time.timer);
    lifetimes.set(entry.id, time);
    time.timer = setTimeout(
      () => {
        expired.set(entry.id, signature(entry));
        hide(entry.id);
      },
      Math.max(0, untrack(policy).toastDurationSec * 1000 - (Date.now() - time.started))
    );
  };
  onCleanup(() => {
    disposed = true;
    for (const id of lifetimes.keys()) clearLifetime(id);
    expired.clear();
  });
  return {
    messages,
    current,
    index: () => messages().findIndex((entry) => entry.id === current()?.id),
    configure: (value: Partial<NotificationPolicy> = defaultNotificationPolicy) => {
      if (disposed) return;
      const next = notificationPolicy(value);
      const previous = untrack(policy);
      if (
        previous.notificationsEnabled === next.notificationsEnabled &&
        previous.toastDurationSec === next.toastDurationSec
      )
        return;
      setPolicy(next);
      for (const entry of untrack(entries)) {
        if (!next.notificationsEnabled && optionalNotice(entry)) {
          expired.set(entry.id, signature(entry));
          hide(entry.id);
        } else if (!ongoing(entry)) schedule(entry);
      }
    },
    publish: (id: string, entry: StatusEntry) => {
      if (disposed) return;
      if (!entry.message.trim()) {
        remove(id);
        return;
      }
      const key = signature(entry);
      if (optionalNotice(entry) && !untrack(policy).notificationsEnabled) {
        expired.set(id, key);
        hide(id);
        return;
      }
      if (!ongoing(entry) && expired.get(id) === key) return;
      expired.delete(id);
      const previous = untrack(entries).find((message) => message.id === id);
      if (ongoing(entry) || !previous || signature(previous) !== key || ongoing(previous)) clearLifetime(id);
      if (!previous || priority(entry) > priority(previous)) setSelection(null);
      const next = { ...entry, id, order: previous?.order ?? ++sequence };
      setEntries((previous) => [...previous.filter((message) => message.id !== id), next]);
      if (!ongoing(entry)) schedule(next);
    },
    remove,
    move: (offset: number) => {
      const ordered = messages();
      if (current()?.decision || ordered.length < 2) return;
      const index = ordered.findIndex((entry) => entry.id === current()?.id);
      setSelection(ordered[(index + offset + ordered.length) % ordered.length]!.id);
    }
  };
}

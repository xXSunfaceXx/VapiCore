export type NotificationPolicy = {
  notificationsEnabled: boolean;
  toastDurationSec: number;
};

export const defaultNotificationPolicy: NotificationPolicy = {
  notificationsEnabled: true,
  toastDurationSec: 7
};

export function notificationPolicy(raw: Partial<NotificationPolicy>): NotificationPolicy {
  return {
    notificationsEnabled: typeof raw.notificationsEnabled === "boolean" ? raw.notificationsEnabled : true,
    toastDurationSec:
      typeof raw.toastDurationSec === "number" && Number.isFinite(raw.toastDurationSec)
        ? Math.min(60, Math.max(0.5, Math.round(raw.toastDurationSec * 100) / 100))
        : 7
  };
}

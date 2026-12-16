/** Native requests use the existing guarded renderer action, never a direct database mutation. */
export const desktopLockChannel = "vapicore:desktop:lock";
export const desktopLockReadyChannel = "vapicore:desktop:lock-ready";
export type DesktopLockReadiness = { token: string; ready: boolean; automaticReady?: boolean };
export type DesktopLockBridge = {
  onLockRequest: (handler: () => void) => () => void;
  setAutomaticLockReady: (ready: boolean) => void;
};

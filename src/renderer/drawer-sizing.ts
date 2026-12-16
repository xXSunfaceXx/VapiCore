export const DRAWER_DEFAULT_WIDTH = 336;

export const clampDrawerWidth = (requested: number, available: number): number => {
  const maximum = Math.max(0, Number.isFinite(available) ? available : 0);
  const safeRequested = Number.isFinite(requested) ? requested : DRAWER_DEFAULT_WIDTH;
  return Math.min(maximum, Math.max(Math.min(DRAWER_DEFAULT_WIDTH, maximum), safeRequested));
};

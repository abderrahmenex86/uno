export const RECONNECT_BASE_MS = 500;
export const RECONNECT_MAX_MS = 8000;

export function reconnectDelayMs(
  attempt: number,
  random: () => number = Math.random,
): number {
  return Math.round(
    Math.min(
      RECONNECT_MAX_MS,
      Math.min(
        RECONNECT_MAX_MS,
        RECONNECT_BASE_MS * 2 ** Math.max(0, attempt),
      ) *
        (0.8 + 0.4 * random()),
    ),
  );
}

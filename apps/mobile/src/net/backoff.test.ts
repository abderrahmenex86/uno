import {
  RECONNECT_BASE_MS,
  RECONNECT_MAX_MS,
  reconnectDelayMs,
} from '@/net/backoff';

describe('reconnectDelayMs', () => {
  it('exposes the documented base and cap', () => {
    expect(RECONNECT_BASE_MS).toBe(500);
    expect(RECONNECT_MAX_MS).toBe(8000);
  });

  it('doubles per attempt up to the cap with neutral jitter', () => {
    const random = () => 0.5;
    expect(reconnectDelayMs(0, random)).toBe(500);
    expect(reconnectDelayMs(1, random)).toBe(1000);
    expect(reconnectDelayMs(2, random)).toBe(2000);
    expect(reconnectDelayMs(3, random)).toBe(4000);
    expect(reconnectDelayMs(4, random)).toBe(8000);
    expect(reconnectDelayMs(9, random)).toBe(8000);
  });

  it('applies jitter of ±20%', () => {
    expect(reconnectDelayMs(0, () => 0)).toBe(400);
    expect(reconnectDelayMs(0, () => 1)).toBe(600);
  });

  it('never exceeds the cap even with positive jitter', () => {
    expect(reconnectDelayMs(4, () => 1)).toBe(8000);
    expect(reconnectDelayMs(9, () => 1)).toBe(8000);
  });

  it('treats negative attempts as attempt 0', () => {
    expect(reconnectDelayMs(-1, () => 0.5)).toBe(500);
    expect(reconnectDelayMs(-1, () => 0)).toBe(400);
  });
});

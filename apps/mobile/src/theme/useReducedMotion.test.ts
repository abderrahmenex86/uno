import { act, renderHook } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { useReducedMotion } from '@/theme/useReducedMotion';

type ReduceMotionListener = (enabled: boolean) => void;

describe('useReducedMotion', () => {
  let listener: ReduceMotionListener | null;
  let remove: jest.Mock;
  let isReduceSpy: jest.SpyInstance;
  let addListenerSpy: jest.SpyInstance;

  beforeEach(() => {
    listener = null;
    remove = jest.fn();
    isReduceSpy = jest
      .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
      .mockResolvedValue(true);
    addListenerSpy = jest
      .spyOn(AccessibilityInfo, 'addEventListener')
      .mockImplementation(((_event: string, handler: ReduceMotionListener) => {
        listener = handler;
        return { remove };
      }) as typeof AccessibilityInfo.addEventListener);
  });

  afterEach(() => {
    isReduceSpy.mockRestore();
    addListenerSpy.mockRestore();
  });

  it('resolves the initial preference from AccessibilityInfo', async () => {
    const { result, unmount } = await renderHook(() => useReducedMotion());
    await act(async () => {});
    expect(result.current).toBe(true);
    expect(isReduceSpy).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('defaults to false before the preference resolves', async () => {
    let resolvePreference: (value: boolean) => void = () => {};
    isReduceSpy.mockReturnValue(
      new Promise<boolean>((resolve) => {
        resolvePreference = resolve;
      }),
    );
    const { result, unmount } = await renderHook(() => useReducedMotion());
    expect(result.current).toBe(false);
    await act(async () => {
      resolvePreference(true);
    });
    expect(result.current).toBe(true);
    unmount();
  });

  it('updates when the reduceMotionChanged listener fires', async () => {
    isReduceSpy.mockResolvedValue(false);
    const { result, unmount } = await renderHook(() => useReducedMotion());
    await act(async () => {});
    expect(result.current).toBe(false);
    expect(addListenerSpy).toHaveBeenCalledWith(
      'reduceMotionChanged',
      expect.any(Function),
    );
    expect(listener).not.toBeNull();

    await act(async () => {
      listener?.(true);
    });
    expect(result.current).toBe(true);

    await act(async () => {
      listener?.(false);
    });
    expect(result.current).toBe(false);
    unmount();
  });

  it('unsubscribes on unmount', async () => {
    const { unmount } = await renderHook(() => useReducedMotion());
    await act(async () => {});
    expect(remove).not.toHaveBeenCalled();
    await act(async () => {
      unmount();
    });
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

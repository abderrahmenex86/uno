jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn().mockResolvedValue(undefined),
  notificationAsync: jest.fn().mockResolvedValue(undefined),
  selectionAsync: jest.fn().mockResolvedValue(undefined),
  ImpactFeedbackStyle: { Light: 'Light' },
  NotificationFeedbackType: { Success: 'Success', Warning: 'Warning' },
}));

import * as Haptics from 'expo-haptics';

import { haptic } from '@/game/haptics';

const impactAsync = jest.mocked(Haptics.impactAsync);
const notificationAsync = jest.mocked(Haptics.notificationAsync);
const selectionAsync = jest.mocked(Haptics.selectionAsync);

describe('haptic', () => {
  beforeEach(() => {
    impactAsync.mockReset().mockResolvedValue(undefined);
    notificationAsync.mockReset().mockResolvedValue(undefined);
    selectionAsync.mockReset().mockResolvedValue(undefined);
  });

  it.each(['select', 'play', 'draw'] as const)(
    'maps %s to a light impact',
    async (cue) => {
      await haptic(cue, false);
      expect(impactAsync).toHaveBeenCalledTimes(1);
      expect(impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light);
      expect(notificationAsync).not.toHaveBeenCalled();
    },
  );

  it('maps nudge to a selection haptic', async () => {
    await haptic('nudge', false);
    expect(selectionAsync).toHaveBeenCalledTimes(1);
    expect(selectionAsync).toHaveBeenCalledWith();
    expect(impactAsync).not.toHaveBeenCalled();
    expect(notificationAsync).not.toHaveBeenCalled();
  });

  it('maps win to a success notification', async () => {
    await haptic('win', false);
    expect(notificationAsync).toHaveBeenCalledTimes(1);
    expect(notificationAsync).toHaveBeenCalledWith(
      Haptics.NotificationFeedbackType.Success,
    );
    expect(impactAsync).not.toHaveBeenCalled();
  });

  it('maps warning to a warning notification', async () => {
    await haptic('warning', false);
    expect(notificationAsync).toHaveBeenCalledTimes(1);
    expect(notificationAsync).toHaveBeenCalledWith(
      Haptics.NotificationFeedbackType.Warning,
    );
    expect(impactAsync).not.toHaveBeenCalled();
  });

  it('does nothing when reduced motion is enabled', async () => {
    await haptic('select', true);
    await haptic('play', true);
    await haptic('draw', true);
    await haptic('win', true);
    await haptic('warning', true);
    await haptic('nudge', true);
    expect(impactAsync).not.toHaveBeenCalled();
    expect(notificationAsync).not.toHaveBeenCalled();
    expect(selectionAsync).not.toHaveBeenCalled();
  });

  it('swallows rejected haptics promises without throwing', async () => {
    impactAsync.mockRejectedValueOnce(new Error('haptics unavailable'));
    await expect(haptic('play', false)).resolves.toBeUndefined();
    expect(impactAsync).toHaveBeenCalledTimes(1);

    notificationAsync.mockRejectedValueOnce(new Error('haptics unavailable'));
    await expect(haptic('win', false)).resolves.toBeUndefined();
    expect(notificationAsync).toHaveBeenCalledTimes(1);
  });

  it('swallows a rejected or missing nudge selection without throwing', async () => {
    selectionAsync.mockRejectedValueOnce(new Error('haptics unavailable'));
    await expect(haptic('nudge', false)).resolves.toBeUndefined();
    expect(selectionAsync).toHaveBeenCalledTimes(1);

    const mutable = Haptics as { selectionAsync?: unknown };
    const original = mutable.selectionAsync;
    mutable.selectionAsync = undefined;
    try {
      await expect(haptic('nudge', false)).resolves.toBeUndefined();
    } finally {
      mutable.selectionAsync = original;
    }
    expect(selectionAsync).toHaveBeenCalledTimes(1);
  });
});

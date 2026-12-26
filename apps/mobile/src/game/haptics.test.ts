jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn().mockResolvedValue(undefined),
  notificationAsync: jest.fn().mockResolvedValue(undefined),
  ImpactFeedbackStyle: { Light: 'Light' },
  NotificationFeedbackType: { Success: 'Success', Warning: 'Warning' },
}));

import * as Haptics from 'expo-haptics';

import { haptic } from '@/game/haptics';

const impactAsync = jest.mocked(Haptics.impactAsync);
const notificationAsync = jest.mocked(Haptics.notificationAsync);

describe('haptic', () => {
  beforeEach(() => {
    impactAsync.mockReset().mockResolvedValue(undefined);
    notificationAsync.mockReset().mockResolvedValue(undefined);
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
    expect(impactAsync).not.toHaveBeenCalled();
    expect(notificationAsync).not.toHaveBeenCalled();
  });

  it('swallows rejected haptics promises without throwing', async () => {
    impactAsync.mockRejectedValueOnce(new Error('haptics unavailable'));
    await expect(haptic('play', false)).resolves.toBeUndefined();
    expect(impactAsync).toHaveBeenCalledTimes(1);

    notificationAsync.mockRejectedValueOnce(new Error('haptics unavailable'));
    await expect(haptic('win', false)).resolves.toBeUndefined();
    expect(notificationAsync).toHaveBeenCalledTimes(1);
  });
});

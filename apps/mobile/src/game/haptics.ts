import * as Haptics from 'expo-haptics';

export type HapticCue =
  | 'select'
  | 'play'
  | 'draw'
  | 'win'
  | 'warning'
  | 'nudge';

/**
 * Fire a best-effort haptic cue. Disabled entirely under reduced motion and
 * never throws, even when the device has no haptics engine.
 */
export async function haptic(
  cue: HapticCue,
  reducedMotion: boolean,
): Promise<void> {
  if (reducedMotion) {
    return;
  }
  try {
    if (cue === 'win') {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return;
    }
    if (cue === 'warning') {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    if (cue === 'nudge') {
      await Haptics.selectionAsync();
      return;
    }
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  } catch {
    // Haptics are optional feedback; swallow unsupported/rejected calls.
  }
}

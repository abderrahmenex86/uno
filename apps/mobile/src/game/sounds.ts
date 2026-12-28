import { createAudioPlayer, type AudioPlayer } from 'expo-audio';

import { useSoundStore } from '@/store/sound';

export type SoundCue =
  | 'select'
  | 'play'
  | 'draw'
  | 'turn'
  | 'uno'
  | 'win'
  | 'warning';

export const SOUND_CUES: readonly SoundCue[] = [
  'select',
  'play',
  'draw',
  'turn',
  'uno',
  'win',
  'warning',
];

const CUE_SOURCES: Record<SoundCue, number> = {
  select: require('@/assets/sounds/select.wav'),
  play: require('@/assets/sounds/play.wav'),
  draw: require('@/assets/sounds/draw.wav'),
  turn: require('@/assets/sounds/turn.wav'),
  uno: require('@/assets/sounds/uno.wav'),
  win: require('@/assets/sounds/win.wav'),
  warning: require('@/assets/sounds/warning.wav'),
};

const players = new Map<SoundCue, AudioPlayer>();

/**
 * Fire a best-effort sound cue. Silently skips while muted and never throws,
 * even before hydration or when the audio backend is unavailable.
 */
export function playSound(cue: SoundCue): void {
  try {
    if (useSoundStore.getState().muted) {
      return;
    }
    let player = players.get(cue);
    if (player === undefined) {
      const created = createAudioPlayer(CUE_SOURCES[cue]) as
        | AudioPlayer
        | null
        | undefined;
      if (created === null || created === undefined) {
        return;
      }
      player = created;
      players.set(cue, player);
    }
    try {
      void Promise.resolve(player.seekTo(0)).catch(() => undefined);
    } catch {
      // Seeking is best-effort; still attempt playback.
    }
    try {
      player.play();
    } catch {
      // Playback is optional feedback; swallow unsupported/rejected calls.
    }
  } catch {
    // Sound effects must never break gameplay.
  }
}

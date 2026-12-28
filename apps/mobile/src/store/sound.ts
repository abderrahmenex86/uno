import { create } from 'zustand';

import { loadSoundMuted, saveSoundMuted } from '@/storage/sound';

export interface SoundState {
  muted: boolean;
  hydrated: boolean;
  hydrate(): Promise<void>;
  setMuted(muted: boolean): Promise<void>;
}

export const useSoundStore = create<SoundState>()((set) => ({
  muted: false,
  hydrated: false,
  hydrate: async () => {
    try {
      const muted = await loadSoundMuted();
      set({ muted, hydrated: true });
    } catch {
      set({ muted: false, hydrated: true });
    }
  },
  setMuted: async (muted) => {
    set({ muted });
    try {
      await saveSoundMuted(muted);
    } catch {
      // Best effort persistence; keep the immediate in-memory mute state.
    }
  },
}));

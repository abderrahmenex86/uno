import { create } from 'zustand';

import {
  clearRecentRoom,
  loadName,
  loadRecentRoom,
  saveName,
  saveRecentRoom,
  type SavedRoom,
} from '@/storage/profile';

export interface ProfileState {
  name: string;
  recent: SavedRoom | null;
  hydrated: boolean;
  hydrate(): Promise<void>;
  setName(name: string): Promise<void>;
  rememberRoom(room: SavedRoom): Promise<void>;
  forgetRoom(): Promise<void>;
}

export const useProfile = create<ProfileState>()((set) => ({
  name: '',
  recent: null,
  hydrated: false,
  hydrate: async () => {
    const [name, recent] = await Promise.all([loadName(), loadRecentRoom()]);
    set({ name: name ?? '', recent, hydrated: true });
  },
  setName: async (name) => {
    const trimmed = name.trim();
    set({ name: trimmed });
    await saveName(trimmed);
  },
  rememberRoom: async (room) => {
    set({ recent: room });
    await saveRecentRoom(room);
  },
  forgetRoom: async () => {
    set({ recent: null });
    await clearRecentRoom();
  },
}));

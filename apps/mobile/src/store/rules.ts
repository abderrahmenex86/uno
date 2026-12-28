import type { RulesConfig } from '@uno/protocol';
import { create } from 'zustand';

import { loadLastRules, saveLastRules } from '@/storage/rules';

export interface RulesState {
  lastRules: RulesConfig | null;
  hydrated: boolean;
  hydrate(): Promise<void>;
  setLastRules(config: RulesConfig): Promise<void>;
}

export const useRulesStore = create<RulesState>()((set) => ({
  lastRules: null,
  hydrated: false,
  hydrate: async () => {
    const lastRules = await loadLastRules();
    set({ lastRules, hydrated: true });
  },
  setLastRules: async (config) => {
    set({ lastRules: { ...config } });
    await saveLastRules(config);
  },
}));

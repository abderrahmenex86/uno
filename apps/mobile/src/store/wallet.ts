import {
  PERMANENT_BOOST_ID,
  type ItemId,
  type RoomView,
  type ShopItemId,
} from '@uno/protocol';
import { create } from 'zustand';

import { shopItem } from '@/game/shop';
import {
  emptyWallet,
  loadWallet,
  saveWallet,
  type WalletData,
} from '@/storage/wallet';

const MAX_HISTORY = 200;

export interface WalletState extends WalletData {
  hydrated: boolean;
  hydrate(): Promise<void>;
  creditRound(key: string, points: number): void;
  buyItem(itemId: ShopItemId): boolean;
  consumeItem(itemId: ItemId): boolean;
  applyPenalty(id: string, amount: number): boolean;
  reset(): void;
}

function persistCurrent(get: () => WalletState): void {
  const state = get();
  void saveWallet({
    points: state.points,
    inventory: { ...state.inventory },
    permanentSpecialBoost: state.permanentSpecialBoost,
    creditedRounds: [...state.creditedRounds],
    appliedPenaltyIds: [...state.appliedPenaltyIds],
  });
}

export const useWalletStore = create<WalletState>()((set, get) => ({
  ...emptyWallet(),
  hydrated: false,

  hydrate: async () => {
    const data = await loadWallet();
    set({ ...data, hydrated: true });
  },

  creditRound: (key, points) => {
    const state = get();
    if (
      !Number.isFinite(points) ||
      points <= 0 ||
      state.creditedRounds.includes(key)
    ) {
      return;
    }
    set({
      points: state.points + points,
      creditedRounds: [...state.creditedRounds, key].slice(-MAX_HISTORY),
    });
    persistCurrent(get);
  },

  buyItem: (itemId) => {
    const state = get();
    const price = shopItem(itemId).price;
    if (itemId === PERMANENT_BOOST_ID) {
      if (state.permanentSpecialBoost || state.points < price) {
        return false;
      }
      set({
        points: state.points - price,
        permanentSpecialBoost: true,
      });
      persistCurrent(get);
      return true;
    }
    if (state.points < price) {
      return false;
    }
    set({
      points: state.points - price,
      inventory: {
        ...state.inventory,
        [itemId]: state.inventory[itemId] + 1,
      },
    });
    persistCurrent(get);
    return true;
  },

  consumeItem: (itemId) => {
    const state = get();
    const owned = state.inventory[itemId];
    if (owned <= 0) {
      return false;
    }
    set({
      inventory: { ...state.inventory, [itemId]: owned - 1 },
    });
    persistCurrent(get);
    return true;
  },

  applyPenalty: (id, amount) => {
    const state = get();
    if (
      !Number.isFinite(amount) ||
      amount <= 0 ||
      state.appliedPenaltyIds.includes(id)
    ) {
      return false;
    }
    set({
      points: Math.max(0, state.points - amount),
      appliedPenaltyIds: [...state.appliedPenaltyIds, id].slice(-MAX_HISTORY),
    });
    persistCurrent(get);
    return true;
  },

  reset: () => {
    set({ ...emptyWallet(), hydrated: false });
  },
}));

export function walletCreditKey(
  view: Pick<RoomView, 'code' | 'matchId'>,
  round: number,
): string {
  const matchId = view.matchId;
  if (typeof matchId === 'string' && matchId.length > 0) {
    return `${view.code}:${matchId}:${round}`;
  }
  return `${view.code}:${round}`;
}

export function syncWalletFromView(view: RoomView): number {
  const roundResult = view.game?.roundResult;
  if (roundResult !== undefined && roundResult !== null) {
    if (roundResult.winnerId === view.you.id) {
      useWalletStore
        .getState()
        .creditRound(
          walletCreditKey(view, roundResult.round),
          roundResult.roundPoints,
        );
    }
  }
  let total = 0;
  for (const penalty of view.walletPenalties ?? []) {
    if (penalty.playerId !== view.you.id) {
      continue;
    }
    const amount = Math.abs(penalty.points);
    if (useWalletStore.getState().applyPenalty(penalty.id, amount)) {
      total += amount;
    }
  }
  for (const award of view.walletAwards ?? []) {
    if (award.playerId !== view.you.id) {
      continue;
    }
    useWalletStore.getState().creditRound(`award:${award.id}`, award.points);
  }
  return total;
}

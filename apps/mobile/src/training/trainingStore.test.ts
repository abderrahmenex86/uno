import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Card } from '@uno/protocol';

import {
  PROFILE_RECENT_KEY,
  saveRecentRoom,
  type SavedRoom,
} from '@/storage/profile';
import { WALLET_STORAGE_KEY } from '@/storage/wallet';
import { useProfile } from '@/store/profile';
import type { SessionStore } from '@/store/session';
import { useWalletStore } from '@/store/wallet';
import {
  TRAINING_BOT_ID,
  TRAINING_CODE,
  TRAINING_PLAYER_ID,
} from '@/training/trainingSocket';
import { createTrainingStore } from '@/training/trainingStore';

const RECENT_ROOM: SavedRoom = {
  code: 'K7M2QX',
  token: 'tok-123',
  name: 'Aya',
  savedAt: 1_000,
};

const red5: Card = { id: 'red5', kind: 'number', color: 'red', value: 5 };

const openStores: SessionStore[] = [];

function makeStore(): SessionStore {
  const store = createTrainingStore('Aya', { seed: () => 7 });
  openStores.push(store);
  return store;
}

function walletSnapshot() {
  const state = useWalletStore.getState();
  return {
    points: state.points,
    inventory: { ...state.inventory },
    creditedRounds: [...state.creditedRounds],
    appliedPenaltyIds: [...state.appliedPenaltyIds],
  };
}

function sendTrainingWin(store: SessionStore): void {
  const view = store.getState().view;
  if (view === null || view.game === null) {
    throw new Error('Expected an active training view');
  }
  store.getState().handleServerMessage({
    t: 'state',
    seq: 2,
    view: {
      ...view,
      phase: 'matchOver',
      game: {
        ...view.game,
        phase: 'matchOver',
        roundResult: {
          round: 1,
          winnerId: TRAINING_PLAYER_ID,
          roundPoints: 42,
          scores: { [TRAINING_PLAYER_ID]: 42, [TRAINING_BOT_ID]: 0 },
          hands: {
            [TRAINING_PLAYER_ID]: [],
            [TRAINING_BOT_ID]: [red5],
          },
          matchWinnerId: TRAINING_PLAYER_ID,
        },
      },
    },
    events: [],
  });
}

describe('createTrainingStore', () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    await AsyncStorage.clear();
    jest.clearAllMocks();
    useWalletStore.getState().reset();
    useProfile.setState({ name: 'Aya', recent: null, hydrated: false });
  });

  afterEach(async () => {
    for (const store of openStores.splice(0)) {
      store.getState().reset();
    }
    useWalletStore.getState().reset();
    useProfile.setState({ name: '', recent: null, hydrated: false });
    await AsyncStorage.clear();
  });

  it('starts an offline playing match without touching wallet or recent room', async () => {
    useWalletStore.setState({
      points: 120,
      inventory: { truth: 1, dare: 0, seer: 0, shield: 0, boost: 0 },
    });
    useProfile.setState({ name: 'Aya', recent: RECENT_ROOM, hydrated: true });
    const walletBefore = walletSnapshot();

    const store = makeStore();
    const state = store.getState();

    expect(state.view).not.toBeNull();
    expect(state.view).toMatchObject({
      code: TRAINING_CODE,
      phase: 'playing',
      hostId: TRAINING_PLAYER_ID,
      you: { id: TRAINING_PLAYER_ID, name: 'Aya', isHost: true },
    });
    expect(state.view?.players.map((player) => player.id)).toEqual([
      TRAINING_PLAYER_ID,
      TRAINING_BOT_ID,
    ]);
    expect(state.view?.players.map((player) => player.name)).toEqual([
      'Aya',
      'Bot',
    ]);
    expect(state.status).toBe('open');
    expect(state.synced).toBe(true);
    expect(state.joining).toBe(false);
    expect(state.terminal).toBeNull();

    expect(walletSnapshot()).toEqual(walletBefore);
    expect(useProfile.getState().recent).toEqual(RECENT_ROOM);
    expect(await AsyncStorage.getItem(WALLET_STORAGE_KEY)).toBeNull();
    expect(await AsyncStorage.getItem(PROFILE_RECENT_KEY)).toBeNull();

    store.getState().reset();
  });

  it('never credits wallet points or toasts on a training win', async () => {
    useWalletStore.setState({ points: 120 });
    const walletBefore = walletSnapshot();

    const store = makeStore();
    sendTrainingWin(store);

    expect(store.getState().view?.phase).toBe('matchOver');
    expect(walletSnapshot()).toEqual(walletBefore);
    expect(useWalletStore.getState().points).toBe(120);
    expect(store.getState().toasts).toEqual([]);
    expect(await AsyncStorage.getItem(WALLET_STORAGE_KEY)).toBeNull();
  });

  it('does not save or clear a recent room', async () => {
    for (const recent of [RECENT_ROOM, null]) {
      await AsyncStorage.clear();
      useProfile.setState({ name: 'Aya', recent, hydrated: true });
      if (recent !== null) {
        await saveRecentRoom(recent);
      }

      const store = makeStore();
      sendTrainingWin(store);

      expect(useProfile.getState().recent).toEqual(recent);
      expect(await AsyncStorage.getItem(PROFILE_RECENT_KEY)).toBe(
        recent === null ? null : JSON.stringify(recent),
      );
      store.getState().reset();
    }
  });

  it('ignores recent-room persistence paths in the session store', async () => {
    useProfile.setState({ name: 'Aya', recent: RECENT_ROOM, hydrated: true });
    await saveRecentRoom(RECENT_ROOM);

    const store = makeStore();
    const view = store.getState().view;
    if (view === null) {
      throw new Error('Expected an active training view');
    }

    store.getState().handleServerMessage({
      t: 'joined',
      token: 'tok-synthetic',
      seq: 5,
      view,
    });
    expect(useProfile.getState().recent).toEqual(RECENT_ROOM);
    expect(await AsyncStorage.getItem(PROFILE_RECENT_KEY)).toBe(
      JSON.stringify(RECENT_ROOM),
    );

    store.getState().handleSocketStatus('reconnecting');
    store.getState().handleServerMessage({
      t: 'error',
      code: 'bad_token',
      message: 'Synthetic error',
    });
    expect(useProfile.getState().recent).toEqual(RECENT_ROOM);
    expect(await AsyncStorage.getItem(PROFILE_RECENT_KEY)).toBe(
      JSON.stringify(RECENT_ROOM),
    );
  });
});

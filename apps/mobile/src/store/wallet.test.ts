import AsyncStorage from '@react-native-async-storage/async-storage';
import type { RoomView } from '@uno/protocol';

import {
  WALLET_STORAGE_KEY,
  emptyWallet,
  saveWallet,
  type WalletData,
} from '@/storage/wallet';
import { syncWalletFromView, useWalletStore } from '@/store/wallet';

function storedWallet(overrides: Partial<WalletData> = {}): WalletData {
  return {
    ...emptyWallet(),
    ...overrides,
  };
}

function makeView(overrides: Partial<RoomView> = {}): RoomView {
  return {
    code: 'K7M2QX',
    phase: 'lobby',
    hostId: 'p1',
    settings: {
      stackDraw2: false,
      stackDraw4: false,
      stackDraw4OnDraw2: false,
      stackDraw2OnDraw4: false,
      sevenZero: false,
      jumpIn: false,
      drawUntilPlayable: false,
      challengeWild4: true,
      callUno: true,
      matchMode: 'single',
    },
    players: [
      {
        id: 'p1',
        name: 'Aya',
        isHost: true,
        online: true,
        cardCount: 0,
        score: 0,
      },
      {
        id: 'p2',
        name: 'Yacine',
        isHost: false,
        online: true,
        cardCount: 0,
        score: 0,
      },
    ],
    you: { id: 'p1', name: 'Aya', isHost: true },
    game: null,
    offlineWaitInMs: null,
    ...overrides,
  };
}

function makeRoundOverView(
  roundPoints: number,
  overrides: {
    winnerId?: string;
    round?: number;
    youId?: string;
    matchId?: string;
  } = {},
): RoomView {
  const winnerId = overrides.winnerId ?? 'p1';
  const round = overrides.round ?? 1;
  const youId = overrides.youId ?? 'p1';
  const base = makeView({ phase: 'roundOver' });
  return makeView({
    ...base,
    ...(overrides.matchId !== undefined ? { matchId: overrides.matchId } : {}),
    phase: 'roundOver',
    you:
      youId === 'p1'
        ? { id: 'p1', name: 'Aya', isHost: true }
        : { id: 'p2', name: 'Yacine', isHost: false },
    game: {
      phase: 'playing',
      round,
      dealerId: 'p1',
      currentPlayerId: 'p1',
      direction: 1,
      activeColor: null,
      topCard: { id: 'c0', kind: 'number', color: 'red', value: 5 },
      drawPileCount: 0,
      discardCount: 10,
      players: [
        { id: 'p1', name: 'Aya', cardCount: 0, score: 0 },
        { id: 'p2', name: 'Yacine', cardCount: 3, score: 0 },
      ],
      you: {
        id: youId,
        hand: [],
        playableCardIds: [],
        stackableCardIds: [],
        canDraw: false,
        canPass: false,
        canArmUno: false,
        canCallUnoNow: false,
        canCatchUno: false,
        canAcceptPenalty: false,
        canChallenge: false,
        drawnCardId: null,
      },
      pending: null,
      unoWindow: null,
      jumpInOpen: false,
      roundResult: {
        round,
        winnerId,
        roundPoints,
        scores: { p1: 0, p2: 0 },
        hands: { p1: [], p2: [] },
      },
    },
  });
}

describe('useWalletStore', () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    await AsyncStorage.clear();
    jest.clearAllMocks();
    useWalletStore.getState().reset();
  });

  afterEach(() => {
    useWalletStore.getState().reset();
  });

  it('starts empty and not hydrated', () => {
    expect(useWalletStore.getState()).toMatchObject({
      points: 0,
      inventory: { truth: 0, dare: 0, seer: 0, shield: 0, boost: 0 },
      permanentSpecialBoost: false,
      creditedRounds: [],
      appliedPenaltyIds: [],
      hydrated: false,
    });
  });

  describe('hydrate', () => {
    it('loads the stored wallet and marks hydrated', async () => {
      await saveWallet(
        storedWallet({
          points: 500,
          inventory: { truth: 1, dare: 2, seer: 3, shield: 4, boost: 5 },
          permanentSpecialBoost: true,
          creditedRounds: ['K7M2QX:1'],
          appliedPenaltyIds: ['pen-1'],
        }),
      );

      await useWalletStore.getState().hydrate();

      expect(useWalletStore.getState()).toMatchObject({
        points: 500,
        inventory: { truth: 1, dare: 2, seer: 3, shield: 4, boost: 5 },
        permanentSpecialBoost: true,
        creditedRounds: ['K7M2QX:1'],
        appliedPenaltyIds: ['pen-1'],
        hydrated: true,
      });
    });

    it('starts empty and marks hydrated when nothing is stored', async () => {
      await useWalletStore.getState().hydrate();

      expect(useWalletStore.getState()).toMatchObject({
        ...emptyWallet(),
        hydrated: true,
      });
    });
  });

  describe('creditRound', () => {
    it('adds points once per round key and persists', async () => {
      useWalletStore.getState().creditRound('K7M2QX:1', 40);

      expect(useWalletStore.getState()).toMatchObject({
        points: 40,
        creditedRounds: ['K7M2QX:1'],
      });

      useWalletStore.getState().creditRound('K7M2QX:1', 40);
      expect(useWalletStore.getState()).toMatchObject({
        points: 40,
        creditedRounds: ['K7M2QX:1'],
      });

      expect(
        JSON.parse((await AsyncStorage.getItem(WALLET_STORAGE_KEY)) ?? ''),
      ).toMatchObject({
        points: 40,
        creditedRounds: ['K7M2QX:1'],
      });
    });

    it('ignores zero and negative points without recording the key', () => {
      useWalletStore.getState().creditRound('K7M2QX:1', 0);
      useWalletStore.getState().creditRound('K7M2QX:2', -40);

      expect(useWalletStore.getState()).toMatchObject({
        points: 0,
        creditedRounds: [],
      });
    });

    it('keeps only the most recent 200 credited round keys', () => {
      for (let index = 0; index < 205; index += 1) {
        useWalletStore.getState().creditRound(`K7M2QX:${index}`, 1);
      }

      const state = useWalletStore.getState();
      expect(state.points).toBe(205);
      expect(state.creditedRounds).toHaveLength(200);
      expect(state.creditedRounds[0]).toBe('K7M2QX:5');
      expect(state.creditedRounds[199]).toBe('K7M2QX:204');
    });
  });

  describe('buyItem', () => {
    it('deducts the catalog price and increments inventory', () => {
      useWalletStore.getState().creditRound('K7M2QX:1', 1000);

      expect(useWalletStore.getState().buyItem('truth')).toBe(true);
      expect(useWalletStore.getState()).toMatchObject({
        points: 800,
        inventory: { truth: 1, dare: 0 },
      });

      expect(useWalletStore.getState().buyItem('dare')).toBe(true);
      expect(useWalletStore.getState()).toMatchObject({
        points: 100,
        inventory: { truth: 1, dare: 1 },
      });
    });

    it('allows an exact balance purchase', () => {
      useWalletStore.getState().creditRound('K7M2QX:1', 200);

      expect(useWalletStore.getState().buyItem('truth')).toBe(true);
      expect(useWalletStore.getState().points).toBe(0);
    });

    it('rejects purchases the wallet cannot afford', () => {
      useWalletStore.getState().creditRound('K7M2QX:1', 199);

      expect(useWalletStore.getState().buyItem('truth')).toBe(false);
      expect(useWalletStore.getState()).toMatchObject({
        points: 199,
        inventory: { truth: 0, dare: 0 },
      });

      useWalletStore.getState().creditRound('K7M2QX:2', 500);
      expect(useWalletStore.getState().points).toBe(699);
      expect(useWalletStore.getState().buyItem('dare')).toBe(false);
      expect(useWalletStore.getState()).toMatchObject({
        points: 699,
        inventory: { truth: 0, dare: 0 },
      });
    });

    it('persists the updated wallet', async () => {
      useWalletStore.getState().creditRound('K7M2QX:1', 300);
      jest.clearAllMocks();

      expect(useWalletStore.getState().buyItem('truth')).toBe(true);

      await Promise.resolve();
      expect(
        JSON.parse((await AsyncStorage.getItem(WALLET_STORAGE_KEY)) ?? ''),
      ).toMatchObject({
        points: 100,
        inventory: { truth: 1, dare: 0 },
      });
    });

    it('buys seer for 150, shield for 200, and boost for 250', () => {
      useWalletStore.getState().creditRound('K7M2QX:1', 600);

      expect(useWalletStore.getState().buyItem('seer')).toBe(true);
      expect(useWalletStore.getState().points).toBe(450);

      expect(useWalletStore.getState().buyItem('shield')).toBe(true);
      expect(useWalletStore.getState().points).toBe(250);

      expect(useWalletStore.getState().buyItem('boost')).toBe(true);
      expect(useWalletStore.getState()).toMatchObject({
        points: 0,
        inventory: { truth: 0, dare: 0, seer: 1, shield: 1, boost: 1 },
        permanentSpecialBoost: false,
      });
    });

    it.each([
      ['seer', 149],
      ['shield', 199],
      ['boost', 249],
      ['permanent_boost', 1499],
    ] as const)('rejects %s when points are below %d', (itemId, insufficient) => {
      useWalletStore.getState().creditRound('K7M2QX:1', insufficient);

      expect(useWalletStore.getState().buyItem(itemId)).toBe(false);
      expect(useWalletStore.getState()).toMatchObject({
        points: insufficient,
        inventory: { truth: 0, dare: 0, seer: 0, shield: 0, boost: 0 },
        permanentSpecialBoost: false,
      });
    });

    it('sets the permanent boost flag for 1500 and refuses a second purchase', async () => {
      useWalletStore.getState().creditRound('K7M2QX:1', 5000);

      expect(useWalletStore.getState().buyItem('permanent_boost')).toBe(true);
      expect(useWalletStore.getState()).toMatchObject({
        points: 3500,
        inventory: { truth: 0, dare: 0, seer: 0, shield: 0, boost: 0 },
        permanentSpecialBoost: true,
      });

      expect(useWalletStore.getState().buyItem('permanent_boost')).toBe(false);
      expect(useWalletStore.getState()).toMatchObject({
        points: 3500,
        permanentSpecialBoost: true,
      });

      await Promise.resolve();
      expect(
        JSON.parse((await AsyncStorage.getItem(WALLET_STORAGE_KEY)) ?? ''),
      ).toMatchObject({
        points: 3500,
        permanentSpecialBoost: true,
      });
    });
  });

  describe('consumeItem', () => {
    it('decrements an owned item and refuses when empty', async () => {
      useWalletStore.getState().creditRound('K7M2QX:1', 300);
      useWalletStore.getState().buyItem('truth');

      expect(useWalletStore.getState().consumeItem('truth')).toBe(true);
      expect(useWalletStore.getState().inventory.truth).toBe(0);
      expect(useWalletStore.getState().consumeItem('truth')).toBe(false);
      expect(useWalletStore.getState().consumeItem('dare')).toBe(false);

      await Promise.resolve();
      expect(
        JSON.parse((await AsyncStorage.getItem(WALLET_STORAGE_KEY)) ?? ''),
      ).toMatchObject({
        inventory: { truth: 0, dare: 0 },
      });
    });

    it('decrements only owned seer, shield, and boost items', async () => {
      useWalletStore.getState().creditRound('K7M2QX:1', 1000);
      useWalletStore.getState().buyItem('seer');
      useWalletStore.getState().buyItem('shield');
      useWalletStore.getState().buyItem('boost');

      expect(useWalletStore.getState().consumeItem('seer')).toBe(true);
      expect(useWalletStore.getState()).toMatchObject({
        inventory: { truth: 0, dare: 0, seer: 0, shield: 1, boost: 1 },
      });
      expect(useWalletStore.getState().consumeItem('seer')).toBe(false);
      expect(useWalletStore.getState().consumeItem('shield')).toBe(true);
      expect(useWalletStore.getState()).toMatchObject({
        inventory: { truth: 0, dare: 0, seer: 0, shield: 0, boost: 1 },
      });
      expect(useWalletStore.getState().consumeItem('boost')).toBe(true);
      expect(useWalletStore.getState()).toMatchObject({
        inventory: { truth: 0, dare: 0, seer: 0, shield: 0, boost: 0 },
      });
      expect(useWalletStore.getState().consumeItem('boost')).toBe(false);

      await Promise.resolve();
      expect(
        JSON.parse((await AsyncStorage.getItem(WALLET_STORAGE_KEY)) ?? ''),
      ).toMatchObject({
        inventory: { truth: 0, dare: 0, seer: 0, shield: 0, boost: 0 },
      });
    });
  });

  describe('applyPenalty', () => {
    it('deducts once per penalty id and reports whether it applied', () => {
      useWalletStore.getState().creditRound('K7M2QX:1', 250);

      expect(useWalletStore.getState().applyPenalty('pen-1', 100)).toBe(true);
      expect(useWalletStore.getState()).toMatchObject({
        points: 150,
        appliedPenaltyIds: ['pen-1'],
      });

      expect(useWalletStore.getState().applyPenalty('pen-1', 100)).toBe(false);
      expect(useWalletStore.getState()).toMatchObject({
        points: 150,
        appliedPenaltyIds: ['pen-1'],
      });
    });

    it('floors the balance at zero', () => {
      useWalletStore.getState().creditRound('K7M2QX:1', 30);

      expect(useWalletStore.getState().applyPenalty('pen-1', 100)).toBe(true);
      expect(useWalletStore.getState()).toMatchObject({
        points: 0,
        appliedPenaltyIds: ['pen-1'],
      });
    });

    it('ignores zero and negative amounts without recording the id', () => {
      useWalletStore.getState().creditRound('K7M2QX:1', 100);

      expect(useWalletStore.getState().applyPenalty('pen-1', 0)).toBe(false);
      expect(useWalletStore.getState().applyPenalty('pen-2', -50)).toBe(false);
      expect(useWalletStore.getState()).toMatchObject({
        points: 100,
        appliedPenaltyIds: [],
      });
    });

    it('keeps only the most recent 200 applied penalty ids', () => {
      for (let index = 0; index < 205; index += 1) {
        useWalletStore.getState().applyPenalty(`pen-${index}`, 1);
      }

      const state = useWalletStore.getState();
      expect(state.appliedPenaltyIds).toHaveLength(200);
      expect(state.appliedPenaltyIds[0]).toBe('pen-5');
      expect(state.appliedPenaltyIds[199]).toBe('pen-204');
    });
  });

  describe('reset', () => {
    it('returns to the empty wallet without marking hydrated or persisting', async () => {
      useWalletStore.getState().creditRound('K7M2QX:1', 300);
      useWalletStore.getState().buyItem('truth');
      await Promise.resolve();
      const storedBeforeReset = await AsyncStorage.getItem(WALLET_STORAGE_KEY);
      jest.clearAllMocks();

      useWalletStore.getState().reset();

      expect(useWalletStore.getState()).toMatchObject({
        ...emptyWallet(),
        hydrated: false,
      });
      expect(AsyncStorage.setItem).not.toHaveBeenCalled();
      expect(await AsyncStorage.getItem(WALLET_STORAGE_KEY)).toBe(
        storedBeforeReset,
      );
    });
  });

  describe('storage failure tolerance', () => {
    it('updates memory synchronously when persistence rejects', async () => {
      jest
        .spyOn(AsyncStorage, 'setItem')
        .mockRejectedValue(new Error('write failed'));

      expect(() => {
        useWalletStore.getState().creditRound('K7M2QX:1', 1000);
        expect(useWalletStore.getState().points).toBe(1000);
        expect(useWalletStore.getState().buyItem('truth')).toBe(true);
        expect(useWalletStore.getState().inventory.truth).toBe(1);
        expect(useWalletStore.getState().consumeItem('truth')).toBe(true);
        expect(useWalletStore.getState().applyPenalty('pen-1', 100)).toBe(
          true,
        );
      }).not.toThrow();

      expect(useWalletStore.getState()).toMatchObject({
        points: 700,
        inventory: { truth: 0, dare: 0 },
        appliedPenaltyIds: ['pen-1'],
      });

      await Promise.resolve();
      await Promise.resolve();
    });
  });
});

describe('syncWalletFromView', () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    await AsyncStorage.clear();
    jest.clearAllMocks();
    useWalletStore.getState().reset();
  });

  afterEach(() => {
    useWalletStore.getState().reset();
  });

  it('credits the local winner once across repeated views', () => {
    const view = makeRoundOverView(40);

    expect(syncWalletFromView(view)).toBe(0);
    expect(useWalletStore.getState()).toMatchObject({
      points: 40,
      creditedRounds: ['K7M2QX:1'],
    });

    expect(syncWalletFromView(view)).toBe(0);
    expect(useWalletStore.getState()).toMatchObject({
      points: 40,
      creditedRounds: ['K7M2QX:1'],
    });
  });

  it('credits a new round separately', () => {
    expect(syncWalletFromView(makeRoundOverView(40, { round: 1 }))).toBe(0);
    expect(syncWalletFromView(makeRoundOverView(25, { round: 2 }))).toBe(0);

    expect(useWalletStore.getState()).toMatchObject({
      points: 65,
      creditedRounds: ['K7M2QX:1', 'K7M2QX:2'],
    });
  });

  it('credits same-round wins from separate matches with match-scoped keys', () => {
    expect(syncWalletFromView(makeRoundOverView(40, { matchId: 'm1' }))).toBe(0);
    expect(syncWalletFromView(makeRoundOverView(25, { matchId: 'm2' }))).toBe(0);

    expect(useWalletStore.getState()).toMatchObject({
      points: 65,
      creditedRounds: ['K7M2QX:m1:1', 'K7M2QX:m2:1'],
    });
  });

  it('credits a repeated same-match round only once', () => {
    const view = makeRoundOverView(40, { matchId: 'm1' });

    expect(syncWalletFromView(view)).toBe(0);
    expect(syncWalletFromView(view)).toBe(0);

    expect(useWalletStore.getState()).toMatchObject({
      points: 40,
      creditedRounds: ['K7M2QX:m1:1'],
    });
  });

  it('uses the match-scoped key when a matchId is present', () => {
    expect(syncWalletFromView(makeRoundOverView(40, { matchId: 'm1' }))).toBe(0);

    expect(useWalletStore.getState().creditedRounds).toEqual(['K7M2QX:m1:1']);
  });

  it('falls back to the code-and-round key for an empty matchId', () => {
    expect(syncWalletFromView(makeRoundOverView(40, { matchId: '' }))).toBe(0);

    expect(useWalletStore.getState()).toMatchObject({
      points: 40,
      creditedRounds: ['K7M2QX:1'],
    });
  });

  it('ignores views without a round result, losers, and zero points', () => {
    syncWalletFromView(makeView());
    syncWalletFromView(makeRoundOverView(40, { winnerId: 'p2' }));
    syncWalletFromView(makeRoundOverView(0));

    expect(useWalletStore.getState()).toMatchObject({
      points: 0,
      creditedRounds: [],
    });
  });

  it('applies only self penalties once and returns the newly applied total', () => {
    useWalletStore.getState().creditRound('K7M2QX:1', 250);
    const view = makeView({
      walletPenalties: [
        { id: 'pen-self', playerId: 'p1', points: -100 },
        { id: 'pen-other', playerId: 'p2', points: -100 },
      ],
    });

    expect(syncWalletFromView(view)).toBe(100);
    expect(useWalletStore.getState()).toMatchObject({
      points: 150,
      appliedPenaltyIds: ['pen-self'],
    });

    expect(syncWalletFromView(view)).toBe(0);
    expect(useWalletStore.getState()).toMatchObject({
      points: 150,
      appliedPenaltyIds: ['pen-self'],
    });
  });

  it('sums multiple self penalties and floors the balance at zero', () => {
    useWalletStore.getState().creditRound('K7M2QX:1', 30);
    const view = makeView({
      walletPenalties: [
        { id: 'pen-1', playerId: 'p1', points: -100 },
        { id: 'pen-2', playerId: 'p1', points: -50 },
      ],
    });

    expect(syncWalletFromView(view)).toBe(150);
    expect(useWalletStore.getState()).toMatchObject({
      points: 0,
      appliedPenaltyIds: ['pen-1', 'pen-2'],
    });
  });

  it('applies round credit before self penalties in the same view', () => {
    const view = makeRoundOverView(40);
    const viewWithPenalty: RoomView = {
      ...view,
      walletPenalties: [{ id: 'pen-1', playerId: 'p1', points: -100 }],
    };

    expect(syncWalletFromView(viewWithPenalty)).toBe(100);
    expect(useWalletStore.getState()).toMatchObject({
      points: 0,
      creditedRounds: ['K7M2QX:1'],
      appliedPenaltyIds: ['pen-1'],
    });
  });

  it('credits self wallet awards once and ignores other players', () => {
    const view = makeView({
      walletAwards: [
        { id: 'award-self', playerId: 'p1', points: 150 },
        { id: 'award-other', playerId: 'p2', points: 90 },
      ],
    });

    expect(syncWalletFromView(view)).toBe(0);
    expect(useWalletStore.getState()).toMatchObject({
      points: 150,
      creditedRounds: ['award:award-self'],
    });

    expect(syncWalletFromView(view)).toBe(0);
    expect(useWalletStore.getState()).toMatchObject({
      points: 150,
      creditedRounds: ['award:award-self'],
    });

    const otherOnly = makeView({
      walletAwards: [{ id: 'award-other-2', playerId: 'p2', points: 80 }],
    });
    expect(syncWalletFromView(otherOnly)).toBe(0);
    expect(useWalletStore.getState()).toMatchObject({
      points: 150,
      creditedRounds: ['award:award-self'],
    });
  });

  it('applies round credit, then penalties, then awards in order', () => {
    useWalletStore.getState().creditRound('seed', 50);
    const view: RoomView = {
      ...makeRoundOverView(20),
      walletPenalties: [{ id: 'pen-1', playerId: 'p1', points: -100 }],
      walletAwards: [{ id: 'award-1', playerId: 'p1', points: 150 }],
    };

    expect(syncWalletFromView(view)).toBe(100);
    expect(useWalletStore.getState()).toMatchObject({
      points: 150,
      creditedRounds: ['seed', 'K7M2QX:1', 'award:award-1'],
      appliedPenaltyIds: ['pen-1'],
    });

    expect(syncWalletFromView(view)).toBe(0);
    expect(useWalletStore.getState()).toMatchObject({
      points: 150,
      creditedRounds: ['seed', 'K7M2QX:1', 'award:award-1'],
    });
  });

  it('applies round credit, penalties, and awards on a higher balance', () => {
    useWalletStore.getState().creditRound('seed', 300);
    const view: RoomView = {
      ...makeRoundOverView(20),
      walletPenalties: [{ id: 'pen-1', playerId: 'p1', points: -100 }],
      walletAwards: [{ id: 'award-1', playerId: 'p1', points: 150 }],
    };

    expect(syncWalletFromView(view)).toBe(100);
    expect(useWalletStore.getState()).toMatchObject({
      points: 370,
      creditedRounds: ['seed', 'K7M2QX:1', 'award:award-1'],
      appliedPenaltyIds: ['pen-1'],
    });
  });
});

import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  WALLET_STORAGE_KEY,
  emptyWallet,
  loadWallet,
  saveWallet,
  type WalletData,
} from '@/storage/wallet';

const EMPTY_INVENTORY = {
  truth: 0,
  dare: 0,
  seer: 0,
  shield: 0,
  boost: 0,
};

describe('storage/wallet', () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    await AsyncStorage.clear();
    jest.clearAllMocks();
  });

  it('exposes the storage key', () => {
    expect(WALLET_STORAGE_KEY).toBe('uno.wallet');
  });

  it('builds a fresh empty wallet', () => {
    const first = emptyWallet();
    expect(first).toEqual({
      points: 0,
      inventory: { ...EMPTY_INVENTORY },
      permanentSpecialBoost: false,
      creditedRounds: [],
      appliedPenaltyIds: [],
    });

    first.points = 100;
    first.inventory.truth = 2;
    first.inventory.seer = 1;
    first.permanentSpecialBoost = true;
    first.creditedRounds.push('K7M2QX:1');
    first.appliedPenaltyIds.push('pen-1');

    expect(emptyWallet()).toEqual({
      points: 0,
      inventory: { ...EMPTY_INVENTORY },
      permanentSpecialBoost: false,
      creditedRounds: [],
      appliedPenaltyIds: [],
    });
  });

  describe('loadWallet', () => {
    it('returns an empty wallet when nothing is stored', async () => {
      expect(await loadWallet()).toEqual(emptyWallet());
    });

    it('returns an empty wallet for corrupt JSON', async () => {
      await AsyncStorage.setItem(WALLET_STORAGE_KEY, '{not json');
      expect(await loadWallet()).toEqual(emptyWallet());
    });

    it.each(['null', '[]', '42', '"text"'])(
      'returns an empty wallet for non-object payload %s',
      async (raw) => {
        await AsyncStorage.setItem(WALLET_STORAGE_KEY, raw);
        expect(await loadWallet()).toEqual(emptyWallet());
      },
    );

    it('merges partial valid data with defaults', async () => {
      await AsyncStorage.setItem(
        WALLET_STORAGE_KEY,
        JSON.stringify({ points: 350 }),
      );
      expect(await loadWallet()).toEqual({
        points: 350,
        inventory: { ...EMPTY_INVENTORY },
        permanentSpecialBoost: false,
        creditedRounds: [],
        appliedPenaltyIds: [],
      });

      await AsyncStorage.setItem(
        WALLET_STORAGE_KEY,
        JSON.stringify({ inventory: { truth: 2 } }),
      );
      expect(await loadWallet()).toEqual({
        points: 0,
        inventory: { ...EMPTY_INVENTORY, truth: 2 },
        permanentSpecialBoost: false,
        creditedRounds: [],
        appliedPenaltyIds: [],
      });
    });

    it('parses a legacy wallet without the new keys safely', async () => {
      await AsyncStorage.setItem(
        WALLET_STORAGE_KEY,
        JSON.stringify({
          points: 900,
          inventory: { truth: 1, dare: 2 },
          creditedRounds: ['K7M2QX:1'],
          appliedPenaltyIds: ['pen-1'],
        }),
      );

      expect(await loadWallet()).toEqual({
        points: 900,
        inventory: { truth: 1, dare: 2, seer: 0, shield: 0, boost: 0 },
        permanentSpecialBoost: false,
        creditedRounds: ['K7M2QX:1'],
        appliedPenaltyIds: ['pen-1'],
      });
    });

    it('parses the permanent boost only when stored as a boolean true', async () => {
      await AsyncStorage.setItem(
        WALLET_STORAGE_KEY,
        JSON.stringify({
          inventory: { seer: 2, shield: 1, boost: 3 },
          permanentSpecialBoost: true,
        }),
      );
      expect(await loadWallet()).toEqual({
        points: 0,
        inventory: { truth: 0, dare: 0, seer: 2, shield: 1, boost: 3 },
        permanentSpecialBoost: true,
        creditedRounds: [],
        appliedPenaltyIds: [],
      });

      await AsyncStorage.setItem(
        WALLET_STORAGE_KEY,
        JSON.stringify({ permanentSpecialBoost: 'yes' }),
      );
      expect(await loadWallet()).toEqual(emptyWallet());
    });

    it('clamps negative, fractional and non-finite values to non-negative integers', async () => {
      await AsyncStorage.setItem(
        WALLET_STORAGE_KEY,
        JSON.stringify({
          points: -25,
          inventory: {
            truth: -3,
            dare: 2.9,
            seer: 1.9,
            shield: -2,
            boost: 3,
          },
          creditedRounds: ['a', 1, null, 'b'],
          appliedPenaltyIds: 'not-an-array',
        }),
      );
      expect(await loadWallet()).toEqual({
        points: 0,
        inventory: { truth: 0, dare: 2, seer: 1, shield: 0, boost: 3 },
        permanentSpecialBoost: false,
        creditedRounds: ['a', 'b'],
        appliedPenaltyIds: [],
      });

      await AsyncStorage.setItem(
        WALLET_STORAGE_KEY,
        JSON.stringify({
          points: 12.9,
          inventory: {
            truth: 'many',
            dare: -1,
            seer: 'x',
            shield: 2,
            boost: -3,
          },
          creditedRounds: [],
          appliedPenaltyIds: ['p1', 2, 'p2'],
        }),
      );
      expect(await loadWallet()).toEqual({
        points: 12,
        inventory: { truth: 0, dare: 0, seer: 0, shield: 2, boost: 0 },
        permanentSpecialBoost: false,
        creditedRounds: [],
        appliedPenaltyIds: ['p1', 'p2'],
      });

      await AsyncStorage.setItem(
        WALLET_STORAGE_KEY,
        '{"points": 1e999, "inventory": {"truth": 1e999, "dare": 1}}',
      );
      expect(await loadWallet()).toEqual({
        points: 0,
        inventory: { truth: 0, dare: 1, seer: 0, shield: 0, boost: 0 },
        permanentSpecialBoost: false,
        creditedRounds: [],
        appliedPenaltyIds: [],
      });
    });

    it('swallows read failures and returns an empty wallet', async () => {
      jest
        .spyOn(AsyncStorage, 'getItem')
        .mockRejectedValueOnce(new Error('read failed'));
      await expect(loadWallet()).resolves.toEqual(emptyWallet());
    });
  });

  describe('saveWallet', () => {
    it('round-trips a wallet through storage', async () => {
      const wallet: WalletData = {
        points: 900,
        inventory: { truth: 1, dare: 2, seer: 3, shield: 4, boost: 5 },
        permanentSpecialBoost: true,
        creditedRounds: ['K7M2QX:1', 'K7M2QX:2'],
        appliedPenaltyIds: ['pen-1'],
      };

      await saveWallet(wallet);

      expect(await loadWallet()).toEqual(wallet);
      expect(await AsyncStorage.getItem(WALLET_STORAGE_KEY)).toBe(
        JSON.stringify(wallet),
      );
    });

    it('swallows write failures', async () => {
      jest
        .spyOn(AsyncStorage, 'setItem')
        .mockRejectedValueOnce(new Error('write failed'));
      await expect(saveWallet(emptyWallet())).resolves.toBeUndefined();
    });
  });
});

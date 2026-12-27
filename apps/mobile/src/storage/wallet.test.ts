import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  WALLET_STORAGE_KEY,
  emptyWallet,
  loadWallet,
  saveWallet,
  type WalletData,
} from '@/storage/wallet';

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
      inventory: { truth: 0, dare: 0 },
      creditedRounds: [],
      appliedPenaltyIds: [],
    });

    first.points = 100;
    first.inventory.truth = 2;
    first.creditedRounds.push('K7M2QX:1');
    first.appliedPenaltyIds.push('pen-1');

    expect(emptyWallet()).toEqual({
      points: 0,
      inventory: { truth: 0, dare: 0 },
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
        inventory: { truth: 0, dare: 0 },
        creditedRounds: [],
        appliedPenaltyIds: [],
      });

      await AsyncStorage.setItem(
        WALLET_STORAGE_KEY,
        JSON.stringify({ inventory: { truth: 2 } }),
      );
      expect(await loadWallet()).toEqual({
        points: 0,
        inventory: { truth: 2, dare: 0 },
        creditedRounds: [],
        appliedPenaltyIds: [],
      });
    });

    it('clamps negative, fractional and non-finite values to non-negative integers', async () => {
      await AsyncStorage.setItem(
        WALLET_STORAGE_KEY,
        JSON.stringify({
          points: -25,
          inventory: { truth: -3, dare: 2.9 },
          creditedRounds: ['a', 1, null, 'b'],
          appliedPenaltyIds: 'not-an-array',
        }),
      );
      expect(await loadWallet()).toEqual({
        points: 0,
        inventory: { truth: 0, dare: 2 },
        creditedRounds: ['a', 'b'],
        appliedPenaltyIds: [],
      });

      await AsyncStorage.setItem(
        WALLET_STORAGE_KEY,
        JSON.stringify({
          points: 12.9,
          inventory: { truth: 'many', dare: -1 },
          creditedRounds: [],
          appliedPenaltyIds: ['p1', 2, 'p2'],
        }),
      );
      expect(await loadWallet()).toEqual({
        points: 12,
        inventory: { truth: 0, dare: 0 },
        creditedRounds: [],
        appliedPenaltyIds: ['p1', 'p2'],
      });

      await AsyncStorage.setItem(
        WALLET_STORAGE_KEY,
        '{"points": 1e999, "inventory": {"truth": 1e999, "dare": 1}}',
      );
      expect(await loadWallet()).toEqual({
        points: 0,
        inventory: { truth: 0, dare: 1 },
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
        inventory: { truth: 1, dare: 2 },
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

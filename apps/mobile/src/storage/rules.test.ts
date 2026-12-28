import AsyncStorage from '@react-native-async-storage/async-storage';
import type { RulesConfig } from '@uno/protocol';

import {
  RULES_STORAGE_KEY,
  loadLastRules,
  saveLastRules,
} from '@/storage/rules';

function makeRules(overrides: Partial<RulesConfig> = {}): RulesConfig {
  return {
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
    ...overrides,
  };
}

describe('storage/rules', () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    await AsyncStorage.clear();
    jest.clearAllMocks();
  });

  it('exposes the storage key', () => {
    expect(RULES_STORAGE_KEY).toBe('uno.rules.last');
  });

  describe('loadLastRules', () => {
    it('returns null when nothing is stored', async () => {
      await expect(loadLastRules()).resolves.toBeNull();
    });

    it('returns null for corrupt JSON', async () => {
      await AsyncStorage.setItem(RULES_STORAGE_KEY, '{not json');
      await expect(loadLastRules()).resolves.toBeNull();
    });

    it.each(['null', '[]', '"rules"', '42'])(
      'returns null for non-object payload %s',
      async (raw) => {
        await AsyncStorage.setItem(RULES_STORAGE_KEY, raw);
        await expect(loadLastRules()).resolves.toBeNull();
      },
    );

    it('returns null for partial or wrongly typed payloads', async () => {
      await AsyncStorage.setItem(
        RULES_STORAGE_KEY,
        JSON.stringify({ stackDraw2: true }),
      );
      await expect(loadLastRules()).resolves.toBeNull();

      await AsyncStorage.setItem(
        RULES_STORAGE_KEY,
        JSON.stringify({ ...makeRules(), stackDraw2: 'yes' }),
      );
      await expect(loadLastRules()).resolves.toBeNull();

      await AsyncStorage.setItem(
        RULES_STORAGE_KEY,
        JSON.stringify({ ...makeRules(), jumpIn: -1 }),
      );
      await expect(loadLastRules()).resolves.toBeNull();

      await AsyncStorage.setItem(
        RULES_STORAGE_KEY,
        JSON.stringify({ ...makeRules(), matchMode: 'to1000' }),
      );
      await expect(loadLastRules()).resolves.toBeNull();
    });

    it('returns null for payloads with unknown keys', async () => {
      await AsyncStorage.setItem(
        RULES_STORAGE_KEY,
        JSON.stringify({ ...makeRules(), extra: true }),
      );
      await expect(loadLastRules()).resolves.toBeNull();
    });

    it('swallows read failures and returns null', async () => {
      jest
        .spyOn(AsyncStorage, 'getItem')
        .mockRejectedValueOnce(new Error('read failed'));
      await expect(loadLastRules()).resolves.toBeNull();
    });
  });

  describe('saveLastRules', () => {
    it('round-trips a full rules config', async () => {
      const rules = makeRules({
        stackDraw2: true,
        stackDraw4: true,
        stackDraw4OnDraw2: true,
        stackDraw2OnDraw4: true,
        sevenZero: true,
        jumpIn: true,
        drawUntilPlayable: true,
        challengeWild4: false,
        callUno: false,
        matchMode: 'to500',
      });

      await saveLastRules(rules);

      expect(
        JSON.parse((await AsyncStorage.getItem(RULES_STORAGE_KEY)) ?? ''),
      ).toEqual(rules);
      expect(await loadLastRules()).toEqual(rules);
    });

    it('swallows write failures', async () => {
      jest
        .spyOn(AsyncStorage, 'setItem')
        .mockRejectedValueOnce(new Error('write failed'));

      await expect(saveLastRules(makeRules())).resolves.toBeUndefined();
      expect(await AsyncStorage.getItem(RULES_STORAGE_KEY)).toBeNull();
    });
  });
});

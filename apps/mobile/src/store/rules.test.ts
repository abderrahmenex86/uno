import AsyncStorage from '@react-native-async-storage/async-storage';
import type { RulesConfig } from '@uno/protocol';

import { RULES_STORAGE_KEY, saveLastRules } from '@/storage/rules';
import { useRulesStore } from '@/store/rules';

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

describe('useRulesStore', () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    await AsyncStorage.clear();
    jest.clearAllMocks();
    useRulesStore.setState({ lastRules: null, hydrated: false });
  });

  afterEach(() => {
    useRulesStore.setState({ lastRules: null, hydrated: false });
  });

  it('starts without last rules and not hydrated', () => {
    expect(useRulesStore.getState()).toMatchObject({
      lastRules: null,
      hydrated: false,
    });
  });

  it('hydrates the stored rules and sets hydrated', async () => {
    const rules = makeRules({ stackDraw2: true, matchMode: 'to500' });
    await saveLastRules(rules);

    await useRulesStore.getState().hydrate();

    expect(useRulesStore.getState()).toMatchObject({
      lastRules: rules,
      hydrated: true,
    });
  });

  it('hydrates null and marks hydrated when nothing is stored', async () => {
    await useRulesStore.getState().hydrate();

    expect(useRulesStore.getState()).toMatchObject({
      lastRules: null,
      hydrated: true,
    });
  });

  it('marks hydrated when the stored payload is invalid', async () => {
    await AsyncStorage.setItem(RULES_STORAGE_KEY, '{"stackDraw2":true}');

    await useRulesStore.getState().hydrate();

    expect(useRulesStore.getState()).toMatchObject({
      lastRules: null,
      hydrated: true,
    });
  });

  it('sets lastRules synchronously and persists it', async () => {
    const rules = makeRules({ jumpIn: true, callUno: false });

    const pending = useRulesStore.getState().setLastRules(rules);

    expect(useRulesStore.getState().lastRules).toEqual(rules);

    await pending;

    expect(useRulesStore.getState().lastRules).toEqual(rules);
    expect(
      JSON.parse((await AsyncStorage.getItem(RULES_STORAGE_KEY)) ?? ''),
    ).toEqual(rules);
  });

  it('still updates in-memory rules when persistence fails', async () => {
    jest
      .spyOn(AsyncStorage, 'setItem')
      .mockRejectedValueOnce(new Error('write failed'));
    const rules = makeRules({ sevenZero: true });

    await expect(
      useRulesStore.getState().setLastRules(rules),
    ).resolves.toBeUndefined();

    expect(useRulesStore.getState().lastRules).toEqual(rules);
    expect(await AsyncStorage.getItem(RULES_STORAGE_KEY)).toBeNull();
  });
});

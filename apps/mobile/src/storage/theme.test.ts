import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  THEME_PREFERENCE_KEY,
  isThemePreference,
  loadThemePreference,
  saveThemePreference,
} from '@/storage/theme';

describe('storage/theme', () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    await AsyncStorage.clear();
    jest.clearAllMocks();
  });

  it('exposes the storage key', () => {
    expect(THEME_PREFERENCE_KEY).toBe('uno.theme.preference');
  });

  describe('isThemePreference', () => {
    it('accepts only system, light, and dark', () => {
      expect(isThemePreference('system')).toBe(true);
      expect(isThemePreference('light')).toBe(true);
      expect(isThemePreference('dark')).toBe(true);
      expect(isThemePreference('DARK')).toBe(false);
      expect(isThemePreference('')).toBe(false);
      expect(isThemePreference('auto')).toBe(false);
      expect(isThemePreference(null)).toBe(false);
      expect(isThemePreference(undefined)).toBe(false);
      expect(isThemePreference(1)).toBe(false);
      expect(isThemePreference({})).toBe(false);
    });
  });

  describe('loadThemePreference', () => {
    it('defaults to system when nothing is stored', async () => {
      expect(await loadThemePreference()).toBe('system');
    });

    it('falls back to system for an invalid stored value', async () => {
      await AsyncStorage.setItem(THEME_PREFERENCE_KEY, 'neon');
      expect(await loadThemePreference()).toBe('system');
    });

    it('swallows read failures and returns system', async () => {
      jest
        .spyOn(AsyncStorage, 'getItem')
        .mockRejectedValueOnce(new Error('read failed'));
      await expect(loadThemePreference()).resolves.toBe('system');
    });
  });

  describe('saveThemePreference', () => {
    it.each(['system', 'light', 'dark'] as const)(
      'round-trips %s',
      async (preference) => {
        await saveThemePreference(preference);
        expect(await AsyncStorage.getItem(THEME_PREFERENCE_KEY)).toBe(
          preference,
        );
        expect(await loadThemePreference()).toBe(preference);
      },
    );

    it('swallows write failures', async () => {
      jest
        .spyOn(AsyncStorage, 'setItem')
        .mockRejectedValueOnce(new Error('write failed'));
      await expect(saveThemePreference('dark')).resolves.toBeUndefined();
      expect(await AsyncStorage.getItem(THEME_PREFERENCE_KEY)).toBeNull();
    });
  });
});

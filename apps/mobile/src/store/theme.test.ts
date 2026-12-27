import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  THEME_PREFERENCE_KEY,
  saveThemePreference,
} from '@/storage/theme';
import { useThemeStore } from '@/store/theme';

describe('useThemeStore', () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    await AsyncStorage.clear();
    jest.clearAllMocks();
    useThemeStore.setState({ preference: 'system', hydrated: false });
  });

  it('starts with the system preference and not hydrated', () => {
    expect(useThemeStore.getState()).toMatchObject({
      preference: 'system',
      hydrated: false,
    });
  });

  it('hydrates a stored dark preference and sets hydrated', async () => {
    await saveThemePreference('dark');
    expect(useThemeStore.getState().hydrated).toBe(false);

    await useThemeStore.getState().hydrate();

    expect(useThemeStore.getState().preference).toBe('dark');
    expect(useThemeStore.getState().hydrated).toBe(true);
  });

  it('hydrates system and marks hydrated when storage is empty', async () => {
    await useThemeStore.getState().hydrate();

    expect(useThemeStore.getState()).toMatchObject({
      preference: 'system',
      hydrated: true,
    });
  });

  it('sets the preference immediately and persists it', async () => {
    const pending = useThemeStore.getState().setPreference('light');

    expect(useThemeStore.getState().preference).toBe('light');

    await pending;

    expect(useThemeStore.getState().preference).toBe('light');
    expect(await AsyncStorage.getItem(THEME_PREFERENCE_KEY)).toBe('light');
  });

  it('still updates the in-memory preference when the write fails', async () => {
    jest
      .spyOn(AsyncStorage, 'setItem')
      .mockRejectedValueOnce(new Error('write failed'));

    await expect(
      useThemeStore.getState().setPreference('dark'),
    ).resolves.toBeUndefined();

    expect(useThemeStore.getState().preference).toBe('dark');
    expect(await AsyncStorage.getItem(THEME_PREFERENCE_KEY)).toBeNull();
  });
});

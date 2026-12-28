import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  SOUND_MUTED_STORAGE_KEY,
  loadSoundMuted,
  saveSoundMuted,
} from '@/storage/sound';

describe('storage/sound', () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    await AsyncStorage.clear();
    jest.clearAllMocks();
  });

  it('exposes the storage key', () => {
    expect(SOUND_MUTED_STORAGE_KEY).toBe('uno.sound.muted');
  });

  describe('loadSoundMuted', () => {
    it('defaults to unmuted when nothing is stored', async () => {
      expect(await loadSoundMuted()).toBe(false);
    });

    it('returns true when stored as 1', async () => {
      await AsyncStorage.setItem(SOUND_MUTED_STORAGE_KEY, '1');
      expect(await loadSoundMuted()).toBe(true);
    });

    it.each(['0', 'true', '', 'yes', ' 1 '])(
      'returns false for non-1 stored value %p',
      async (value) => {
        await AsyncStorage.setItem(SOUND_MUTED_STORAGE_KEY, value);
        expect(await loadSoundMuted()).toBe(false);
      },
    );

    it('swallows read failures and returns false', async () => {
      jest
        .spyOn(AsyncStorage, 'getItem')
        .mockRejectedValueOnce(new Error('read failed'));
      await expect(loadSoundMuted()).resolves.toBe(false);
    });
  });

  describe('saveSoundMuted', () => {
    it('stores 1 for muted and round-trips true', async () => {
      await saveSoundMuted(true);
      expect(await AsyncStorage.getItem(SOUND_MUTED_STORAGE_KEY)).toBe('1');
      expect(await loadSoundMuted()).toBe(true);
    });

    it('stores 0 for unmuted and round-trips false', async () => {
      await AsyncStorage.setItem(SOUND_MUTED_STORAGE_KEY, '1');
      await saveSoundMuted(false);
      expect(await AsyncStorage.getItem(SOUND_MUTED_STORAGE_KEY)).toBe('0');
      expect(await loadSoundMuted()).toBe(false);
    });

    it('swallows write failures', async () => {
      jest
        .spyOn(AsyncStorage, 'setItem')
        .mockRejectedValueOnce(new Error('write failed'));
      await expect(saveSoundMuted(true)).resolves.toBeUndefined();
      expect(await AsyncStorage.getItem(SOUND_MUTED_STORAGE_KEY)).toBeNull();
    });
  });
});

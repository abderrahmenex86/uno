import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  PROFILE_NAME_KEY,
  PROFILE_RECENT_KEY,
  RECENT_ROOM_TTL_MS,
  clearRecentRoom,
  isRecentRoomFresh,
  loadName,
  loadRecentRoom,
  saveName,
  saveRecentRoom,
  type SavedRoom,
} from '@/storage/profile';

const BASE_ROOM: SavedRoom = {
  code: 'K7M2QX',
  token: 'tok-123',
  name: 'Aya',
  savedAt: 1_000,
};

describe('storage/profile', () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    await AsyncStorage.clear();
    jest.clearAllMocks();
  });

  it('exposes the storage keys and TTL', () => {
    expect(RECENT_ROOM_TTL_MS).toBe(86_400_000);
    expect(PROFILE_NAME_KEY).toBe('uno.profile.name');
    expect(PROFILE_RECENT_KEY).toBe('uno.profile.recent');
  });

  describe('isRecentRoomFresh', () => {
    it('checks age, normalized code and non-empty token', () => {
      expect(
        isRecentRoomFresh(BASE_ROOM, 1_000 + RECENT_ROOM_TTL_MS - 1),
      ).toBe(true);
      expect(isRecentRoomFresh(BASE_ROOM, 1_000 + RECENT_ROOM_TTL_MS)).toBe(
        false,
      );
      expect(isRecentRoomFresh({ ...BASE_ROOM, code: 'k7m2qx' }, 1_000)).toBe(
        false,
      );
      expect(isRecentRoomFresh({ ...BASE_ROOM, code: 'BAD' }, 1_000)).toBe(
        false,
      );
      expect(isRecentRoomFresh({ ...BASE_ROOM, token: '' }, 1_000)).toBe(false);
    });
  });

  describe('name', () => {
    it('round-trips the saved name', async () => {
      expect(await loadName()).toBeNull();

      await saveName('Aya');

      expect(await loadName()).toBe('Aya');
      expect(await AsyncStorage.getItem(PROFILE_NAME_KEY)).toBe('Aya');
    });

    it('returns null for a missing or empty stored name', async () => {
      await AsyncStorage.setItem(PROFILE_NAME_KEY, '');
      expect(await loadName()).toBeNull();
    });
  });

  describe('recent room', () => {
    it('round-trips a fresh saved room and clears it', async () => {
      await saveRecentRoom(BASE_ROOM);

      expect(await loadRecentRoom(2_000)).toEqual(BASE_ROOM);

      await clearRecentRoom();

      expect(await loadRecentRoom(2_000)).toBeNull();
    });

    it('returns null when no room is stored', async () => {
      expect(await loadRecentRoom(2_000)).toBeNull();
      expect(AsyncStorage.removeItem).not.toHaveBeenCalled();
    });

    it('drops an expired entry and removes the key', async () => {
      const now = 10_000_000;
      const expired: SavedRoom = {
        ...BASE_ROOM,
        savedAt: now - RECENT_ROOM_TTL_MS,
      };
      await AsyncStorage.setItem(PROFILE_RECENT_KEY, JSON.stringify(expired));

      expect(await loadRecentRoom(now)).toBeNull();
      expect(await AsyncStorage.getItem(PROFILE_RECENT_KEY)).toBeNull();
      expect(AsyncStorage.removeItem).toHaveBeenCalledWith(PROFILE_RECENT_KEY);
    });

    it('drops malformed JSON and removes the key', async () => {
      await AsyncStorage.setItem(PROFILE_RECENT_KEY, '{not json');

      expect(await loadRecentRoom(2_000)).toBeNull();
      expect(await AsyncStorage.getItem(PROFILE_RECENT_KEY)).toBeNull();
    });

    it('drops invalid shapes and removes the key', async () => {
      const invalidPayloads = [
        'null',
        '[]',
        JSON.stringify({ ...BASE_ROOM, code: 'bad!' }),
        JSON.stringify({ ...BASE_ROOM, code: 'k7m2qx' }),
        JSON.stringify({ ...BASE_ROOM, token: '' }),
        JSON.stringify({ ...BASE_ROOM, name: 42 }),
        JSON.stringify({ ...BASE_ROOM, savedAt: '1000' }),
        JSON.stringify({ code: 'K7M2QX', token: 'tok' }),
      ];

      for (const raw of invalidPayloads) {
        await AsyncStorage.setItem(PROFILE_RECENT_KEY, raw);
        expect(await loadRecentRoom(2_000)).toBeNull();
        expect(await AsyncStorage.getItem(PROFILE_RECENT_KEY)).toBeNull();
      }
    });
  });

  describe('storage failures', () => {
    it('swallows read failures and returns null', async () => {
      const getItemSpy = jest.spyOn(AsyncStorage, 'getItem');
      getItemSpy.mockRejectedValueOnce(new Error('read failed'));
      await expect(loadName()).resolves.toBeNull();

      getItemSpy.mockRejectedValueOnce(new Error('read failed'));
      await expect(loadRecentRoom(2_000)).resolves.toBeNull();
    });

    it('swallows write and remove failures', async () => {
      const setItemSpy = jest.spyOn(AsyncStorage, 'setItem');
      setItemSpy.mockRejectedValueOnce(new Error('write failed'));
      await expect(saveName('Aya')).resolves.toBeUndefined();

      setItemSpy.mockRejectedValueOnce(new Error('write failed'));
      await expect(saveRecentRoom(BASE_ROOM)).resolves.toBeUndefined();

      const removeItemSpy = jest.spyOn(AsyncStorage, 'removeItem');
      removeItemSpy.mockRejectedValueOnce(new Error('remove failed'));
      await expect(clearRecentRoom()).resolves.toBeUndefined();
    });

    it('still returns null when cleanup removal fails', async () => {
      await AsyncStorage.setItem(PROFILE_RECENT_KEY, '{not json');
      jest
        .spyOn(AsyncStorage, 'removeItem')
        .mockRejectedValueOnce(new Error('remove failed'));

      await expect(loadRecentRoom(2_000)).resolves.toBeNull();
    });
  });
});

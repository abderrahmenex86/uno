import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  SOUND_MUTED_STORAGE_KEY,
  saveSoundMuted,
} from '@/storage/sound';
import { useSoundStore } from '@/store/sound';

describe('useSoundStore', () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    await AsyncStorage.clear();
    jest.clearAllMocks();
    useSoundStore.setState({ muted: false, hydrated: false });
  });

  it('starts unmuted and not hydrated', () => {
    expect(useSoundStore.getState()).toMatchObject({
      muted: false,
      hydrated: false,
    });
  });

  it('hydrates a persisted muted preference and sets hydrated', async () => {
    await saveSoundMuted(true);
    expect(useSoundStore.getState().hydrated).toBe(false);

    await useSoundStore.getState().hydrate();

    expect(useSoundStore.getState().muted).toBe(true);
    expect(useSoundStore.getState().hydrated).toBe(true);
  });

  it('hydrates unmuted and marks hydrated when storage is empty', async () => {
    await useSoundStore.getState().hydrate();

    expect(useSoundStore.getState()).toMatchObject({
      muted: false,
      hydrated: true,
    });
  });

  it('hydrates unmuted and marks hydrated when reading fails', async () => {
    jest
      .spyOn(AsyncStorage, 'getItem')
      .mockRejectedValueOnce(new Error('read failed'));

    await expect(useSoundStore.getState().hydrate()).resolves.toBeUndefined();

    expect(useSoundStore.getState()).toMatchObject({
      muted: false,
      hydrated: true,
    });
  });

  it('sets mute immediately and persists it', async () => {
    const pending = useSoundStore.getState().setMuted(true);

    expect(useSoundStore.getState().muted).toBe(true);

    await pending;

    expect(useSoundStore.getState().muted).toBe(true);
    expect(await AsyncStorage.getItem(SOUND_MUTED_STORAGE_KEY)).toBe('1');

    const unmutePending = useSoundStore.getState().setMuted(false);
    expect(useSoundStore.getState().muted).toBe(false);
    await unmutePending;
    expect(await AsyncStorage.getItem(SOUND_MUTED_STORAGE_KEY)).toBe('0');
  });

  it('still updates the in-memory mute state when the write fails', async () => {
    jest
      .spyOn(AsyncStorage, 'setItem')
      .mockRejectedValueOnce(new Error('write failed'));

    await expect(
      useSoundStore.getState().setMuted(true),
    ).resolves.toBeUndefined();

    expect(useSoundStore.getState().muted).toBe(true);
    expect(await AsyncStorage.getItem(SOUND_MUTED_STORAGE_KEY)).toBeNull();
  });
});

import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  PROFILE_NAME_KEY,
  PROFILE_RECENT_KEY,
  saveName,
  saveRecentRoom,
  type SavedRoom,
} from '@/storage/profile';
import { useProfile } from '@/store/profile';

function makeRoom(savedAt = Date.now()): SavedRoom {
  return {
    code: 'K7M2QX',
    token: 'tok-123',
    name: 'Aya',
    savedAt,
  };
}

describe('useProfile', () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    await AsyncStorage.clear();
    jest.clearAllMocks();
    useProfile.setState({ name: '', recent: null, hydrated: false });
  });

  it('hydrates persisted name and recent room and sets hydrated', async () => {
    const recent = makeRoom();
    await saveName('Aya');
    await saveRecentRoom(recent);
    expect(useProfile.getState().hydrated).toBe(false);

    await useProfile.getState().hydrate();

    const state = useProfile.getState();
    expect(state.name).toBe('Aya');
    expect(state.recent).toEqual(recent);
    expect(state.hydrated).toBe(true);
  });

  it('hydrates empty defaults when nothing is stored', async () => {
    await useProfile.getState().hydrate();

    expect(useProfile.getState()).toMatchObject({
      name: '',
      recent: null,
      hydrated: true,
    });
  });

  it('trims the name on setName and persists it', async () => {
    await useProfile.getState().setName(' Aya ');

    expect(useProfile.getState().name).toBe('Aya');
    expect(await AsyncStorage.getItem(PROFILE_NAME_KEY)).toBe('Aya');
  });

  it('rememberRoom updates state and persists the room', async () => {
    const room = makeRoom();

    await useProfile.getState().rememberRoom(room);

    expect(useProfile.getState().recent).toEqual(room);
    expect(await AsyncStorage.getItem(PROFILE_RECENT_KEY)).toBe(
      JSON.stringify(room),
    );
  });

  it('forgetRoom clears storage and state without touching the name', async () => {
    const room = makeRoom();
    await useProfile.getState().setName('Aya');
    await useProfile.getState().rememberRoom(room);

    await useProfile.getState().forgetRoom();

    expect(useProfile.getState().recent).toBeNull();
    expect(useProfile.getState().name).toBe('Aya');
    expect(await AsyncStorage.getItem(PROFILE_RECENT_KEY)).toBeNull();
    expect(await AsyncStorage.getItem(PROFILE_NAME_KEY)).toBe('Aya');
  });
});

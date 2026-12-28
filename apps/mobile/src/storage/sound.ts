import AsyncStorage from '@react-native-async-storage/async-storage';

export const SOUND_MUTED_STORAGE_KEY = 'uno.sound.muted';

export async function loadSoundMuted(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(SOUND_MUTED_STORAGE_KEY)) === '1';
  } catch {
    return false;
  }
}

export async function saveSoundMuted(muted: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(SOUND_MUTED_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // Best effort persistence; storage failures must not break the app.
  }
}

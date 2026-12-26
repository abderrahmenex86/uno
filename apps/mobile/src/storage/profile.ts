import AsyncStorage from '@react-native-async-storage/async-storage';
import { normalizeRoomCode } from '@uno/protocol';

export const RECENT_ROOM_TTL_MS = 86_400_000;
export const PROFILE_NAME_KEY = 'uno.profile.name';
export const PROFILE_RECENT_KEY = 'uno.profile.recent';

export interface SavedRoom {
  code: string;
  token: string;
  name: string;
  savedAt: number;
}

export function isRecentRoomFresh(room: SavedRoom, now: number): boolean {
  return (
    now - room.savedAt < RECENT_ROOM_TTL_MS &&
    normalizeRoomCode(room.code) === room.code &&
    room.token.length > 0
  );
}

function isSavedRoomShape(value: unknown): value is SavedRoom {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.code === 'string' &&
    typeof candidate.token === 'string' &&
    typeof candidate.name === 'string' &&
    typeof candidate.savedAt === 'number' &&
    Number.isFinite(candidate.savedAt)
  );
}

async function removeRecentRoomBestEffort(): Promise<void> {
  try {
    await AsyncStorage.removeItem(PROFILE_RECENT_KEY);
  } catch {
    // Best effort cleanup; storage failures must not break the app.
  }
}

export async function loadName(): Promise<string | null> {
  try {
    const value = await AsyncStorage.getItem(PROFILE_NAME_KEY);
    if (value === null || value.length === 0) {
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

export async function saveName(name: string): Promise<void> {
  try {
    await AsyncStorage.setItem(PROFILE_NAME_KEY, name);
  } catch {
    // Best effort persistence; storage failures must not break the app.
  }
}

export async function loadRecentRoom(
  now: number = Date.now(),
): Promise<SavedRoom | null> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(PROFILE_RECENT_KEY);
  } catch {
    return null;
  }
  if (raw === null) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    await removeRecentRoomBestEffort();
    return null;
  }

  if (!isSavedRoomShape(parsed) || !isRecentRoomFresh(parsed, now)) {
    await removeRecentRoomBestEffort();
    return null;
  }

  return parsed;
}

export async function saveRecentRoom(room: SavedRoom): Promise<void> {
  try {
    await AsyncStorage.setItem(PROFILE_RECENT_KEY, JSON.stringify(room));
  } catch {
    // Best effort persistence; storage failures must not break the app.
  }
}

export async function clearRecentRoom(): Promise<void> {
  await removeRecentRoomBestEffort();
}

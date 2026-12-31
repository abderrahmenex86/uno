import AsyncStorage from '@react-native-async-storage/async-storage';
import { ITEM_IDS, type ItemId } from '@uno/protocol';

export const WALLET_STORAGE_KEY = 'uno.wallet';

export interface WalletData {
  points: number;
  inventory: Record<ItemId, number>;
  permanentSpecialBoost: boolean;
  creditedRounds: string[];
  appliedPenaltyIds: string[];
}

function emptyInventory(): Record<ItemId, number> {
  const inventory = {} as Record<ItemId, number>;
  for (const id of ITEM_IDS) {
    inventory[id] = 0;
  }
  return inventory;
}

export function emptyWallet(): WalletData {
  return {
    points: 0,
    inventory: emptyInventory(),
    permanentSpecialBoost: false,
    creditedRounds: [],
    appliedPenaltyIds: [],
  };
}

function clampCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.floor(value));
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((entry): entry is string => typeof entry === 'string');
}

function parseWallet(raw: string): WalletData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return emptyWallet();
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return emptyWallet();
  }
  const candidate = parsed as Record<string, unknown>;
  const rawInventory =
    typeof candidate.inventory === 'object' &&
    candidate.inventory !== null &&
    !Array.isArray(candidate.inventory)
      ? (candidate.inventory as Record<string, unknown>)
      : {};
  const inventory = {} as Record<ItemId, number>;
  for (const id of ITEM_IDS) {
    inventory[id] = clampCount(rawInventory[id]);
  }
  return {
    points: clampCount(candidate.points),
    inventory,
    permanentSpecialBoost: candidate.permanentSpecialBoost === true,
    creditedRounds: stringArray(candidate.creditedRounds),
    appliedPenaltyIds: stringArray(candidate.appliedPenaltyIds),
  };
}

export async function loadWallet(): Promise<WalletData> {
  try {
    const raw = await AsyncStorage.getItem(WALLET_STORAGE_KEY);
    if (raw === null) {
      return emptyWallet();
    }
    return parseWallet(raw);
  } catch {
    return emptyWallet();
  }
}

export async function saveWallet(data: WalletData): Promise<void> {
  try {
    await AsyncStorage.setItem(WALLET_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Best effort persistence; storage failures must not break the app.
  }
}

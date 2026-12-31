import { OFFICIAL_RULES, type GameState, type RulesConfig } from '@uno/engine';
import type { ItemId, RoomPhase } from '@uno/protocol';
import { ROOM_TTL_MS } from './timings';

export const ROOM_KEY = 'room';

export function roomObjectName(code: string): string {
  return `room:${code}`;
}

export interface SeatState {
  id: string;
  tokenHash: string;
  name: string;
  joinedAt: number;
  activeConnId: string | null;
  online: boolean;
  offlineSince: number | null;
  lastSeenAt: number;
  nextRoundExtraCards: number;
  walletPoints: number;
  specialBoost: boolean;
  permanentSpecialBoost: boolean;
}

export interface PendingItemState {
  id: string;
  itemId: ItemId;
  buyerId: string;
  targetId: string;
  prompt: string;
}

export interface WalletPenaltyState {
  id: string;
  playerId: string;
  points: number;
}

export interface WalletAwardState {
  id: string;
  playerId: string;
  points: number;
}

export interface RoomSnapshot {
  code: string;
  createdAt: number;
  lastActivityAt: number;
  expiresAt: number;
  hostId: string;
  seq: number;
  phase: RoomPhase;
  settings: RulesConfig;
  seats: SeatState[];
  engine: GameState | null;
  matchId: string | null;
  offlineAbortAt: number | null;
  pendingItems: PendingItemState[];
  walletPenalties: WalletPenaltyState[];
  walletAwards: WalletAwardState[];
}

export interface SocketAttachment {
  playerId: string | null;
  connId: string | null;
}

export function touchRoom(room: RoomSnapshot, now: number): void {
  room.lastActivityAt = now;
  room.expiresAt = now + ROOM_TTL_MS;
}

export function normalizeRoomSnapshot(room: RoomSnapshot): RoomSnapshot {
  room.matchId ??= null;
  room.offlineAbortAt ??= null;
  room.pendingItems ??= [];
  room.walletPenalties ??= [];
  room.walletAwards ??= [];
  for (const seat of room.seats) {
    seat.nextRoundExtraCards ??= 0;
    seat.walletPoints = Number.isFinite(seat.walletPoints)
      ? Math.max(0, Math.floor(seat.walletPoints))
      : 0;
    seat.specialBoost ??= false;
    seat.permanentSpecialBoost ??= false;
  }
  return room;
}

export function createLobbyRoom(input: {
  code: string;
  name: string;
  tokenHash: string;
  now: number;
  id?: string;
}): { room: RoomSnapshot; seat: SeatState } {
  const id = input.id ?? crypto.randomUUID();
  const seat: SeatState = {
    id,
    tokenHash: input.tokenHash,
    name: input.name,
    joinedAt: input.now,
    activeConnId: null,
    online: false,
    offlineSince: null,
    lastSeenAt: input.now,
    nextRoundExtraCards: 0,
    walletPoints: 0,
    specialBoost: false,
    permanentSpecialBoost: false,
  };
  const room: RoomSnapshot = {
    code: input.code,
    createdAt: input.now,
    lastActivityAt: input.now,
    expiresAt: input.now + ROOM_TTL_MS,
    hostId: id,
    seq: 1,
    phase: 'lobby',
    settings: { ...OFFICIAL_RULES },
    seats: [seat],
    engine: null,
    matchId: null,
    offlineAbortAt: null,
    pendingItems: [],
    walletPenalties: [],
    walletAwards: [],
  };
  return { room, seat };
}

export async function hashToken(token: string): Promise<string> {
  const data = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest('SHA-256', data);
  let hex = '';
  for (const byte of new Uint8Array(digest)) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

export function generateToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

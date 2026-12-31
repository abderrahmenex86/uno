import type { Card, PlayerGameView, PublicEvent, RulesConfig } from '@uno/engine';
import type { ClosedReason, EmoteId, ErrorCode, ItemId } from './constants';

export type RoomPhase = 'lobby' | 'playing' | 'roundOver' | 'matchOver';

export interface PendingItemInfo {
  id: string;
  itemId: ItemId;
  buyerId: string;
  targetId: string;
  prompt: string;
}

export interface WalletPenaltyInfo {
  id: string;
  playerId: string;
  points: number;
}

export interface WalletAwardInfo {
  id: string;
  playerId: string;
  points: number;
}

export interface RoomPlayerInfo {
  id: string;
  name: string;
  isHost: boolean;
  online: boolean;
  cardCount: number;
  score: number;
  /** Server always sends this field; optional for backward-compatible fixtures and older snapshots. */
  nextRoundExtraCards?: number;
  walletPoints?: number;
  /** Active in-match special boost for this player's seat. */
  specialBoost?: boolean;
  /** Owned permanent 50% special-card boost for this player. */
  permanentSpecialBoost?: boolean;
}

export interface RoomView {
  code: string;
  phase: RoomPhase;
  hostId: string;
  settings: RulesConfig;
  players: RoomPlayerInfo[];
  you: { id: string; name: string; isHost: boolean };
  game: PlayerGameView | null;
  offlineWaitInMs: number | null;
  /**
   * Server sends this while a match exists; optional for backward-compatible
   * fixtures and legacy rooms/servers.
   */
  matchId?: string;
  /** Server always sends this field; optional for backward-compatible fixtures and older snapshots. */
  pendingItems?: PendingItemInfo[];
  /** Server always sends this field; optional for backward-compatible fixtures and older snapshots. */
  walletPenalties?: WalletPenaltyInfo[];
  /** Server always sends this field; optional for backward-compatible fixtures and older snapshots. */
  walletAwards?: WalletAwardInfo[];
}

export interface JoinedMessage {
  t: 'joined';
  token?: string;
  seq: number;
  view: RoomView;
}

export interface StateMessage {
  t: 'state';
  seq: number;
  view: RoomView;
  events: PublicEvent[];
}

export interface ErrorMessage {
  t: 'error';
  code: ErrorCode;
  message: string;
}

export interface ClosedMessage {
  t: 'closed';
  reason: ClosedReason;
}

export interface SeerPlayerHand {
  playerId: string;
  name: string;
  cards: Card[];
}

export interface SeerMessage {
  t: 'seer';
  players: SeerPlayerHand[];
}

export interface EmoteMessage {
  t: 'emote';
  playerId: string;
  emoteId: EmoteId;
}

export type ServerMessage =
  | JoinedMessage
  | StateMessage
  | ErrorMessage
  | ClosedMessage
  | SeerMessage
  | EmoteMessage;

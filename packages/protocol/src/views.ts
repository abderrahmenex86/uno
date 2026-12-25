import type { PlayerGameView, PublicEvent, RulesConfig } from '@uno/engine';
import type { ClosedReason, ErrorCode } from './constants';

export type RoomPhase = 'lobby' | 'playing' | 'roundOver' | 'matchOver';

export interface RoomPlayerInfo {
  id: string;
  name: string;
  isHost: boolean;
  online: boolean;
  cardCount: number;
  score: number;
}

export interface RoomView {
  code: string;
  phase: RoomPhase;
  hostId: string;
  settings: RulesConfig;
  players: RoomPlayerInfo[];
  you: { id: string; name: string; isHost: boolean };
  game: PlayerGameView | null;
  autoPlayInMs: number | null;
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

export type ServerMessage = JoinedMessage | StateMessage | ErrorMessage | ClosedMessage;

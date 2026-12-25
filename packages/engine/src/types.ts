export type Color = 'red' | 'yellow' | 'green' | 'blue';
export type CardKind = 'number' | 'skip' | 'reverse' | 'draw2' | 'wild' | 'wild4';

export interface Card {
  id: string;
  kind: CardKind;
  color: Color | null;
  value: number | null;
}

export type MatchMode = 'single' | 'to500';

export interface RulesConfig {
  stackDraw2: boolean; // +2 on +2
  stackDraw4: boolean; // +4 on +4
  stackDraw4OnDraw2: boolean; // +4 on +2
  stackDraw2OnDraw4: boolean; // +2 on +4
  sevenZero: boolean;
  jumpIn: boolean;
  drawUntilPlayable: boolean;
  challengeWild4: boolean;
  callUno: boolean;
  matchMode: MatchMode;
}

export interface Player {
  id: string;
  name: string;
  hand: Card[];
  score: number;
}

export interface TurnState {
  hasDrawn: boolean;
  drawnCardId: string | null;
}

export type Pending =
  | { kind: 'chooseColor'; playerId: string }
  | {
      kind: 'penalty';
      responderId: string;
      count: number;
      topKind: 'draw2' | 'wild4';
      challenge?: { sourceId: string; guilty: boolean };
    };

export interface RoundResult {
  round: number;
  winnerId: string;
  roundPoints: number;
  scores: Record<string, number>;
  hands: Record<string, Card[]>;
  matchWinnerId?: string;
}

export interface GameState {
  config: RulesConfig;
  players: Player[];
  phase: 'playing' | 'roundOver' | 'matchOver' | 'aborted';
  round: number;
  dealerId: string;
  currentPlayerId: string;
  direction: 1 | -1;
  drawPile: Card[];
  discardPile: Card[];
  activeColor: Color | null;
  turn: TurnState;
  pending: Pending | null;
  unoWindow: { playerId: string } | null;
  armedUno: boolean;
  jumpInOpen: boolean;
  lastActorId: string | null;
  rngState: number;
  roundResult: RoundResult | null;
}

export interface EngineEvent {
  type: 'roundStarted';
  round: number;
  dealerId: string;
}

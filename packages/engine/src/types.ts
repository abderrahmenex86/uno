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
  specialBoost?: boolean;
}

export type Action =
  | { type: 'playCard'; cardId: string; chosenColor?: Color; swapTargetId?: string }
  | { type: 'drawCard' }
  | { type: 'passTurn' }
  | { type: 'callUno' }
  | { type: 'catchUno' }
  | { type: 'acceptPenalty' }
  | { type: 'useShield' }
  | { type: 'challengeWild4' }
  | { type: 'chooseColor'; color: Color };

export type ErrorCode =
  | 'wrong_phase'
  | 'unknown_player'
  | 'not_your_turn'
  | 'illegal_action'
  | 'color_required'
  | 'swap_target_required'
  | 'invalid_swap_target'
  | 'not_pending';

export interface EngineError {
  code: ErrorCode;
  message: string;
}

export type ReduceResult =
  | { ok: true; state: GameState; events: EngineEvent[] }
  | { ok: false; error: EngineError };

export type EngineEvent =
  | { type: 'roundStarted'; round: number; dealerId: string }
  | { type: 'cardPlayed'; playerId: string; card: Card; chosenColor?: Color; jumpIn?: boolean }
  | {
      type: 'cardStacked';
      playerId: string;
      card: Card;
      count: number;
      topKind: 'draw2' | 'wild4';
      chosenColor?: Color;
    }
  | { type: 'cardsDrawn'; playerId: string; cards: Card[] }
  | { type: 'turnChanged'; currentPlayerId: string }
  | { type: 'handsSwapped'; actorId: string; targetId: string }
  | { type: 'handsRotated'; direction: 1 | -1 }
  | { type: 'colorChosen'; playerId: string; color: Color }
  | {
      type: 'penaltyCreated';
      responderId: string;
      count: number;
      topKind: 'draw2' | 'wild4';
      challengeable: boolean;
    }
  | { type: 'penaltyAccepted'; playerId: string; count: number }
  | { type: 'shieldUsed'; playerId: string; count: number; topKind: 'draw2' | 'wild4' }
  | {
      type: 'challengeResolved';
      challengerId: string;
      sourceId: string;
      guilty: boolean;
      drawn: 4 | 6;
    }
  | { type: 'unoArmed'; playerId: string }
  | { type: 'unoWindowOpened'; playerId: string }
  | { type: 'unoCalled'; playerId: string }
  | { type: 'unoCaught'; targetId: string; catcherId: string; count: 2 }
  | { type: 'playerRemoved'; playerId: string }
  | { type: 'roundAborted' }
  | { type: 'roundEnded'; result: RoundResult };

export interface PlayerGameView {
  phase: GameState['phase'];
  round: number;
  dealerId: string;
  currentPlayerId: string;
  direction: 1 | -1;
  activeColor: Color | null;
  topCard: Card | null;
  drawPileCount: number;
  discardCount: number;
  players: { id: string; name: string; cardCount: number; score: number }[];
  you: {
    id: string;
    hand: Card[];
    playableCardIds: string[];
    stackableCardIds: string[];
    canDraw: boolean;
    canPass: boolean;
    canArmUno: boolean;
    canCallUnoNow: boolean;
    canCatchUno: boolean;
    canAcceptPenalty: boolean;
    canChallenge: boolean;
    drawnCardId: string | null;
  };
  pending:
    | null
    | { kind: 'chooseColor'; playerId: string }
    | {
        kind: 'penalty';
        responderId: string;
        count: number;
        topKind: 'draw2' | 'wild4';
        challengeable: boolean;
        youAreResponder: boolean;
      };
  unoWindow: { playerId: string } | null;
  jumpInOpen: boolean;
  roundResult: RoundResult | null;
}

export type PublicEvent =
  | Exclude<EngineEvent, { type: 'cardsDrawn' } | { type: 'challengeResolved' }>
  | { type: 'cardsDrawn'; playerId: string; count: number; cards?: Card[] }
  | {
      type: 'challengeResolved';
      challengerId: string;
      sourceId: string;
      guilty: boolean;
      drawn: 4 | 6;
    };

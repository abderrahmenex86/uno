import { makeConfig } from '../src/config';
import type {
  Card,
  CardKind,
  Color,
  GameState,
  Pending,
  RulesConfig,
  TurnState,
} from '../src/types';

let nextCardNumber = 0;

export function card(color: Color | null, kind: CardKind, value?: number | null): Card {
  nextCardNumber += 1;
  return {
    id: `test:${nextCardNumber}`,
    kind,
    color,
    value: value ?? null,
  };
}

export interface TableOptions {
  hands: Record<string, Card[]>;
  top: Card;
  activeColor?: Color | null;
  discardUnder?: Card[];
  drawPile?: Card[];
  config?: Partial<RulesConfig>;
  currentPlayerId?: string;
  dealerId?: string;
  direction?: 1 | -1;
  scores?: Record<string, number>;
  round?: number;
  pending?: Pending | null;
  turn?: TurnState;
  unoWindow?: { playerId: string } | null;
  armedUno?: boolean;
  jumpInOpen?: boolean;
  lastActorId?: string | null;
  rngState?: number;
}

export function makeTable(opts: TableOptions): GameState {
  const players = Object.entries(opts.hands).map(([id, hand]) => ({
    id,
    name: id,
    hand: hand.map((c) => ({ ...c })),
    score: opts.scores?.[id] ?? 0,
  }));

  const firstPlayerId = players[0].id;
  const discardPile = [...(opts.discardUnder ?? []), opts.top].map((c) => ({ ...c }));

  return {
    config: makeConfig(opts.config),
    players,
    phase: 'playing',
    round: opts.round ?? 1,
    dealerId: opts.dealerId ?? firstPlayerId,
    currentPlayerId: opts.currentPlayerId ?? firstPlayerId,
    direction: opts.direction ?? 1,
    drawPile: (opts.drawPile ?? []).map((c) => ({ ...c })),
    discardPile,
    activeColor: opts.activeColor !== undefined ? opts.activeColor : opts.top.color,
    turn: opts.turn ?? { hasDrawn: false, drawnCardId: null },
    pending: opts.pending ?? null,
    unoWindow: opts.unoWindow ?? null,
    armedUno: opts.armedUno ?? false,
    jumpInOpen: opts.jumpInOpen ?? false,
    lastActorId: opts.lastActorId ?? null,
    rngState: opts.rngState ?? 1,
    roundResult: null,
  };
}

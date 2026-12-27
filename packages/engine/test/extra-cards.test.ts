import { describe, expect, it } from 'vitest';
import {
  createDeck,
  createMatch,
  dealRound,
  makeConfig,
  OFFICIAL_RULES,
  reduce,
  startNextRound,
} from '../src/index';
import type { Card, DealRoundInput, GameState, Player } from '../src/index';
import { card, makeTable } from './helpers';

const BASE_DECK = createDeck();

function findCard(id: string): Card {
  const card = BASE_DECK.find((c) => c.id === id);
  if (!card) throw new Error(`Unknown card: ${id}`);
  return card;
}

function pile(topFirst: Card[]): Card[] {
  return [...topFirst].reverse();
}

function playersFromIds(ids: string[]): Player[] {
  return ids.map((id) => ({ id, name: id, hand: [], score: 0 }));
}

function matchPlayers(ids: string[]): { id: string; name: string }[] {
  return ids.map((id) => ({ id, name: id }));
}

function allIds(state: GameState): string[] {
  return [
    ...state.players.flatMap((p) => p.hand.map((c) => c.id)),
    ...state.drawPile.map((c) => c.id),
    ...state.discardPile.map((c) => c.id),
  ];
}

function expectAll108(state: GameState): void {
  const ids = allIds(state);
  expect(ids).toHaveLength(108);
  expect(new Set(ids).size).toBe(108);
}

interface RiggedOptions {
  players: Player[];
  dealerId: string;
  extras?: Record<string, number>;
  initial: Card;
  after?: Card[];
}

function riggedDeck(options: RiggedOptions): Card[] {
  const { players, dealerId, extras = {}, initial, after = [] } = options;
  const used = new Set([initial, ...after].map((c) => c.id));
  const pool = BASE_DECK.filter((c) => !used.has(c.id));
  let cursor = 0;
  const take = (): Card => {
    const next = pool[cursor];
    cursor += 1;
    if (!next) throw new Error('Test deck exhausted');
    return next;
  };

  const dealerIndex = players.findIndex((p) => p.id === dealerId);
  if (dealerIndex === -1) throw new Error(`Unknown dealer: ${dealerId}`);
  const seatOrder: number[] = [];
  for (let offset = 1; offset <= players.length; offset++) {
    seatOrder.push((dealerIndex + offset) % players.length);
  }

  const popOrder: Card[] = [];
  for (let round = 0; round < 7; round++) {
    for (const playerIndex of seatOrder) {
      popOrder.push(take());
    }
  }
  for (const player of players) {
    const extra = extras[player.id] ?? 0;
    for (let index = 0; index < extra; index++) {
      popOrder.push(take());
    }
  }
  popOrder.push(initial, ...after);
  while (cursor < pool.length) {
    popOrder.push(take());
  }

  return pile(popOrder);
}

function dealRigged(options: {
  ids: string[];
  dealerId?: string;
  extras?: Record<string, number>;
  initial: Card;
  after?: Card[];
  rngState?: number;
}): { state: GameState; deck: Card[] } {
  const { ids, dealerId = ids[0], extras, initial, after = [], rngState = 0 } = options;
  const players = playersFromIds(ids);
  const deck = riggedDeck({ players, dealerId, extras, initial, after });
  const input: DealRoundInput = {
    players,
    config: makeConfig(),
    round: 1,
    dealerId,
    deck,
    rngState,
    ...(extras === undefined ? {} : { extraCardsByPlayer: extras }),
  };
  const { state } = dealRound(input);
  return { state, deck };
}

describe('createMatch extra starting cards', () => {
  it('deals extras to a 2-player match and conserves all 108 cards', () => {
    const state = createMatch({
      players: matchPlayers(['p1', 'p2']),
      config: makeConfig(),
      seed: 12345,
      extraCardsByPlayer: { p1: 7 },
    });

    expect(state.phase).toBe('playing');
    expect(state.players.map((p) => p.hand.length)).toEqual([14, 7]);
    expectAll108(state);
  });

  it('supports extras for multiple players in a 3-player match', () => {
    const state = createMatch({
      players: matchPlayers(['a', 'b', 'c']),
      config: makeConfig(),
      seed: 12345,
      extraCardsByPlayer: { a: 7, c: 3 },
    });

    expect(state.phase).toBe('playing');
    expect(state.players.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(state.players.map((p) => p.hand.length)).toEqual([14, 7, 10]);
    expectAll108(state);
  });

  it('treats omitted and zero extras as a normal seven-card deal', () => {
    const base = {
      players: matchPlayers(['p1', 'p2']),
      config: makeConfig(),
      seed: 12345,
    };
    const baseline = createMatch(base);
    const zeros = createMatch({ ...base, extraCardsByPlayer: { p1: 0, p2: 0 } });
    const empty = createMatch({ ...base, extraCardsByPlayer: {} });

    expect(baseline.players.map((p) => p.hand.length)).toEqual([7, 7]);
    expect(zeros).toEqual(baseline);
    expect(empty).toEqual(baseline);
    expectAll108(zeros);
  });

  it('is deterministic for the same seed and extras', () => {
    const input = {
      players: matchPlayers(['a', 'b', 'c']),
      config: makeConfig(),
      seed: 12345,
      extraCardsByPlayer: { a: 7, c: 3 },
    };

    const state = createMatch(input);
    expect(createMatch(input)).toEqual(state);
    expect(
      createMatch({ ...input, extraCardsByPlayer: { c: 3, a: 7 } }),
    ).toEqual(state);
  });

  it('rejects an unknown player id in extraCardsByPlayer', () => {
    const base = {
      players: matchPlayers(['p1', 'p2']),
      config: makeConfig(),
      seed: 12345,
    };

    expect(() =>
      createMatch({ ...base, extraCardsByPlayer: { ghost: 1 } }),
    ).toThrow('Unknown player in extraCardsByPlayer: ghost');
    expect(() =>
      createMatch({ ...base, extraCardsByPlayer: { ghost: 0 } }),
    ).toThrow('Unknown player in extraCardsByPlayer: ghost');
  });

  it('rejects negative and non-integer extra card counts', () => {
    const base = {
      players: matchPlayers(['p1', 'p2']),
      config: makeConfig(),
      seed: 12345,
    };

    expect(() => createMatch({ ...base, extraCardsByPlayer: { p1: -1 } })).toThrow(
      'Invalid extra card count for p1',
    );
    expect(() => createMatch({ ...base, extraCardsByPlayer: { p1: 1.5 } })).toThrow(
      'Invalid extra card count for p1',
    );
    expect(() =>
      createMatch({ ...base, extraCardsByPlayer: { p1: Number.NaN } }),
    ).toThrow('Invalid extra card count for p1');
  });
});

describe('dealRound extra cards with initial-card rules', () => {
  it('validates extraCardsByPlayer before dealing', () => {
    const players = playersFromIds(['p1', 'p2']);
    const deck = riggedDeck({
      players,
      dealerId: 'p1',
      initial: findCard('red:number:5:a'),
    });

    expect(() =>
      dealRound({
        players,
        config: OFFICIAL_RULES,
        round: 1,
        dealerId: 'p1',
        deck,
        rngState: 0,
        extraCardsByPlayer: { ghost: 1 },
      }),
    ).toThrow('Unknown player in extraCardsByPlayer: ghost');
    expect(() =>
      dealRound({
        players,
        config: OFFICIAL_RULES,
        round: 1,
        dealerId: 'p1',
        deck,
        rngState: 0,
        extraCardsByPlayer: { p1: -2 },
      }),
    ).toThrow('Invalid extra card count for p1');
  });

  it('keeps the initial number-card turn setup with extras', () => {
    const initial = findCard('red:number:5:a');
    const { state } = dealRigged({
      ids: ['p1', 'p2'],
      extras: { p1: 7 },
      initial,
    });

    expect(state.players.map((p) => p.hand.length)).toEqual([14, 7]);
    expect(state.currentPlayerId).toBe('p2');
    expect(state.activeColor).toBe('red');
    expect(state.direction).toBe(1);
    expect(state.pending).toBeNull();
    expect(state.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(state.discardPile.map((c) => c.id)).toEqual([initial.id]);
    expectAll108(state);
  });

  it('keeps the initial wild color choice with extras', () => {
    const initial = findCard('wild:1');
    const { state } = dealRigged({
      ids: ['p1', 'p2'],
      extras: { p1: 7 },
      initial,
    });

    expect(state.players.map((p) => p.hand.length)).toEqual([14, 7]);
    expect(state.activeColor).toBeNull();
    expect(state.pending).toEqual({ kind: 'chooseColor', playerId: 'p2' });
    expect(state.currentPlayerId).toBe('p2');
    expect(state.discardPile.map((c) => c.id)).toEqual([initial.id]);
    expectAll108(state);
  });

  it('keeps the initial skip turn skip with extras', () => {
    const initial = findCard('blue:skip:a');
    const { state } = dealRigged({
      ids: ['p1', 'p2'],
      extras: { p1: 7 },
      initial,
    });

    expect(state.players.map((p) => p.hand.length)).toEqual([14, 7]);
    expect(state.currentPlayerId).toBe('p1');
    expect(state.activeColor).toBe('blue');
    expect(state.pending).toBeNull();
    expectAll108(state);
  });

  it('keeps the initial reverse direction change with extras', () => {
    const initial = findCard('green:reverse:a');
    const { state } = dealRigged({
      ids: ['a', 'b', 'c'],
      dealerId: 'a',
      extras: { a: 7, c: 3 },
      initial,
    });

    expect(state.players.map((p) => p.hand.length)).toEqual([14, 7, 10]);
    expect(state.direction).toBe(-1);
    expect(state.currentPlayerId).toBe('a');
    expect(state.activeColor).toBe('green');
    expect(state.pending).toBeNull();
    expectAll108(state);
  });

  it('still applies the initial draw-two penalty on top of extras', () => {
    const initial = findCard('blue:draw2:a');
    const after = [findCard('red:number:6:a'), findCard('yellow:number:6:a')];
    const { state } = dealRigged({
      ids: ['p1', 'p2'],
      extras: { p1: 7 },
      initial,
      after,
    });

    expect(state.players.map((p) => p.hand.length)).toEqual([14, 9]);
    const p2HandIds = state.players[1].hand.map((c) => c.id);
    for (const drawn of after) {
      expect(p2HandIds).toContain(drawn.id);
    }
    expect(state.currentPlayerId).toBe('p1');
    expect(state.activeColor).toBe('blue');
    expect(state.pending).toBeNull();
    expectAll108(state);
  });

  it('reshuffles an initial wild draw four after extras are dealt', () => {
    const wild4 = findCard('wild4:1');
    const { state } = dealRigged({
      ids: ['p1', 'p2'],
      extras: { p1: 7 },
      initial: wild4,
      after: [findCard('red:number:5:a')],
      rngState: 11,
    });

    expect(state.phase).toBe('playing');
    expect(state.players[0].hand).toHaveLength(14);
    const expectedP2 = state.discardPile[0].kind === 'draw2' ? 9 : 7;
    expect(state.players[1].hand).toHaveLength(expectedP2);
    expect(state.discardPile).toHaveLength(1);
    expect(state.discardPile[0].kind).not.toBe('wild4');
    expect(state.drawPile.some((c) => c.id === wild4.id)).toBe(true);
    expect(state.rngState).not.toBe(11);
    expectAll108(state);
  });
});

describe('startNextRound after a round with extra-card rules', () => {
  it('deals the standard seven cards to each player', () => {
    const red7 = card('red', 'number', 7);
    const blue9 = card('blue', 'number', 9);
    const state = makeTable({
      hands: { p1: [red7], p2: [blue9] },
      top: card('blue', 'number', 7),
      config: { matchMode: 'to500' },
      dealerId: 'p1',
      scores: { p1: 400, p2: 300 },
    });

    const result = reduce(state, 'p1', { type: 'playCard', cardId: red7.id });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.phase).toBe('roundOver');

    const next = startNextRound(result.state, 2);
    expect(next.phase).toBe('playing');
    expect(next.round).toBe(2);
    expect(next.players.map((p) => p.hand.length)).toEqual([7, 7]);
    expectAll108(next);
  });
});

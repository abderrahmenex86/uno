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
import type { Card, Color, DealRoundInput, GameState, Pending, Player } from '../src/index';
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

  it('enforces the deck-capacity boundary across 2, 3, and 4 players', () => {
    const four = createMatch({
      players: matchPlayers(['p1', 'p2', 'p3', 'p4']),
      config: makeConfig(),
      seed: 12345,
      extraCardsByPlayer: { p1: 7, p2: 28, p4: 40 },
    });
    expect(four.phase).toBe('playing');
    expectAll108(four);

    const two = createMatch({
      players: matchPlayers(['p1', 'p2']),
      config: makeConfig(),
      seed: 12345,
      extraCardsByPlayer: { p1: 89 },
    });
    expect(two.phase).toBe('playing');
    expectAll108(two);

    const three = createMatch({
      players: matchPlayers(['a', 'b', 'c']),
      config: makeConfig(),
      seed: 12345,
      extraCardsByPlayer: { a: 40, c: 42 },
    });
    expect(three.phase).toBe('playing');
    expectAll108(three);
  });

  it('rejects extras beyond available deck capacity', () => {
    const four = {
      players: matchPlayers(['p1', 'p2', 'p3', 'p4']),
      config: makeConfig(),
      seed: 12345,
    };
    expect(() =>
      createMatch({
        ...four,
        extraCardsByPlayer: { p1: 7, p2: 28, p4: 41 },
      }),
    ).toThrow('Extra cards exceed available deck capacity');
    // 12 stacked refusals (12 × 7 = 84 extra cards) in a 4-player match.
    expect(() =>
      createMatch({ ...four, extraCardsByPlayer: { p4: 84 } }),
    ).toThrow('Extra cards exceed available deck capacity');

    const two = {
      players: matchPlayers(['p1', 'p2']),
      config: makeConfig(),
      seed: 12345,
    };
    expect(() =>
      createMatch({ ...two, extraCardsByPlayer: { p1: 90 } }),
    ).toThrow('Extra cards exceed available deck capacity');

    const three = {
      players: matchPlayers(['a', 'b', 'c']),
      config: makeConfig(),
      seed: 12345,
    };
    expect(() =>
      createMatch({ ...three, extraCardsByPlayer: { a: 40, c: 43 } }),
    ).toThrow('Extra cards exceed available deck capacity');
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

  it('deals up to the exact deck-capacity boundary and conserves all 108 cards', () => {
    const four = dealRigged({
      ids: ['p1', 'p2', 'p3', 'p4'],
      dealerId: 'p1',
      extras: { p1: 7, p2: 28, p4: 40 },
      initial: findCard('red:number:5:a'),
    }).state;
    expect(four.players.map((p) => p.hand.length)).toEqual([14, 35, 7, 47]);
    expect(four.currentPlayerId).toBe('p2');
    expect(four.activeColor).toBe('red');
    expectAll108(four);

    const two = dealRigged({
      ids: ['p1', 'p2'],
      dealerId: 'p1',
      extras: { p1: 89 },
      initial: findCard('red:number:5:a'),
    }).state;
    expect(two.players.map((p) => p.hand.length)).toEqual([96, 7]);
    expectAll108(two);

    const three = dealRigged({
      ids: ['a', 'b', 'c'],
      dealerId: 'a',
      extras: { a: 40, c: 42 },
      initial: findCard('red:number:5:a'),
    }).state;
    expect(three.players.map((p) => p.hand.length)).toEqual([47, 7, 49]);
    expectAll108(three);
  });

  it('rejects a deck with no non-wild4 initial card instead of looping', () => {
    const players = playersFromIds(['p1', 'p2']);
    const wild4Deck = Array.from({ length: 19 }, () => card(null, 'wild4'));

    expect(() =>
      dealRound({
        players,
        config: makeConfig(),
        round: 1,
        dealerId: 'p1',
        deck: wild4Deck,
        rngState: 0,
      }),
    ).toThrow('Deck has no valid initial card');
  });

  it('deals extras in player order using card identities', () => {
    const initial = findCard('red:number:5:a');
    const { state, deck } = dealRigged({
      ids: ['a', 'b', 'c'],
      dealerId: 'a',
      extras: { c: 3, a: 7 },
      initial,
    });

    const popOrder = [...deck].reverse();
    // 3 players × 7 base cards = 21; extras follow in player order:
    // a gets 7, b gets 0, c gets 3.
    expect(state.players[0].hand.slice(7).map((c) => c.id)).toEqual(
      popOrder.slice(21, 28).map((c) => c.id),
    );
    expect(state.players[1].hand).toHaveLength(7);
    expect(state.players[2].hand.slice(7).map((c) => c.id)).toEqual(
      popOrder.slice(28, 31).map((c) => c.id),
    );
    expect(state.players.map((p) => p.hand.length)).toEqual([14, 7, 10]);
    expect(state.discardPile[0].id).toBe(initial.id);
    expectAll108(state);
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
    expect(state.discardPile).toHaveLength(1);
    const initial = state.discardPile[0];
    expect(initial.kind).not.toBe('wild4');
    expect(state.drawPile.some((c) => c.id === wild4.id)).toBe(true);
    expect(state.rngState).not.toBe(11);

    const dealerId = 'p1';
    const firstPlayer = 'p2';
    let expectedP2Cards = 7;
    let expectedCurrentPlayerId = firstPlayer;
    let expectedDirection: 1 | -1 = 1;
    let expectedPending: Pending | null = null;
    let expectedActiveColor: Color | null = initial.color;
    switch (initial.kind) {
      case 'wild':
        expectedActiveColor = null;
        expectedPending = { kind: 'chooseColor', playerId: firstPlayer };
        break;
      case 'skip':
        expectedCurrentPlayerId = dealerId;
        break;
      case 'reverse':
        expectedDirection = -1;
        expectedCurrentPlayerId = dealerId;
        break;
      case 'draw2':
        expectedP2Cards = 9;
        expectedCurrentPlayerId = dealerId;
        break;
      case 'number':
        break;
      case 'wild4':
        throw new Error('wild4 must not be the initial card');
    }

    expect(state.players[1].hand).toHaveLength(expectedP2Cards);
    expect(state.currentPlayerId).toBe(expectedCurrentPlayerId);
    expect(state.direction).toBe(expectedDirection);
    expect(state.activeColor).toBe(expectedActiveColor);
    expect(state.pending).toEqual(expectedPending);
    expect(state.turn).toEqual({ hasDrawn: false, drawnCardId: null });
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

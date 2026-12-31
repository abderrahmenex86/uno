import { describe, expect, it } from 'vitest';
import {
  createDeck,
  createMatch,
  dealRound,
  makeConfig,
  OFFICIAL_RULES,
  playerAfter,
  startNextRound,
} from '../src/index';
import type { Card, DealRoundInput, GameState, Player } from '../src/index';

const BASE_DECK = createDeck();

function findCard(id: string): Card {
  const card = BASE_DECK.find((c) => c.id === id);
  if (!card) throw new Error(`Unknown card: ${id}`);
  return card;
}

function pile(topFirst: Card[]): Card[] {
  return [...topFirst].reverse();
}

function rigged(n: number, initial: Card, after: Card[] = []): Card[] {
  const specialIds = new Set([initial, ...after].map((c) => c.id));
  const rest = BASE_DECK.filter((c) => !specialIds.has(c.id));
  const dealt = rest.slice(0, n * 7);
  const remainder = rest.slice(n * 7);
  return pile([...dealt, initial, ...after, ...remainder]);
}

function players(n: number): Player[] {
  return Array.from({ length: n }, (_, index) => {
    const id = `p${index + 1}`;
    return { id, name: id, hand: [], score: 0 };
  });
}

function dealRigged(n: number, initial: Card, after: Card[] = [], rngState = 0) {
  const deck = rigged(n, initial, after);
  const result = dealRound({
    players: players(n),
    config: OFFICIAL_RULES,
    round: 1,
    dealerId: 'p1',
    deck,
    rngState,
  });
  return { ...result, deck };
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

describe('playerAfter', () => {
  const seats = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];

  it('moves clockwise and wraps', () => {
    expect(playerAfter(seats, 'a', 1)).toBe('b');
    expect(playerAfter(seats, 'd', 1)).toBe('a');
  });

  it('moves counter-clockwise and wraps', () => {
    expect(playerAfter(seats, 'a', -1)).toBe('d');
    expect(playerAfter(seats, 'b', -1, 5)).toBe('a');
    expect(playerAfter([{ id: 'a' }, { id: 'b' }, { id: 'c' }], 'b', -1, 5)).toBe('c');
  });

  it('supports multiple steps', () => {
    expect(playerAfter(seats, 'a', 1, 2)).toBe('c');
  });

  it('throws when the starting player is missing', () => {
    expect(() => playerAfter(seats, 'x', 1)).toThrow();
  });
});

describe('OFFICIAL_RULES and makeConfig', () => {
  it('defines the official defaults with all house rules off', () => {
    expect(OFFICIAL_RULES).toEqual({
      stackDraw2: false,
      stackDraw4: false,
      stackDraw4OnDraw2: false,
      stackDraw2OnDraw4: false,
      sevenZero: false,
      jumpIn: false,
      drawUntilPlayable: false,
      challengeWild4: true,
      callUno: true,
      matchMode: 'single',
    });
  });

  it('returns a fresh config with overrides applied', () => {
    const config = makeConfig({ sevenZero: true, matchMode: 'to500' });

    expect(config.sevenZero).toBe(true);
    expect(config.matchMode).toBe('to500');
    expect(config.stackDraw2).toBe(false);
    expect(OFFICIAL_RULES.sevenZero).toBe(false);
    expect(OFFICIAL_RULES.matchMode).toBe('single');
  });

  it('returns a new object equal to official rules when called with no overrides', () => {
    const config = makeConfig();
    expect(config).toEqual(OFFICIAL_RULES);
    expect(config).not.toBe(OFFICIAL_RULES);
  });
});

describe('createMatch', () => {
  for (const n of [2, 3, 4]) {
    it(`starts a playing match with ${n} players`, () => {
      const state = createMatch({
        players: players(n).map((p) => ({ id: p.id, name: p.name })),
        config: OFFICIAL_RULES,
        seed: 42,
      });

      expect(state.phase).toBe('playing');
      expect(state.round).toBe(1);
      expect(state.dealerId).toBe('p1');
      expect(state.players.map((p) => p.id)).toEqual(players(n).map((p) => p.id));
      expect(state.players.every((p) => p.score === 0)).toBe(true);
      expect(state.players.every((p) => p.hand.length >= 7)).toBe(true);
      expectAll108(state);
    });
  }

  it('is deterministic for the same seed', () => {
    const input = {
      players: players(3).map((p) => ({ id: p.id, name: p.name })),
      config: OFFICIAL_RULES,
      seed: 99,
    };

    expect(createMatch(input)).toEqual(createMatch(input));
  });

  it('differs across seeds', () => {
    const base = {
      players: players(3).map((p) => ({ id: p.id, name: p.name })),
      config: OFFICIAL_RULES,
    };
    const a = createMatch({ ...base, seed: 1 });
    const b = createMatch({ ...base, seed: 2 });

    expect(a.drawPile.map((c) => c.id)).not.toEqual(b.drawPile.map((c) => c.id));
  });

  it('throws for fewer than 2 players', () => {
    expect(() =>
      createMatch({
        players: [{ id: 'p1', name: 'p1' }],
        config: OFFICIAL_RULES,
        seed: 1,
      }),
    ).toThrow();
  });

  it('throws for more than 4 players', () => {
    expect(() =>
      createMatch({
        players: ['p1', 'p2', 'p3', 'p4', 'p5'].map((id) => ({ id, name: id })),
        config: OFFICIAL_RULES,
        seed: 1,
      }),
    ).toThrow();
  });

  it('throws for duplicate player ids', () => {
    expect(() =>
      createMatch({
        players: [
          { id: 'p1', name: 'p1' },
          { id: 'p2', name: 'p2' },
          { id: 'p2', name: 'p2b' },
        ],
        config: OFFICIAL_RULES,
        seed: 1,
      }),
    ).toThrow();
  });

  it('throws for an unknown dealer', () => {
    expect(() =>
      createMatch({
        players: [
          { id: 'p1', name: 'p1' },
          { id: 'p2', name: 'p2' },
        ],
        config: OFFICIAL_RULES,
        seed: 1,
        dealerId: 'p9',
      }),
    ).toThrow();
  });

  it('sets specialBoost and deals the boosted deck when requested', () => {
    const state = createMatch({
      players: players(2).map((p) => ({ id: p.id, name: p.name })),
      config: OFFICIAL_RULES,
      seed: 42,
      specialBoost: true,
    });

    expect(state.specialBoost).toBe(true);
    const ids = allIds(state);
    expect(ids).toHaveLength(108);
    expect(new Set(ids).size).toBe(108);
    const cards = [
      ...state.players.flatMap((p) => p.hand),
      ...state.drawPile,
      ...state.discardPile,
    ];
    expect(cards.filter((c) => c.kind === 'number')).toHaveLength(60);
    expect(cards.some((c) => c.kind === 'number' && (c.value === 8 || c.value === 9))).toBe(false);
    expect(cards.filter((c) => c.kind === 'wild')).toHaveLength(6);
    expect(cards.filter((c) => c.kind === 'wild4')).toHaveLength(6);
    expect(
      cards.filter((c) => c.kind === 'skip' || c.kind === 'reverse' || c.kind === 'draw2'),
    ).toHaveLength(36);
  });

  it('omits specialBoost and deals the standard deck by default', () => {
    const state = createMatch({
      players: players(2).map((p) => ({ id: p.id, name: p.name })),
      config: OFFICIAL_RULES,
      seed: 42,
    });

    expect(state.specialBoost).toBeUndefined();
    expect(Object.hasOwn(state, 'specialBoost')).toBe(false);
    const cards = [
      ...state.players.flatMap((p) => p.hand),
      ...state.drawPile,
      ...state.discardPile,
    ];
    expect(cards.filter((c) => c.kind === 'number')).toHaveLength(76);
  });

  describe('startNextRound with specialBoost', () => {
    it('keeps the boosted deck composition across rounds', () => {
      const first = createMatch({
        players: players(2).map((p) => ({ id: p.id, name: p.name })),
        config: OFFICIAL_RULES,
        seed: 42,
        specialBoost: true,
      });
      const ended: GameState = { ...first, phase: 'roundOver' };
      const next = startNextRound(ended, 7);

      expect(next.round).toBe(2);
      expect(next.specialBoost).toBe(true);
      const cards = [
        ...next.players.flatMap((p) => p.hand),
        ...next.drawPile,
        ...next.discardPile,
      ];
      expect(cards).toHaveLength(108);
      expect(new Set(cards.map((c) => c.id)).size).toBe(108);
      expect(cards.filter((c) => c.kind === 'number')).toHaveLength(60);
      expect(cards.filter((c) => c.kind === 'wild')).toHaveLength(6);
      expect(cards.filter((c) => c.kind === 'wild4')).toHaveLength(6);
      expect(
        cards.filter((c) => c.kind === 'skip' || c.kind === 'reverse' || c.kind === 'draw2'),
      ).toHaveLength(36);
    });

    it('stays standard for an unboosted round', () => {
      const first = createMatch({
        players: players(2).map((p) => ({ id: p.id, name: p.name })),
        config: OFFICIAL_RULES,
        seed: 42,
      });
      const ended: GameState = { ...first, phase: 'roundOver' };
      const next = startNextRound(ended, 7);

      expect(next.round).toBe(2);
      expect(next.specialBoost).toBeUndefined();
      expect(Object.hasOwn(next, 'specialBoost')).toBe(false);
      const cards = [
        ...next.players.flatMap((p) => p.hand),
        ...next.drawPile,
        ...next.discardPile,
      ];
      expect(cards).toHaveLength(108);
      expect(cards.filter((c) => c.kind === 'number')).toHaveLength(76);
    });
  });
});

describe('dealRound initial card rules', () => {
  it('starts with the first player on a number card', () => {
    const initial = findCard('red:number:5:a');
    const { state, events, deck } = dealRigged(4, initial);

    expect(state.currentPlayerId).toBe('p2');
    expect(state.activeColor).toBe('red');
    expect(state.direction).toBe(1);
    expect(state.pending).toBeNull();
    expect(state.discardPile.map((c) => c.id)).toEqual([initial.id]);
    expect(state.players.map((p) => p.hand.length)).toEqual([7, 7, 7, 7]);
    expect(state.players[1].hand[0].id).toBe(deck[deck.length - 1].id);
    expect(state.players[0].hand[0].id).toBe(deck[deck.length - 4].id);
    expect(state.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(state.unoWindow).toBeNull();
    expect(state.armedUno).toBe(false);
    expect(state.jumpInOpen).toBe(false);
    expect(state.lastActorId).toBeNull();
    expect(state.roundResult).toBeNull();
    expectAll108(state);
    expect(events).toEqual([{ type: 'roundStarted', round: 1, dealerId: 'p1' }]);
  });

  it('offers the first player a color choice on an initial wild', () => {
    const { state } = dealRigged(4, findCard('wild:1'));

    expect(state.activeColor).toBeNull();
    expect(state.pending).toEqual({ kind: 'chooseColor', playerId: 'p2' });
    expect(state.currentPlayerId).toBe('p2');
    expect(state.discardPile.map((c) => c.id)).toEqual(['wild:1']);
    expect(state.players.map((p) => p.hand.length)).toEqual([7, 7, 7, 7]);
    expectAll108(state);
  });

  it('skips the first player on an initial skip', () => {
    const four = dealRigged(4, findCard('blue:skip:a')).state;
    expect(four.currentPlayerId).toBe('p3');
    expect(four.activeColor).toBe('blue');
    expectAll108(four);

    const two = dealRigged(2, findCard('blue:skip:a')).state;
    expect(two.currentPlayerId).toBe('p1');
    expect(two.activeColor).toBe('blue');
    expectAll108(two);
  });

  it('reverses direction and starts with the dealer on an initial reverse', () => {
    const { state } = dealRigged(4, findCard('green:reverse:a'));

    expect(state.direction).toBe(-1);
    expect(state.currentPlayerId).toBe('p1');
    expect(state.activeColor).toBe('green');
    expectAll108(state);
  });

  it('makes the first player draw two and skips them on an initial draw two', () => {
    const after = [findCard('red:number:6:a'), findCard('yellow:number:6:a')];

    const four = dealRigged(4, findCard('blue:draw2:a'), after).state;
    expect(four.players[1].hand).toHaveLength(9);
    const fourHandIds = four.players[1].hand.map((c) => c.id);
    for (const card of after) {
      expect(fourHandIds).toContain(card.id);
    }
    expect(four.currentPlayerId).toBe('p3');
    expect(four.activeColor).toBe('blue');
    expectAll108(four);

    const two = dealRigged(2, findCard('blue:draw2:a'), after).state;
    expect(two.players[1].hand).toHaveLength(9);
    expect(two.currentPlayerId).toBe('p1');
    expectAll108(two);
  });

  it('returns an initial wild draw four, reshuffles, and flips again', () => {
    const { state } = dealRigged(2, findCard('wild4:1'), [findCard('red:number:5:a')], 11);

    expect(state.discardPile).toHaveLength(1);
    expect(state.discardPile[0].kind).not.toBe('wild4');
    expect(state.drawPile.some((c) => c.id === 'wild4:1')).toBe(true);
    expect(state.players.map((p) => p.hand.length)).toEqual([7, 7]);
    expect(state.rngState).not.toBe(11);
    expectAll108(state);
  });

  it('does not mutate inputs and copies players, hands, and config', () => {
    const inputPlayers = players(2);
    inputPlayers[0].score = 120;
    inputPlayers[0].hand = [{ id: 'old:1', kind: 'number', color: 'red', value: 1 }];
    const initial = findCard('red:number:5:a');
    const deck = rigged(2, initial);
    const input: DealRoundInput = {
      players: inputPlayers,
      config: OFFICIAL_RULES,
      round: 1,
      dealerId: 'p1',
      deck,
      rngState: 0,
    };
    const snapshot = structuredClone(input);

    const { state } = dealRound(input);

    expect(input).toEqual(snapshot);
    expect(state.players).not.toBe(inputPlayers);
    expect(state.players[0]).not.toBe(inputPlayers[0]);
    expect(state.players[0].hand).not.toBe(inputPlayers[0].hand);
    expect(state.config).not.toBe(OFFICIAL_RULES);
    expect(state.players[0].score).toBe(120);
    expect(state.players[1].score).toBe(0);
    expect(state.players[0].hand.map((c) => c.id)).not.toContain('old:1');
    expect(state.players[0].hand).toHaveLength(7);
    expect(state.players[1].hand).toHaveLength(7);
    expect(state.players[1].hand[0].id).toBe(deck[deck.length - 1].id);
    expectAll108(state);
  });
});

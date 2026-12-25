import { describe, expect, it } from 'vitest';
import {
  autoPlayActions,
  createDeck,
  createMatch,
  makeConfig,
  reduce,
  startNextRound,
  toPlayerView,
} from '../src/index';
import type { Action, GameState, RulesConfig } from '../src/index';
import { card, makeTable } from './helpers';

const CONFIGS: { name: string; overrides: Partial<RulesConfig> }[] = [
  { name: 'official', overrides: {} },
  {
    name: 'stacking',
    overrides: {
      stackDraw2: true,
      stackDraw4: true,
      stackDraw4OnDraw2: true,
      stackDraw2OnDraw4: true,
    },
  },
  {
    name: 'all house rules',
    overrides: {
      stackDraw2: true,
      stackDraw4: true,
      stackDraw4OnDraw2: true,
      stackDraw2OnDraw4: true,
      sevenZero: true,
      jumpIn: true,
      drawUntilPlayable: true,
    },
  },
  {
    name: 'no challenge/uno',
    overrides: {
      challengeWild4: false,
      callUno: false,
    },
  },
  {
    name: 'to500 house',
    overrides: {
      matchMode: 'to500',
      stackDraw2: true,
      stackDraw4OnDraw2: true,
      sevenZero: true,
      jumpIn: true,
      drawUntilPlayable: true,
    },
  },
];

const DECK_IDS = createDeck()
  .map((c) => c.id)
  .sort();

const MAX_STEPS = 40_000;
const LEAK_CHECK_INTERVAL = 25;

function assertCardConservation(state: GameState): void {
  const cards = [
    ...state.players.flatMap((player) => player.hand),
    ...state.drawPile,
    ...state.discardPile,
  ];
  expect(cards).toHaveLength(108);
  const ids = cards.map((c) => c.id).sort();
  expect(new Set(ids).size).toBe(108);
  expect(ids).toEqual(DECK_IDS);
}

function assertInvariants(state: GameState): void {
  assertCardConservation(state);

  const playerIds = new Set(state.players.map((player) => player.id));
  expect(state.players.length).toBeGreaterThanOrEqual(2);
  expect(playerIds.size).toBe(state.players.length);

  if (state.phase === 'playing') {
    expect(state.discardPile.length).toBeGreaterThan(0);
    expect(playerIds.has(state.currentPlayerId)).toBe(true);
    if (state.unoWindow !== null) {
      expect(playerIds.has(state.unoWindow.playerId)).toBe(true);
    }
    if (state.pending === null) {
      expect(state.activeColor).not.toBeNull();
    } else if (state.pending.kind === 'chooseColor') {
      expect(playerIds.has(state.pending.playerId)).toBe(true);
      expect(state.activeColor).toBeNull();
    } else {
      expect(playerIds.has(state.pending.responderId)).toBe(true);
      if (state.pending.challenge !== undefined) {
        expect(playerIds.has(state.pending.challenge.sourceId)).toBe(true);
      }
      expect(state.pending.count).toBeGreaterThan(0);
      expect(state.activeColor).not.toBeNull();
    }
  }

  if (state.phase === 'roundOver') {
    expect(state.roundResult).not.toBeNull();
    expect(state.roundResult?.matchWinnerId).toBeUndefined();
  }

  if (state.phase === 'matchOver') {
    expect(state.roundResult).not.toBeNull();
    expect(state.roundResult?.matchWinnerId).toBeDefined();
  }
}

function assertNoHiddenLeak(state: GameState): void {
  if (state.phase !== 'playing') {
    return;
  }

  const leaks: string[] = [];
  for (const viewer of state.players) {
    const serialized = JSON.stringify(toPlayerView(state, viewer.id));
    const hiddenIds = [
      ...state.drawPile.map((c) => c.id),
      ...state.players
        .filter((other) => other.id !== viewer.id)
        .flatMap((other) => other.hand.map((c) => c.id)),
    ];
    for (const id of hiddenIds) {
      if (serialized.includes(id)) {
        leaks.push(`${viewer.id} sees hidden card ${id}`);
      }
    }
    for (const ownCard of viewer.hand) {
      if (!serialized.includes(ownCard.id)) {
        leaks.push(`${viewer.id} cannot see own card ${ownCard.id}`);
      }
    }
  }
  expect(leaks).toEqual([]);
}

function simulate(
  seed: number,
  overrides: Partial<RulesConfig>,
  playerCount: number,
): GameState {
  const players = Array.from({ length: playerCount }, (_, index) => ({
    id: `p${index + 1}`,
    name: `Player ${index + 1}`,
  }));

  let state = createMatch({
    players,
    config: makeConfig(overrides),
    seed,
  });
  let roundSeed = seed;
  let steps = 0;

  for (;;) {
    assertInvariants(state);
    if (steps % LEAK_CHECK_INTERVAL === 0) {
      assertNoHiddenLeak(state);
    }

    if (state.phase === 'matchOver') {
      break;
    }
    if (state.phase === 'aborted') {
      throw new Error(`Match aborted at step ${steps}`);
    }
    expect(steps).toBeLessThan(MAX_STEPS);

    if (state.phase === 'roundOver') {
      state = startNextRound(state, roundSeed);
      roundSeed += 1;
    } else {
      const actorId = state.currentPlayerId;
      const actions = autoPlayActions(state);
      expect(actions.length).toBeGreaterThan(0);
      for (const action of actions) {
        const result = reduce(state, actorId, action);
        expect(result.ok).toBe(true);
        if (!result.ok) {
          throw new Error(
            `Action ${action.type} by ${actorId} failed: ${result.error.code} ${result.error.message}`,
          );
        }
        state = result.state;
      }
    }
    steps += 1;
  }

  expect(state.phase).toBe('matchOver');
  const result = state.roundResult;
  expect(result).not.toBeNull();
  if (result === null) {
    throw new Error('Missing round result at match end');
  }
  expect(result.matchWinnerId).toBeDefined();
  const winner = state.players.find((player) => player.id === result.matchWinnerId);
  expect(winner).toBeDefined();
  if (state.config.matchMode === 'to500') {
    expect(winner?.score).toBeGreaterThanOrEqual(500);
  }
  return state;
}

describe('seeded full-match simulation', () => {
  for (const config of CONFIGS) {
    for (const playerCount of [2, 3, 4]) {
      for (const seed of [1, 2, 3]) {
        it(`${config.name}, ${playerCount} players, seed ${seed}`, () => {
          simulate(seed, config.overrides, playerCount);
        });
      }
    }
  }

  it('is deterministic for the same seed, config, and player count', () => {
    const overrides: Partial<RulesConfig> = {
      stackDraw2: true,
      jumpIn: true,
      sevenZero: true,
    };
    const first = simulate(11, overrides, 3);
    const second = simulate(11, overrides, 3);
    expect(first).toEqual(second);
    expect(first.phase).toBe('matchOver');
  });
});

describe('replay safety', () => {
  it('rejects replaying the same playCard after a successful red 7 play', () => {
    const red7 = card('red', 'number', 7);
    const green2 = card('green', 'number', 2);
    const state = makeTable({
      hands: {
        p1: [red7, green2],
        p2: [card('yellow', 'number', 1)],
      },
      top: card('red', 'number', 5),
    });
    const action: Action = { type: 'playCard', cardId: red7.id };

    const first = reduce(state, 'p1', action);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const snapshot = structuredClone(first.state);

    const second = reduce(first.state, 'p1', action);
    expect(second.ok).toBe(false);
    if (second.ok) return;
    expect(second.error.code).toBe('illegal_action');
    expect(first.state).toEqual(snapshot);
  });

  it('rejects repeated catchUno after an unarmed play to one card in a 3-player game', () => {
    const red7 = card('red', 'number', 7);
    const blue9 = card('blue', 'number', 9);
    const state = makeTable({
      hands: {
        p1: [red7, blue9],
        p2: [card('yellow', 'number', 1)],
        p3: [card('green', 'number', 2)],
      },
      top: card('red', 'number', 5),
      drawPile: [card('yellow', 'number', 7), card('green', 'number', 9)],
    });

    const play = reduce(state, 'p1', { type: 'playCard', cardId: red7.id });
    expect(play.ok).toBe(true);
    if (!play.ok) return;
    expect(play.state.unoWindow).toEqual({ playerId: 'p1' });

    const firstCatch = reduce(play.state, 'p2', { type: 'catchUno' });
    expect(firstCatch.ok).toBe(true);
    if (!firstCatch.ok) return;
    expect(firstCatch.state.unoWindow).toBeNull();
    const snapshot = structuredClone(firstCatch.state);

    const secondCatch = reduce(firstCatch.state, 'p2', { type: 'catchUno' });
    expect(secondCatch.ok).toBe(false);
    if (secondCatch.ok) return;
    expect(secondCatch.error.code).toBe('illegal_action');

    const thirdCatch = reduce(firstCatch.state, 'p3', { type: 'catchUno' });
    expect(thirdCatch.ok).toBe(false);
    if (thirdCatch.ok) return;
    expect(thirdCatch.error.code).toBe('illegal_action');

    expect(firstCatch.state).toEqual(snapshot);
  });

  it('rejects replayed drawCard and unknown actors without side effects', () => {
    const redSkip = card('red', 'skip');
    const blue9 = card('blue', 'number', 9);
    const yellow7 = card('yellow', 'number', 7);
    const state = makeTable({
      hands: {
        p1: [redSkip, blue9],
        p2: [card('green', 'number', 3)],
      },
      top: card('blue', 'number', 7),
      drawPile: [yellow7],
    });

    const firstDraw = reduce(state, 'p1', { type: 'drawCard' });
    expect(firstDraw.ok).toBe(true);
    if (!firstDraw.ok) return;
    expect(firstDraw.state.turn).toEqual({ hasDrawn: true, drawnCardId: yellow7.id });
    expect(firstDraw.state.currentPlayerId).toBe('p1');
    const snapshot = structuredClone(firstDraw.state);

    const replay = reduce(firstDraw.state, 'p1', { type: 'drawCard' });
    expect(replay.ok).toBe(false);
    if (replay.ok) return;
    expect(replay.error.code).toBe('illegal_action');
    expect(firstDraw.state).toEqual(snapshot);

    const ghostActions: Action[] = [
      { type: 'drawCard' },
      { type: 'callUno' },
      { type: 'catchUno' },
    ];
    for (const action of ghostActions) {
      const result = reduce(firstDraw.state, 'ghost', action);
      expect(result).toEqual({
        ok: false,
        error: { code: 'unknown_player', message: expect.any(String) },
      });
      expect(firstDraw.state).toEqual(snapshot);
    }
  });
});

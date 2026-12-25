import { describe, expect, it } from 'vitest';
import {
  autoPlayActions,
  createDeck,
  createMatch,
  makeConfig,
  nextRandom,
  playableCardIds,
  reduce,
  removePlayer,
  stackableCardIds,
  startNextRound,
  toPlayerView,
} from '../src/index';
import type { Action, Card, Color, GameState, RulesConfig } from '../src/index';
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
  if (state.players.length > 0) {
    expect(playerIds.has(state.dealerId)).toBe(true);
  }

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

const MIXED_COLORS: readonly Color[] = ['red', 'yellow', 'green', 'blue'];
const MIXED_REMOVE_PROBABILITY = 0.04;
const MAX_MIXED_STEPS = 40_000;

interface MixedCoverage {
  jumpInCardPlays: number;
  cardStacked: number;
  challengeResolved: number;
  unoCaught: number;
  playerRemoved: number;
}

interface MixedCandidate {
  actorId: string;
  action: Action;
  weight: number;
}

interface MixedRandom {
  next(): number;
  pick<T>(items: readonly T[]): T;
}

function createMixedRandom(seed: number): MixedRandom {
  let rngState = (Math.imul(seed, 0x9e3779b1) + 0x85ebca6b) >>> 0;
  const next = (): number => {
    const step = nextRandom(rngState);
    rngState = step.rngState;
    return step.value;
  };
  return {
    next,
    pick<T>(items: readonly T[]): T {
      if (items.length === 0) {
        throw new Error('Cannot pick from an empty list');
      }
      const index = Math.floor(next() * items.length);
      return items[Math.min(index, items.length - 1)];
    },
  };
}

function findMixedCard(state: GameState, playerId: string, cardId: string): Card {
  const player = state.players.find((candidate) => candidate.id === playerId);
  const found = player?.hand.find((candidate) => candidate.id === cardId);
  if (found === undefined) {
    throw new Error(`Card ${cardId} not in ${playerId}'s hand`);
  }
  return found;
}

function buildMixedPlay(
  state: GameState,
  actorId: string,
  card: Card,
  random: MixedRandom,
): Extract<Action, { type: 'playCard' }> {
  const action: Extract<Action, { type: 'playCard' }> = {
    type: 'playCard',
    cardId: card.id,
  };
  if (card.kind === 'wild' || card.kind === 'wild4') {
    action.chosenColor = random.pick(MIXED_COLORS);
  }
  if (
    state.config.sevenZero &&
    card.kind === 'number' &&
    card.value === 7 &&
    state.players.length > 2
  ) {
    const targets = state.players
      .filter((player) => player.id !== actorId)
      .map((player) => player.id);
    action.swapTargetId = random.pick(targets);
  }
  return action;
}

function pickMixedCandidate(
  candidates: readonly MixedCandidate[],
  random: MixedRandom,
): MixedCandidate {
  let total = 0;
  for (const candidate of candidates) {
    total += candidate.weight;
  }
  let roll = random.next() * total;
  for (const candidate of candidates) {
    roll -= candidate.weight;
    if (roll < 0) {
      return candidate;
    }
  }
  return candidates[candidates.length - 1];
}

function buildMixedCandidates(state: GameState, random: MixedRandom): MixedCandidate[] {
  const candidates: MixedCandidate[] = [];
  const add = (actorId: string, action: Action, weight = 1): void => {
    candidates.push({ actorId, action, weight });
  };
  const addPlayableCards = (actorId: string): void => {
    for (const cardId of playableCardIds(state, actorId)) {
      const card = findMixedCard(state, actorId, cardId);
      add(actorId, buildMixedPlay(state, actorId, card, random));
    }
  };

  if (state.pending !== null) {
    if (state.pending.kind === 'chooseColor') {
      add(state.pending.playerId, {
        type: 'chooseColor',
        color: random.pick(MIXED_COLORS),
      });
    } else {
      const responderId = state.pending.responderId;
      add(responderId, { type: 'acceptPenalty' });
      if (state.pending.challenge !== undefined) {
        add(responderId, { type: 'challengeWild4' });
      }
      for (const cardId of stackableCardIds(state, responderId)) {
        const card = findMixedCard(state, responderId, cardId);
        add(responderId, buildMixedPlay(state, responderId, card, random));
      }
    }
  } else {
    const currentPlayerId = state.currentPlayerId;
    if (state.turn.hasDrawn) {
      if (playableCardIds(state, currentPlayerId).length > 0) {
        addPlayableCards(currentPlayerId);
      } else {
        add(currentPlayerId, { type: 'passTurn' });
      }
    } else {
      addPlayableCards(currentPlayerId);
      add(currentPlayerId, { type: 'drawCard' }, 0.25);
      const current = state.players.find((player) => player.id === currentPlayerId);
      if (
        state.config.callUno &&
        current !== undefined &&
        current.hand.length === 2 &&
        !state.armedUno
      ) {
        add(currentPlayerId, { type: 'callUno' }, 0.5);
      }
    }
    for (const player of state.players) {
      if (player.id === currentPlayerId) {
        continue;
      }
      addPlayableCards(player.id);
    }
  }

  if (state.config.callUno && state.unoWindow !== null) {
    const targetId = state.unoWindow.playerId;
    add(targetId, { type: 'callUno' }, 0.5);
    for (const player of state.players) {
      if (player.id !== targetId) {
        add(player.id, { type: 'catchUno' });
      }
    }
  }

  return candidates;
}

function simulateMixed(seed: number): { state: GameState; coverage: MixedCoverage } {
  const players = Array.from({ length: 4 }, (_, index) => ({
    id: `p${index + 1}`,
    name: `Player ${index + 1}`,
  }));
  const config = makeConfig({
    stackDraw2: true,
    stackDraw4: true,
    stackDraw4OnDraw2: true,
    stackDraw2OnDraw4: true,
    sevenZero: true,
    jumpIn: true,
    drawUntilPlayable: true,
    matchMode: 'to500',
  });

  let state = createMatch({ players, config, seed });
  const random = createMixedRandom(seed);
  const coverage: MixedCoverage = {
    jumpInCardPlays: 0,
    cardStacked: 0,
    challengeResolved: 0,
    unoCaught: 0,
    playerRemoved: 0,
  };
  let roundSeed = seed * 1000 + 17;
  let steps = 0;

  for (;;) {
    if (steps % 5 === 0) {
      assertInvariants(state);
    }
    if (steps % 100 === 0) {
      assertNoHiddenLeak(state);
    }
    if (state.phase === 'matchOver') {
      break;
    }
    if (state.phase === 'aborted') {
      throw new Error(`Mixed match aborted at step ${steps}`);
    }
    expect(steps).toBeLessThan(MAX_MIXED_STEPS);

    if (state.phase === 'roundOver') {
      state = startNextRound(state, roundSeed);
      roundSeed += 1;
      steps += 1;
      continue;
    }

    if (state.players.length > 2 && random.next() < MIXED_REMOVE_PROBABILITY) {
      const target = random.pick(state.players);
      const removed = removePlayer(state, target.id);
      if (removed.events.some((event) => event.type === 'playerRemoved')) {
        coverage.playerRemoved += 1;
      }
      state = removed.state;
      steps += 1;
      continue;
    }

    const candidates = buildMixedCandidates(state, random);
    expect(candidates.length).toBeGreaterThan(0);
    const chosen = pickMixedCandidate(candidates, random);
    const result = reduce(state, chosen.actorId, chosen.action);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error(
        `Action ${chosen.action.type} by ${chosen.actorId} failed: ${result.error.code} ${result.error.message}`,
      );
    }
    for (const event of result.events) {
      if (event.type === 'cardPlayed' && event.jumpIn === true) {
        coverage.jumpInCardPlays += 1;
      } else if (event.type === 'cardStacked') {
        coverage.cardStacked += 1;
      } else if (event.type === 'challengeResolved') {
        coverage.challengeResolved += 1;
      } else if (event.type === 'unoCaught') {
        coverage.unoCaught += 1;
      }
    }
    state = result.state;
    steps += 1;
  }

  expect(state.phase).toBe('matchOver');
  assertInvariants(state);
  return { state, coverage };
}

describe('seeded mixed-action simulation', () => {
  it('exercises jump-ins, stacks, challenges, UNO catches, and removals', () => {
    const total: MixedCoverage = {
      jumpInCardPlays: 0,
      cardStacked: 0,
      challengeResolved: 0,
      unoCaught: 0,
      playerRemoved: 0,
    };

    for (const seed of [1, 2, 3]) {
      const { state, coverage } = simulateMixed(seed);
      expect(state.phase).toBe('matchOver');
      total.jumpInCardPlays += coverage.jumpInCardPlays;
      total.cardStacked += coverage.cardStacked;
      total.challengeResolved += coverage.challengeResolved;
      total.unoCaught += coverage.unoCaught;
      total.playerRemoved += coverage.playerRemoved;
    }

    expect(total.jumpInCardPlays).toBeGreaterThan(0);
    expect(total.cardStacked).toBeGreaterThan(0);
    expect(total.challengeResolved).toBeGreaterThan(0);
    expect(total.unoCaught).toBeGreaterThan(0);
    expect(total.playerRemoved).toBeGreaterThan(0);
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

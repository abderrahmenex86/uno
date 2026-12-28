import { describe, expect, it } from 'vitest';
import {
  cardPoints,
  createMatch,
  FORFEIT_BONUS_POINTS,
  forfeitPlayer,
  makeConfig,
  removePlayer,
  type GameState,
} from '../src/index';
import { card, makeTable } from './helpers';

function allCards(state: GameState) {
  return [
    ...state.players.flatMap((player) => player.hand),
    ...state.drawPile,
    ...state.discardPile,
  ];
}

function sortedCardIds(state: GameState): string[] {
  return allCards(state)
    .map((c) => c.id)
    .sort();
}

describe('forfeitPlayer', () => {
  it('pins FORFEIT_BONUS_POINTS to 100', () => {
    expect(FORFEIT_BONUS_POINTS).toBe(100);
  });

  it('ends a two-player match with the other player as winner and awards hand points plus bonus', () => {
    const p1Hand = [card('red', 'number', 5), card(null, 'wild')];
    const p2Hand = [card('blue', 'skip')];
    const drawPile = [card('yellow', 'number', 1), card('yellow', 'number', 2)];
    const state = makeTable({
      hands: { p1: p1Hand, p2: p2Hand },
      top: card('green', 'number', 3),
      drawPile,
      scores: { p1: 10, p2: 20 },
      round: 2,
      currentPlayerId: 'p1',
      direction: 1,
      pending: { kind: 'penalty', responderId: 'p1', count: 2, topKind: 'draw2' },
      turn: { hasDrawn: true, drawnCardId: p1Hand[0].id },
      unoWindow: { playerId: 'p1' },
      armedUno: true,
      jumpInOpen: true,
      lastActorId: 'p1',
    });
    const snapshot = structuredClone(state);
    const beforeIds = sortedCardIds(state);

    const result = forfeitPlayer(state, 'p1');

    expect(state).toEqual(snapshot);
    expect(result.handPoints).toBe(55);
    expect(result.remainingPlayerIds).toEqual(['p2']);

    const next = result.state;
    expect(next.phase).toBe('matchOver');
    expect(next.currentPlayerId).toBe('p2');
    expect(next.players.find((player) => player.id === 'p2')?.score).toBe(175);
    expect(next.players.find((player) => player.id === 'p1')?.score).toBe(10);
    expect(next.roundResult).toEqual({
      round: 2,
      winnerId: 'p2',
      roundPoints: 155,
      scores: { p1: 10, p2: 175 },
      hands: { p2: [], p1: p1Hand.map((c) => ({ ...c })) },
      matchWinnerId: 'p2',
    });

    const revealed = next.roundResult?.hands.p1 ?? [];
    expect(revealed.map((c) => c.id)).toEqual(p1Hand.map((c) => c.id));
    expect(next.roundResult?.hands.p2).toEqual([]);
    const p1StateCard = next.players.find((player) => player.id === 'p1')?.hand[0];
    expect(revealed[0]).not.toBe(p1StateCard);

    expect(next.pending).toBeNull();
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(next.unoWindow).toBeNull();
    expect(next.armedUno).toBe(false);
    expect(next.jumpInOpen).toBe(false);

    expect(result.events).toHaveLength(1);
    const event = result.events[0];
    expect(event).toEqual({ type: 'roundEnded', result: next.roundResult });
    if (event?.type === 'roundEnded') {
      expect(event.result).not.toBe(next.roundResult);
      expect(event.result).toEqual(next.roundResult);
    }

    expect(sortedCardIds(next)).toEqual(beforeIds);
  });

  it('ends a to500 match immediately when the second seat forfeits', () => {
    const p1Hand = [card('red', 'number', 7)];
    const p2Hand = [card('yellow', 'number', 9), card('green', 'draw2')];
    const state = makeTable({
      hands: { p1: p1Hand, p2: p2Hand },
      top: card('blue', 'number', 1),
      config: { matchMode: 'to500' },
      scores: { p1: 0, p2: 0 },
      currentPlayerId: 'p2',
    });

    const result = forfeitPlayer(state, 'p2');

    expect(result.handPoints).toBe(29);
    expect(result.remainingPlayerIds).toEqual(['p1']);
    expect(result.state.phase).toBe('matchOver');
    expect(result.state.currentPlayerId).toBe('p1');
    expect(result.state.roundResult).toEqual({
      round: 1,
      winnerId: 'p1',
      roundPoints: 129,
      scores: { p1: 129, p2: 0 },
      hands: { p1: [], p2: p2Hand.map((c) => ({ ...c })) },
      matchWinnerId: 'p1',
    });
  });

  it('awards an empty hand plus bonus when the forfeiter holds no cards', () => {
    const state = makeTable({
      hands: { p1: [], p2: [card('red', 'number', 2)] },
      top: card('blue', 'number', 3),
      scores: { p1: 5, p2: 0 },
    });

    const result = forfeitPlayer(state, 'p1');

    expect(result.handPoints).toBe(0);
    expect(result.state.roundResult).toEqual({
      round: 1,
      winnerId: 'p2',
      roundPoints: 100,
      scores: { p1: 5, p2: 100 },
      hands: { p2: [], p1: [] },
      matchWinnerId: 'p2',
    });
  });

  it('honors a custom bonus override in a two-player forfeit', () => {
    const state = makeTable({
      hands: {
        p1: [card('red', 'number', 5), card(null, 'wild')],
        p2: [card('blue', 'skip')],
      },
      top: card('green', 'number', 3),
      scores: { p1: 10, p2: 20 },
    });

    const result = forfeitPlayer(state, 'p1', 50);

    expect(result.handPoints).toBe(55);
    expect(result.state.phase).toBe('matchOver');
    expect(result.state.players.find((player) => player.id === 'p2')?.score).toBe(125);
    expect(result.state.players.find((player) => player.id === 'p1')?.score).toBe(10);
    expect(result.state.roundResult).toMatchObject({
      roundPoints: 105,
      winnerId: 'p2',
      matchWinnerId: 'p2',
      scores: { p1: 10, p2: 125 },
    });
  });

  it('delegates three-player forfeits to removePlayer and reports hand points and remaining ids', () => {
    const p1Hand = [card('red', 'number', 1)];
    const p2Hand = [card('red', 'number', 5), card(null, 'wild')];
    const p3Hand = [card('green', 'number', 3)];
    const drawPile = [card('yellow', 'number', 4)];
    const state = makeTable({
      hands: { p1: p1Hand, p2: p2Hand, p3: p3Hand },
      top: card('blue', 'number', 7),
      drawPile,
      currentPlayerId: 'p2',
    });
    const snapshot = structuredClone(state);
    const beforeIds = sortedCardIds(state);
    const expectedRemoval = removePlayer(state, 'p2');

    const result = forfeitPlayer(state, 'p2');

    expect(state).toEqual(snapshot);
    expect(result.handPoints).toBe(55);
    expect(result.remainingPlayerIds).toEqual(['p1', 'p3']);
    expect(result.events).toEqual(expectedRemoval.events);
    expect(result.state).toEqual(expectedRemoval.state);
    expect(result.state.phase).toBe('playing');
    expect(result.state.players.map((player) => player.id)).toEqual(['p1', 'p3']);
    expect(result.state.currentPlayerId).toBe('p3');
    expect(result.state.drawPile.map((c) => c.id).sort()).toEqual(
      [...drawPile, ...p2Hand].map((c) => c.id).sort(),
    );
    expect(sortedCardIds(result.state)).toEqual(beforeIds);

    const withBonus = forfeitPlayer(state, 'p2', 50);
    expect(withBonus.handPoints).toBe(55);
    expect(withBonus.events).toEqual(result.events);
    expect(withBonus.state).toEqual(result.state);
  });

  it('matches removePlayer pending resolution when a three-player forfeiter holds a pending penalty', () => {
    const p1Hand = [card('red', 'number', 1)];
    const p2Hand = [card('yellow', 'number', 2), card('green', 'skip')];
    const p3Hand = [card('blue', 'number', 4)];
    const state = makeTable({
      hands: { p1: p1Hand, p2: p2Hand, p3: p3Hand },
      top: card('blue', 'number', 7),
      currentPlayerId: 'p2',
      pending: { kind: 'penalty', responderId: 'p2', count: 2, topKind: 'draw2' },
    });
    const expectedRemoval = removePlayer(state, 'p2');

    const result = forfeitPlayer(state, 'p2');

    expect(result.handPoints).toBe(22);
    expect(result.remainingPlayerIds).toEqual(['p1', 'p3']);
    expect(result.events).toEqual(expectedRemoval.events);
    expect(result.state).toEqual(expectedRemoval.state);
    expect(result.state.pending).toBeNull();
    expect(result.state.currentPlayerId).toBe('p3');
    expect(result.state.turn).toEqual({ hasDrawn: false, drawnCardId: null });
  });

  it('matches removePlayer pending color choice resolution when a three-player forfeiter is the chooser', () => {
    const state = makeTable({
      hands: {
        p1: [card('red', 'number', 1)],
        p2: [card('blue', 'number', 9)],
        p3: [card('green', 'number', 3)],
      },
      top: card(null, 'wild'),
      activeColor: null,
      pending: { kind: 'chooseColor', playerId: 'p2' },
      currentPlayerId: 'p2',
      direction: -1,
    });
    const expectedRemoval = removePlayer(state, 'p2');

    const result = forfeitPlayer(state, 'p2');

    expect(result.handPoints).toBe(9);
    expect(result.remainingPlayerIds).toEqual(['p1', 'p3']);
    expect(result.events).toEqual(expectedRemoval.events);
    expect(result.state).toEqual(expectedRemoval.state);
    expect(result.state.pending).toEqual({ kind: 'chooseColor', playerId: 'p3' });
    expect(result.state.currentPlayerId).toBe('p3');
  });

  it('continues a four-player match and conserves all 108 unique cards', () => {
    const state = createMatch({
      players: [
        { id: 'p1', name: 'P1' },
        { id: 'p2', name: 'P2' },
        { id: 'p3', name: 'P3' },
        { id: 'p4', name: 'P4' },
      ],
      config: makeConfig(),
      seed: 7,
    });
    const snapshot = structuredClone(state);
    const forfeiterId = state.currentPlayerId;
    const forfeiter = state.players.find((player) => player.id === forfeiterId);
    expect(forfeiter).toBeDefined();
    const expectedPoints =
      forfeiter?.hand.reduce((sum, c) => sum + cardPoints(c), 0) ?? 0;
    const expectedRemaining = state.players
      .filter((player) => player.id !== forfeiterId)
      .map((player) => player.id);
    const beforeIds = sortedCardIds(state);
    const expectedRemoval = removePlayer(state, forfeiterId);

    const result = forfeitPlayer(state, forfeiterId);

    expect(state).toEqual(snapshot);
    expect(result.handPoints).toBe(expectedPoints);
    expect(result.handPoints).toBeGreaterThan(0);
    expect(result.remainingPlayerIds).toEqual(expectedRemaining);
    expect(result.events).toEqual(expectedRemoval.events);
    expect(result.state).toEqual(expectedRemoval.state);
    expect(result.state.phase).toBe('playing');
    expect(result.state.players).toHaveLength(3);
    expect(result.state.players.some((player) => player.id === forfeiterId)).toBe(false);
    expect(result.state.currentPlayerId).not.toBe(forfeiterId);
    expect(sortedCardIds(result.state)).toEqual(beforeIds);
    const cards = allCards(result.state);
    expect(cards).toHaveLength(108);
    expect(new Set(cards.map((c) => c.id)).size).toBe(108);
  });

  it('throws Unknown player for an unknown forfeiter id', () => {
    const state = makeTable({
      hands: { p1: [card('red', 'number', 1)], p2: [card('blue', 'number', 2)] },
      top: card('green', 'number', 3),
    });

    expect(() => forfeitPlayer(state, 'zz')).toThrow('Unknown player: zz');

    const threePlayer = makeTable({
      hands: {
        p1: [card('red', 'number', 1)],
        p2: [card('blue', 'number', 2)],
        p3: [card('green', 'number', 3)],
      },
      top: card('yellow', 'number', 4),
    });
    expect(() => forfeitPlayer(threePlayer, 'missing')).toThrow('Unknown player: missing');
  });

  it('throws when the phase is not playing', () => {
    const state = makeTable({
      hands: { p1: [card('red', 'number', 1)], p2: [card('blue', 'number', 2)] },
      top: card('green', 'number', 3),
    });

    for (const phase of ['roundOver', 'matchOver', 'aborted'] as const) {
      const nonPlaying: GameState = { ...state, phase };
      expect(() => forfeitPlayer(nonPlaying, 'p1')).toThrow(
        `Cannot forfeit from phase: ${phase}`,
      );
    }
  });
});

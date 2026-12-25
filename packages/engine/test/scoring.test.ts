import { describe, expect, it } from 'vitest';
import { reduce, startNextRound } from '../src/index';
import { finishRound } from '../src/round';
import { card, makeTable } from './helpers';

describe('round scoring', () => {
  it('ends a single match when a player empties their hand', () => {
    const red7 = card('red', 'number', 7);
    const p2Cards = [card('blue', 'number', 9), card(null, 'wild'), card('green', 'skip')];
    const state = makeTable({
      hands: { p1: [red7], p2: p2Cards },
      top: card('blue', 'number', 7),
    });

    const result = reduce(state, 'p1', { type: 'playCard', cardId: red7.id });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;
    expect(next.phase).toBe('matchOver');
    expect(next.roundResult).toEqual({
      round: 1,
      winnerId: 'p1',
      roundPoints: 79,
      scores: { p1: 79, p2: 0 },
      hands: { p1: [], p2: p2Cards },
      matchWinnerId: 'p1',
    });
    expect(next.players[0].score).toBe(79);
    expect(next.players[0].hand).toEqual([]);
    expect(next.players[1].hand).toEqual(p2Cards);
    expect(result.events).toContainEqual({ type: 'roundEnded', result: next.roundResult });
  });

  it('continues to roundOver below 500 and starts the next round', () => {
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
    expect(result.state.roundResult?.roundPoints).toBe(9);
    expect(result.state.roundResult?.matchWinnerId).toBeUndefined();
    expect(result.state.roundResult?.scores).toEqual({ p1: 409, p2: 300 });

    const snapshot = structuredClone(result.state);
    const next = startNextRound(result.state, 99);
    expect(next.phase).toBe('playing');
    expect(next.round).toBe(2);
    expect(next.dealerId).toBe('p2');
    expect(next.players.map((p) => p.score)).toEqual([409, 300]);
    // Seed 99 flips red:draw2:a as the initial card, so the first player
    // (p1, left of the new dealer p2) draws 2 and is skipped.
    expect(next.discardPile.map((c) => c.id)).toEqual(['red:draw2:a']);
    expect(next.players.map((p) => p.hand.length)).toEqual([9, 7]);
    expect(next.currentPlayerId).toBe('p2');
    expect(next.roundResult).toBeNull();
    expect(next.config.matchMode).toBe('to500');
    expect(result.state).toEqual(snapshot);

    const plainStart = startNextRound(result.state, 2);
    expect(plainStart.players.map((p) => p.hand.length)).toEqual([7, 7]);

    expect(() => startNextRound(next, 1)).toThrow();
  });

  it('wins the match at exactly 500 points but not below it', () => {
    const wilds = Array.from({ length: 8 }, () => card(null, 'wild'));

    const makeState = (score: number) =>
      makeTable({
        hands: { p1: [card('red', 'number', 7)], p2: wilds },
        top: card('blue', 'number', 7),
        config: { matchMode: 'to500' },
        scores: { p1: score, p2: 0 },
      });

    const exactState = makeState(100);
    const exact = reduce(exactState, 'p1', {
      type: 'playCard',
      cardId: exactState.players[0].hand[0].id,
    });
    expect(exact.ok).toBe(true);
    if (!exact.ok) return;
    expect(exact.state.phase).toBe('matchOver');
    expect(exact.state.roundResult?.matchWinnerId).toBe('p1');
    expect(exact.state.roundResult?.roundPoints).toBe(400);

    const belowState = makeState(99);
    const below = reduce(belowState, 'p1', {
      type: 'playCard',
      cardId: belowState.players[0].hand[0].id,
    });
    expect(below.ok).toBe(true);
    if (!below.ok) return;
    expect(below.state.phase).toBe('roundOver');
    expect(below.state.roundResult?.matchWinnerId).toBeUndefined();
    expect(below.state.roundResult?.roundPoints).toBe(400);
  });

  it('sums points across all opponents and rejects actions after match end', () => {
    const red7 = card('red', 'number', 7);
    const state = makeTable({
      hands: {
        p1: [red7],
        p2: [card('blue', 'number', 9)],
        p3: [card('green', 'draw2')],
        p4: [card(null, 'wild4')],
      },
      top: card('blue', 'number', 7),
    });

    const result = reduce(state, 'p1', { type: 'playCard', cardId: red7.id });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.phase).toBe('matchOver');
    expect(result.state.roundResult?.roundPoints).toBe(79);

    const after = reduce(result.state, 'p2', { type: 'drawCard' });
    expect(after.ok).toBe(false);
    if (!after.ok) expect(after.error.code).toBe('wrong_phase');
  });

  it('resets transient turn and pending state when a post-draw play ends the round', () => {
    const red7 = card('red', 'number', 7);
    const state = makeTable({
      hands: { p1: [red7], p2: [card('green', 'number', 3)] },
      top: card('red', 'number', 5),
      turn: { hasDrawn: true, drawnCardId: red7.id },
    });

    const result = reduce(state, 'p1', { type: 'playCard', cardId: red7.id });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;
    expect(next.phase).toBe('matchOver');
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(next.pending).toBeNull();
    expect(next.unoWindow).toBeNull();
    expect(next.armedUno).toBe(false);
    expect(next.jumpInOpen).toBe(false);
  });

  it('clears transient pending and UNO state when finishing a round directly', () => {
    const state = makeTable({
      hands: { p1: [], p2: [card('blue', 'number', 9)] },
      top: card('red', 'number', 5),
      pending: { kind: 'penalty', responderId: 'p2', count: 2, topKind: 'draw2' },
      unoWindow: { playerId: 'p1' },
      armedUno: true,
      jumpInOpen: true,
      turn: { hasDrawn: true, drawnCardId: 'x' },
    });
    const draft = structuredClone(state);

    finishRound(draft, 'p1', 0);

    expect(draft.phase).toBe('matchOver');
    expect(draft.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(draft.pending).toBeNull();
    expect(draft.unoWindow).toBeNull();
    expect(draft.armedUno).toBe(false);
    expect(draft.jumpInOpen).toBe(false);
  });

  it('gives a bonus draw to the next player before tallying', () => {
    const blue9 = card('blue', 'number', 9);
    const green5 = card('green', 'number', 5);
    const bonusWild = card(null, 'wild');
    const state = makeTable({
      hands: { p1: [], p2: [blue9], p3: [] },
      top: card('blue', 'number', 7),
      drawPile: [green5, bonusWild],
      direction: -1,
      config: { matchMode: 'to500' },
    });
    const draft = structuredClone(state);

    finishRound(draft, 'p1', 2);

    expect(draft.players[1].hand.map((c) => c.id)).toEqual([blue9.id]);
    expect(draft.players[2].hand.map((c) => c.id)).toEqual([bonusWild.id, green5.id]);
    expect(draft.roundResult?.roundPoints).toBe(9 + 5 + 50);
    expect(draft.roundResult?.hands.p3).toHaveLength(2);
    expect(draft.roundResult?.hands.p1).toEqual([]);
    expect(draft.phase).toBe('roundOver');
  });
});

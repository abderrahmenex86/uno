import { describe, expect, it } from 'vitest';
import { playableCardIds, reduce } from '../src/index';
import { card, makeTable } from './helpers';

describe('action cards', () => {
  it('skips the next player in a four-player game', () => {
    const blueSkip = card('blue', 'skip');
    const red7 = card('red', 'number', 7);
    const state = makeTable({
      hands: {
        p1: [blueSkip, red7],
        p2: [card('yellow', 'number', 1)],
        p3: [card('green', 'number', 2)],
        p4: [card('red', 'number', 3)],
      },
      top: card('blue', 'number', 7),
    });
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', { type: 'playCard', cardId: blueSkip.id });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;
    expect(next.currentPlayerId).toBe('p3');
    expect(next.direction).toBe(1);
    expect(next.activeColor).toBe('blue');
    expect(next.pending).toBeNull();
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(next.discardPile[next.discardPile.length - 1].id).toBe(blueSkip.id);
    expect(next.players[0].hand.map((c) => c.id)).toEqual([red7.id]);
    expect(result.events).toContainEqual({
      type: 'cardPlayed',
      playerId: 'p1',
      card: blueSkip,
    });
    expect(result.events).toContainEqual({ type: 'turnChanged', currentPlayerId: 'p3' });
    expect(state).toEqual(snapshot);
  });

  it('skips the opponent in a two-player game so the actor plays again', () => {
    const blueSkip = card('blue', 'skip');
    const red7 = card('red', 'number', 7);
    const state = makeTable({
      hands: { p1: [blueSkip, red7], p2: [card('yellow', 'number', 1)] },
      top: card('blue', 'number', 7),
    });
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', { type: 'playCard', cardId: blueSkip.id });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.currentPlayerId).toBe('p1');
    expect(result.state.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(result.events).toContainEqual({ type: 'turnChanged', currentPlayerId: 'p1' });
    expect(state).toEqual(snapshot);
  });

  it('reverses direction and moves play to the previous player in a four-player game', () => {
    const blueReverse = card('blue', 'reverse');
    const red7 = card('red', 'number', 7);
    const state = makeTable({
      hands: {
        p1: [blueReverse, red7],
        p2: [card('yellow', 'number', 1)],
        p3: [card('green', 'number', 2)],
        p4: [card('red', 'number', 3)],
      },
      top: card('blue', 'number', 7),
    });
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', { type: 'playCard', cardId: blueReverse.id });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;
    expect(next.direction).toBe(-1);
    expect(next.currentPlayerId).toBe('p4');
    expect(next.activeColor).toBe('blue');
    expect(next.pending).toBeNull();
    expect(result.events).toContainEqual({
      type: 'cardPlayed',
      playerId: 'p1',
      card: blueReverse,
    });
    expect(result.events).toContainEqual({ type: 'turnChanged', currentPlayerId: 'p4' });
    expect(state).toEqual(snapshot);
  });

  it('treats reverse as skip for two players', () => {
    const blueReverse = card('blue', 'reverse');
    const red7 = card('red', 'number', 7);
    const state = makeTable({
      hands: { p1: [blueReverse, red7], p2: [card('yellow', 'number', 1)] },
      top: card('blue', 'number', 7),
    });
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', { type: 'playCard', cardId: blueReverse.id });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.direction).toBe(-1);
    expect(result.state.currentPlayerId).toBe('p1');
    expect(result.events).toContainEqual({ type: 'turnChanged', currentPlayerId: 'p1' });
    expect(state).toEqual(snapshot);
  });

  it('makes the next player draw two and skips them in a three-player game after accepting the pending', () => {
    const blueDraw2 = card('blue', 'draw2');
    const red7 = card('red', 'number', 7);
    const yellow1 = card('yellow', 'number', 1);
    const red4 = card('red', 'number', 4);
    const red5 = card('red', 'number', 5);
    const state = makeTable({
      hands: {
        p1: [blueDraw2, red7],
        p2: [yellow1],
        p3: [card('green', 'number', 2)],
      },
      top: card('blue', 'number', 7),
      // takeCards draws from the end of drawPile; top-first order is [red4, red5].
      drawPile: [red5, red4],
    });
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', { type: 'playCard', cardId: blueDraw2.id });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const pendingState = result.state;
    expect(pendingState.pending).toEqual({
      kind: 'penalty',
      responderId: 'p2',
      count: 2,
      topKind: 'draw2',
    });
    expect(pendingState.currentPlayerId).toBe('p2');
    expect(pendingState.players[1].hand.map((c) => c.id)).toEqual([yellow1.id]);
    expect(pendingState.discardPile[pendingState.discardPile.length - 1].id).toBe(
      blueDraw2.id,
    );
    expect(pendingState.activeColor).toBe('blue');
    expect(result.events).toContainEqual({
      type: 'penaltyCreated',
      responderId: 'p2',
      count: 2,
      topKind: 'draw2',
      challengeable: false,
    });
    expect(result.events).toContainEqual({
      type: 'turnChanged',
      currentPlayerId: 'p2',
    });

    const accepted = reduce(pendingState, 'p2', { type: 'acceptPenalty' });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    const next = accepted.state;
    expect(next.players[1].hand.map((c) => c.id)).toEqual([
      yellow1.id,
      red4.id,
      red5.id,
    ]);
    expect(next.currentPlayerId).toBe('p3');
    expect(next.discardPile[next.discardPile.length - 1].id).toBe(blueDraw2.id);
    expect(next.activeColor).toBe('blue');
    expect(next.pending).toBeNull();
    expect(next.drawPile).toEqual([]);
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(accepted.events).toContainEqual({
      type: 'cardsDrawn',
      playerId: 'p2',
      cards: [red4, red5],
    });
    expect(accepted.events).toContainEqual({
      type: 'penaltyAccepted',
      playerId: 'p2',
      count: 2,
    });
    expect(accepted.events).toContainEqual({
      type: 'turnChanged',
      currentPlayerId: 'p3',
    });
    expect(state).toEqual(snapshot);
  });

  it('makes the opponent draw two and returns the turn in a two-player game after accepting the pending', () => {
    const blueDraw2 = card('blue', 'draw2');
    const red7 = card('red', 'number', 7);
    const state = makeTable({
      hands: { p1: [blueDraw2, red7], p2: [card('yellow', 'number', 1)] },
      top: card('blue', 'number', 7),
      drawPile: [card('red', 'number', 5), card('red', 'number', 4)],
    });
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', { type: 'playCard', cardId: blueDraw2.id });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const pendingState = result.state;
    expect(pendingState.pending).toEqual({
      kind: 'penalty',
      responderId: 'p2',
      count: 2,
      topKind: 'draw2',
    });
    expect(pendingState.currentPlayerId).toBe('p2');
    expect(pendingState.players[1].hand).toHaveLength(1);
    expect(result.events).toContainEqual({
      type: 'penaltyCreated',
      responderId: 'p2',
      count: 2,
      topKind: 'draw2',
      challengeable: false,
    });

    const accepted = reduce(pendingState, 'p2', { type: 'acceptPenalty' });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.state.players[1].hand).toHaveLength(3);
    expect(accepted.state.currentPlayerId).toBe('p1');
    expect(accepted.state.pending).toBeNull();
    expect(accepted.events).toContainEqual({
      type: 'penaltyAccepted',
      playerId: 'p2',
      count: 2,
    });
    expect(state).toEqual(snapshot);
  });

  it('gives the bonus draw and ends the match when draw two is the last card', () => {
    const blueDraw2 = card('blue', 'draw2');
    const green5 = card('green', 'number', 5);
    const wild = card(null, 'wild');
    const state = makeTable({
      hands: { p1: [blueDraw2], p2: [] },
      top: card('blue', 'number', 7),
      // takeCards draws from the end of drawPile; top-first order is [green5, wild].
      drawPile: [wild, green5],
    });
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', { type: 'playCard', cardId: blueDraw2.id });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;
    expect(next.phase).toBe('matchOver');
    expect(next.pending).toBeNull();
    expect(next.roundResult?.winnerId).toBe('p1');
    expect(next.roundResult?.roundPoints).toBe(55);
    expect(next.roundResult?.hands.p2.map((c) => c.id)).toEqual([green5.id, wild.id]);
    expect(next.players[1].hand.map((c) => c.id)).toEqual([green5.id, wild.id]);
    expect(result.events.some((e) => e.type === 'roundEnded')).toBe(true);
    expect(state).toEqual(snapshot);
  });

  it('matches action cards by symbol across colors', () => {
    const redSkip = card('red', 'skip');
    const greenReverse = card('green', 'reverse');
    const state = makeTable({
      hands: { p1: [redSkip, greenReverse], p2: [card('yellow', 'number', 1)] },
      top: card('blue', 'skip'),
    });

    expect(playableCardIds(state, 'p1')).toEqual([redSkip.id]);
  });
});

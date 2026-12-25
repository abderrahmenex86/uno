import { describe, expect, it } from 'vitest';
import { playableCardIds, reduce } from '../src/index';
import type { GameState } from '../src/index';
import { card, makeTable } from './helpers';

function handIds(state: GameState, playerId: string): string[] {
  const player = state.players.find((p) => p.id === playerId);
  if (player === undefined) {
    throw new Error(`Unknown player: ${playerId}`);
  }
  return player.hand.map((c) => c.id);
}

function topId(state: GameState): string {
  const top = state.discardPile[state.discardPile.length - 1];
  if (top === undefined) {
    throw new Error('Discard pile is empty');
  }
  return top.id;
}

describe('the 7-0 house rule', () => {
  it('swaps the actor hand with the chosen target in a four-player game', () => {
    const red7 = card('red', 'number', 7);
    const blue3 = card('blue', 'number', 3);
    const green9 = card('green', 'number', 9);
    const wild = card(null, 'wild');
    const red2 = card('red', 'number', 2);
    const red4 = card('red', 'number', 4);
    const top = card('red', 'number', 5);
    const state = makeTable({
      hands: {
        p1: [red7, blue3],
        p2: [green9, wild],
        p3: [red2],
        p4: [red4],
      },
      top,
      config: { sevenZero: true },
    });
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', {
      type: 'playCard',
      cardId: red7.id,
      swapTargetId: 'p2',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;
    expect(state).toEqual(snapshot);
    expect(handIds(next, 'p1')).toEqual([green9.id, wild.id]);
    expect(handIds(next, 'p2')).toEqual([blue3.id]);
    expect(handIds(next, 'p3')).toEqual([red2.id]);
    expect(handIds(next, 'p4')).toEqual([red4.id]);
    expect(topId(next)).toBe(red7.id);
    expect(next.discardPile).toHaveLength(2);
    expect(next.activeColor).toBe('red');
    expect(next.currentPlayerId).toBe('p2');
    expect(next.direction).toBe(1);
    expect(next.phase).toBe('playing');
    expect(next.roundResult).toBeNull();
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(next.lastActorId).toBe('p1');
    expect(next.jumpInOpen).toBe(false);
    expect(result.events).toContainEqual({
      type: 'cardPlayed',
      playerId: 'p1',
      card: red7,
    });
    expect(result.events).toContainEqual({
      type: 'handsSwapped',
      actorId: 'p1',
      targetId: 'p2',
    });
    expect(result.events).toContainEqual({ type: 'turnChanged', currentPlayerId: 'p2' });
    expect(result.events.some((event) => event.type === 'roundEnded')).toBe(false);
    expect(result.events.some((event) => event.type === 'unoWindowOpened')).toBe(false);
  });

  it('requires and validates a swap target with three or more players', () => {
    const red7 = card('red', 'number', 7);
    const blue3 = card('blue', 'number', 3);
    const state = makeTable({
      hands: {
        p1: [red7, blue3],
        p2: [card('green', 'number', 9)],
        p3: [card('red', 'number', 2)],
      },
      top: card('red', 'number', 5),
      config: { sevenZero: true },
    });
    const snapshot = structuredClone(state);

    const missing = reduce(state, 'p1', { type: 'playCard', cardId: red7.id });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('swap_target_required');
    expect(state).toEqual(snapshot);

    const self = reduce(state, 'p1', {
      type: 'playCard',
      cardId: red7.id,
      swapTargetId: 'p1',
    });
    expect(self.ok).toBe(false);
    if (!self.ok) expect(self.error.code).toBe('invalid_swap_target');
    expect(state).toEqual(snapshot);

    const unknown = reduce(state, 'p1', {
      type: 'playCard',
      cardId: red7.id,
      swapTargetId: 'zz',
    });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.error.code).toBe('invalid_swap_target');
    expect(state).toEqual(snapshot);
  });

  it('swaps with the only opponent automatically in a two-player game', () => {
    const red7 = card('red', 'number', 7);
    const blue3 = card('blue', 'number', 3);
    const green9 = card('green', 'number', 9);
    const state = makeTable({
      hands: { p1: [red7, blue3], p2: [green9] },
      top: card('red', 'number', 5),
      config: { sevenZero: true },
    });
    const snapshot = structuredClone(state);

    const omitted = reduce(state, 'p1', { type: 'playCard', cardId: red7.id });
    expect(omitted.ok).toBe(true);
    if (!omitted.ok) return;
    expect(state).toEqual(snapshot);
    expect(handIds(omitted.state, 'p1')).toEqual([green9.id]);
    expect(handIds(omitted.state, 'p2')).toEqual([blue3.id]);
    expect(omitted.state.currentPlayerId).toBe('p2');
    expect(omitted.events).toContainEqual({
      type: 'handsSwapped',
      actorId: 'p1',
      targetId: 'p2',
    });

    const ignored = reduce(state, 'p1', {
      type: 'playCard',
      cardId: red7.id,
      swapTargetId: 'zz',
    });
    expect(ignored.ok).toBe(true);
    if (!ignored.ok) return;
    expect(handIds(ignored.state, 'p1')).toEqual([green9.id]);
    expect(handIds(ignored.state, 'p2')).toEqual([blue3.id]);
    expect(ignored.events).toContainEqual({
      type: 'handsSwapped',
      actorId: 'p1',
      targetId: 'p2',
    });
  });

  it('never declares a winner when a 7 is played as the last card', () => {
    const red7 = card('red', 'number', 7);
    const green9 = card('green', 'number', 9);
    const wild = card(null, 'wild');
    const red2 = card('red', 'number', 2);
    const red4 = card('red', 'number', 4);
    const blue3 = card('blue', 'number', 3);
    const state = makeTable({
      hands: {
        p1: [red7],
        p2: [green9, wild],
        p3: [red2],
        p4: [red4],
      },
      top: card('red', 'number', 5),
      drawPile: [blue3],
      config: { sevenZero: true },
    });
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', {
      type: 'playCard',
      cardId: red7.id,
      swapTargetId: 'p2',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(state).toEqual(snapshot);
    const next = result.state;
    expect(next.phase).toBe('playing');
    expect(next.roundResult).toBeNull();
    expect(handIds(next, 'p1')).toEqual([green9.id, wild.id]);
    expect(handIds(next, 'p2')).toEqual([]);
    expect(next.currentPlayerId).toBe('p2');
    expect(next.unoWindow).toBeNull();
    expect(next.armedUno).toBe(false);
    expect(playableCardIds(next, 'p2')).toEqual([]);
    expect(result.events).toContainEqual({
      type: 'handsSwapped',
      actorId: 'p1',
      targetId: 'p2',
    });
    expect(result.events).toContainEqual({ type: 'turnChanged', currentPlayerId: 'p2' });
    expect(result.events.some((event) => event.type === 'roundEnded')).toBe(false);

    const nextSnapshot = structuredClone(next);
    const drew = reduce(next, 'p2', { type: 'drawCard' });
    expect(drew.ok).toBe(true);
    if (!drew.ok) return;
    expect(next).toEqual(nextSnapshot);
    expect(handIds(drew.state, 'p2')).toEqual([blue3.id]);
    expect(drew.state.currentPlayerId).toBe('p3');
    expect(drew.state.phase).toBe('playing');
    expect(drew.state.roundResult).toBeNull();
    expect(drew.events).toContainEqual({
      type: 'cardsDrawn',
      playerId: 'p2',
      cards: [blue3],
    });
  });

  it('rotates hands clockwise when a 0 is played with direction 1', () => {
    const red0 = card('red', 'number', 0);
    const blue1 = card('blue', 'number', 1);
    const green2 = card('green', 'number', 2);
    const yellow3 = card('yellow', 'number', 3);
    const blue4 = card('blue', 'number', 4);
    const state = makeTable({
      hands: {
        p1: [red0, blue1],
        p2: [green2],
        p3: [yellow3],
        p4: [blue4],
      },
      top: card('red', 'number', 5),
      config: { sevenZero: true },
    });
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', { type: 'playCard', cardId: red0.id });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(state).toEqual(snapshot);
    const next = result.state;
    expect(handIds(next, 'p1')).toEqual([blue4.id]);
    expect(handIds(next, 'p2')).toEqual([blue1.id]);
    expect(handIds(next, 'p3')).toEqual([green2.id]);
    expect(handIds(next, 'p4')).toEqual([yellow3.id]);
    expect(next.direction).toBe(1);
    expect(topId(next)).toBe(red0.id);
    expect(next.activeColor).toBe('red');
    expect(next.currentPlayerId).toBe('p2');
    expect(next.phase).toBe('playing');
    expect(next.roundResult).toBeNull();
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(next.lastActorId).toBe('p1');
    expect(next.jumpInOpen).toBe(false);
    expect(result.events).toContainEqual({ type: 'handsRotated', direction: 1 });
    expect(result.events).toContainEqual({ type: 'turnChanged', currentPlayerId: 'p2' });
  });

  it('rotates hands counter-clockwise when a 0 is played with direction -1', () => {
    const red0 = card('red', 'number', 0);
    const blue1 = card('blue', 'number', 1);
    const green2 = card('green', 'number', 2);
    const yellow3 = card('yellow', 'number', 3);
    const blue4 = card('blue', 'number', 4);
    const state = makeTable({
      hands: {
        p1: [red0, blue1],
        p2: [green2],
        p3: [yellow3],
        p4: [blue4],
      },
      top: card('red', 'number', 5),
      direction: -1,
      config: { sevenZero: true },
    });
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', { type: 'playCard', cardId: red0.id });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(state).toEqual(snapshot);
    const next = result.state;
    expect(handIds(next, 'p1')).toEqual([green2.id]);
    expect(handIds(next, 'p2')).toEqual([yellow3.id]);
    expect(handIds(next, 'p3')).toEqual([blue4.id]);
    expect(handIds(next, 'p4')).toEqual([blue1.id]);
    expect(next.direction).toBe(-1);
    expect(next.currentPlayerId).toBe('p4');
    expect(next.phase).toBe('playing');
    expect(next.roundResult).toBeNull();
    expect(result.events).toContainEqual({ type: 'handsRotated', direction: -1 });
    expect(result.events).toContainEqual({ type: 'turnChanged', currentPlayerId: 'p4' });
  });

  it('never declares a winner when a 0 is played as the last card', () => {
    const red0 = card('red', 'number', 0);
    const red2 = card('red', 'number', 2);
    const green3 = card('green', 'number', 3);
    const state = makeTable({
      hands: {
        p1: [red0],
        p2: [red2],
        p3: [green3],
      },
      top: card('red', 'number', 5),
      config: { sevenZero: true },
    });

    const result = reduce(state, 'p1', { type: 'playCard', cardId: red0.id });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;
    expect(next.phase).toBe('playing');
    expect(next.roundResult).toBeNull();
    expect(handIds(next, 'p1')).toEqual([green3.id]);
    expect(handIds(next, 'p2')).toEqual([]);
    expect(handIds(next, 'p3')).toEqual([red2.id]);
    expect(next.currentPlayerId).toBe('p2');
    expect(playableCardIds(next, 'p2')).toEqual([]);
    expect(result.events).toContainEqual({ type: 'handsRotated', direction: 1 });
  });

  it('clears UNO arming and opens no window on a 7-0 hand change', () => {
    const red7 = card('red', 'number', 7);
    const blue9 = card('blue', 'number', 9);
    const green3 = card('green', 'number', 3);
    const yellow2 = card('yellow', 'number', 2);
    const state = makeTable({
      hands: {
        p1: [red7, blue9],
        p2: [green3],
        p3: [yellow2],
      },
      top: card('red', 'number', 5),
      config: { sevenZero: true, callUno: true },
    });

    const armed = reduce(state, 'p1', { type: 'callUno' });
    expect(armed.ok).toBe(true);
    if (!armed.ok) return;
    expect(armed.state.armedUno).toBe(true);

    const played = reduce(armed.state, 'p1', {
      type: 'playCard',
      cardId: red7.id,
      swapTargetId: 'p2',
    });

    expect(played.ok).toBe(true);
    if (!played.ok) return;
    const next = played.state;
    expect(handIds(next, 'p1')).toEqual([green3.id]);
    expect(handIds(next, 'p2')).toEqual([blue9.id]);
    expect(next.armedUno).toBe(false);
    expect(next.unoWindow).toBeNull();
    expect(next.currentPlayerId).toBe('p2');
    expect(played.events.some((event) => event.type === 'unoCalled')).toBe(false);
    expect(played.events.some((event) => event.type === 'unoWindowOpened')).toBe(false);

    const caught = reduce(next, 'p3', { type: 'catchUno' });
    expect(caught.ok).toBe(false);
    if (!caught.ok) expect(caught.error.code).toBe('illegal_action');

    const called = reduce(next, 'p1', { type: 'callUno' });
    expect(called.ok).toBe(false);
    if (!called.ok) expect(called.error.code).toBe('illegal_action');
  });

  it('clears an existing UNO window and jump-in window on a 7-0 play', () => {
    const red0 = card('red', 'number', 0);
    const blue1 = card('blue', 'number', 1);
    const state = makeTable({
      hands: {
        p1: [red0, blue1],
        p2: [card('green', 'number', 2)],
        p3: [card('yellow', 'number', 3)],
      },
      top: card('red', 'number', 5),
      unoWindow: { playerId: 'p2' },
      armedUno: true,
      jumpInOpen: true,
      lastActorId: 'p3',
      config: { sevenZero: true, callUno: true },
    });

    const result = reduce(state, 'p1', { type: 'playCard', cardId: red0.id });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.unoWindow).toBeNull();
    expect(result.state.armedUno).toBe(false);
    expect(result.state.jumpInOpen).toBe(false);
    expect(result.state.lastActorId).toBe('p1');
  });

  it('treats 7 and 0 as ordinary number cards when 7-0 is disabled', () => {
    const red7 = card('red', 'number', 7);
    const sevenState = makeTable({
      hands: { p1: [red7], p2: [card('green', 'number', 9)] },
      top: card('red', 'number', 5),
      config: { sevenZero: false },
    });

    const sevenPlayed = reduce(sevenState, 'p1', {
      type: 'playCard',
      cardId: red7.id,
      swapTargetId: 'zz',
    });

    expect(sevenPlayed.ok).toBe(true);
    if (!sevenPlayed.ok) return;
    expect(sevenPlayed.state.phase).toBe('matchOver');
    expect(sevenPlayed.state.roundResult?.winnerId).toBe('p1');
    expect(sevenPlayed.events.some((event) => event.type === 'handsSwapped')).toBe(false);

    const red0 = card('red', 'number', 0);
    const zeroState = makeTable({
      hands: { p1: [red0], p2: [card('green', 'number', 9)] },
      top: card('red', 'number', 5),
      config: { sevenZero: false },
    });

    const zeroPlayed = reduce(zeroState, 'p1', {
      type: 'playCard',
      cardId: red0.id,
      swapTargetId: 'zz',
    });

    expect(zeroPlayed.ok).toBe(true);
    if (!zeroPlayed.ok) return;
    expect(zeroPlayed.state.phase).toBe('matchOver');
    expect(zeroPlayed.state.roundResult?.winnerId).toBe('p1');
    expect(zeroPlayed.events.some((event) => event.type === 'handsRotated')).toBe(false);
  });
});

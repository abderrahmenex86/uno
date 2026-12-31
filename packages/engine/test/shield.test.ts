import { describe, expect, it } from 'vitest';
import { autoPlayActions, playableCardIds, reduce } from '../src/index';
import type { Card } from '../src/index';
import { card, makeTable } from './helpers';

// takeCards draws from the end of drawPile; callers list cards top-first.
function pileTopFirst(...cards: Card[]): Card[] {
  return [...cards].reverse();
}

function numberedDraws(count: number): Card[] {
  return Array.from({ length: count }, (_, index) =>
    card('green', 'number', (index % 9) + 1),
  );
}

describe('pending penalties and Shield', () => {
  it('creates a pending draw two penalty and acceptPenalty still draws and skips', () => {
    const blueDraw2 = card('blue', 'draw2');
    const blue9 = card('blue', 'number', 9);
    const yellow1 = card('yellow', 'number', 1);
    const red4 = card('red', 'number', 4);
    const red5 = card('red', 'number', 5);
    const state = makeTable({
      hands: {
        p1: [blueDraw2, blue9],
        p2: [yellow1],
        p3: [card('green', 'number', 2)],
      },
      top: card('blue', 'number', 7),
      drawPile: [red5, red4],
    });
    const snapshot = structuredClone(state);

    const lead = reduce(state, 'p1', { type: 'playCard', cardId: blueDraw2.id });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;
    const pendingState = lead.state;
    expect(pendingState.pending).toEqual({
      kind: 'penalty',
      responderId: 'p2',
      count: 2,
      topKind: 'draw2',
    });
    expect('challenge' in (pendingState.pending ?? {})).toBe(false);
    expect(pendingState.currentPlayerId).toBe('p2');
    expect(pendingState.activeColor).toBe('blue');
    expect(pendingState.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(pendingState.players[1].hand.map((c) => c.id)).toEqual([yellow1.id]);
    expect(lead.events).toContainEqual({
      type: 'penaltyCreated',
      responderId: 'p2',
      count: 2,
      topKind: 'draw2',
      challengeable: false,
    });
    expect(lead.events).toContainEqual({ type: 'turnChanged', currentPlayerId: 'p2' });
    expect(state).toEqual(snapshot);

    const accepted = reduce(pendingState, 'p2', { type: 'acceptPenalty' });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    const next = accepted.state;
    expect(next.pending).toBeNull();
    expect(next.players[1].hand.map((c) => c.id)).toEqual([
      yellow1.id,
      red4.id,
      red5.id,
    ]);
    expect(next.currentPlayerId).toBe('p3');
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
  });

  it('useShield clears a pending draw two, preserves the table, and closes UNO and jump-in flags', () => {
    const blueDraw2 = card('blue', 'draw2');
    const red4 = card('red', 'number', 4);
    const red5 = card('red', 'number', 5);
    const state = makeTable({
      hands: {
        p1: [card('red', 'number', 1)],
        p2: [card('yellow', 'number', 1)],
        p3: [card('green', 'number', 2)],
      },
      top: blueDraw2,
      activeColor: 'blue',
      pending: { kind: 'penalty', responderId: 'p2', count: 2, topKind: 'draw2' },
      currentPlayerId: 'p2',
      drawPile: [red5, red4],
      turn: { hasDrawn: true, drawnCardId: 'stale' },
      unoWindow: { playerId: 'p1' },
      armedUno: true,
      jumpInOpen: true,
      lastActorId: 'p1',
    });
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p2', { type: 'useShield' });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;
    expect(next.pending).toBeNull();
    expect(next.currentPlayerId).toBe('p2');
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(next.unoWindow).toBeNull();
    expect(next.armedUno).toBe(false);
    expect(next.jumpInOpen).toBe(false);
    expect(next.players.map((p) => p.hand)).toEqual(state.players.map((p) => p.hand));
    expect(next.drawPile).toEqual(state.drawPile);
    expect(next.activeColor).toBe('blue');
    expect(next.discardPile).toEqual(state.discardPile);
    expect(next).toEqual({
      ...state,
      pending: null,
      turn: { hasDrawn: false, drawnCardId: null },
      unoWindow: null,
      armedUno: false,
      jumpInOpen: false,
    });
    expect(result.events).toEqual([
      { type: 'shieldUsed', playerId: 'p2', count: 2, topKind: 'draw2' },
    ]);
    expect(state).toEqual(snapshot);
  });

  it('useShield cancels a stacked draw two, draw two, wild four penalty of eight', () => {
    const blueD2 = card('blue', 'draw2');
    const blue9 = card('blue', 'number', 9);
    const redD2 = card('red', 'draw2');
    const red1 = card('red', 'number', 1);
    const wild4 = card(null, 'wild4');
    const yellow2 = card('yellow', 'number', 2);
    const red9 = card('red', 'number', 9);
    const green8 = card('green', 'number', 8);
    const blue7 = card('blue', 'number', 7);
    const state = makeTable({
      hands: {
        p1: [blueD2, blue9],
        p2: [redD2, red1],
        p3: [wild4, yellow2],
        p4: [red9, green8, blue7],
      },
      top: card('blue', 'number', 7),
      drawPile: [card('green', 'number', 5)],
      config: { stackDraw2: true, stackDraw4OnDraw2: true },
    });

    const lead = reduce(state, 'p1', { type: 'playCard', cardId: blueD2.id });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;

    const firstStack = reduce(lead.state, 'p2', {
      type: 'playCard',
      cardId: redD2.id,
    });
    expect(firstStack.ok).toBe(true);
    if (!firstStack.ok) return;

    const secondStack = reduce(firstStack.state, 'p3', {
      type: 'playCard',
      cardId: wild4.id,
      chosenColor: 'red',
    });
    expect(secondStack.ok).toBe(true);
    if (!secondStack.ok) return;
    const pendingState = secondStack.state;
    expect(pendingState.pending).toEqual({
      kind: 'penalty',
      responderId: 'p4',
      count: 8,
      topKind: 'wild4',
    });
    expect('challenge' in (pendingState.pending ?? {})).toBe(false);
    expect(pendingState.currentPlayerId).toBe('p4');
    expect(pendingState.activeColor).toBe('red');
    expect(secondStack.events).toContainEqual({
      type: 'penaltyCreated',
      responderId: 'p4',
      count: 8,
      topKind: 'wild4',
      challengeable: false,
    });
    const snapshot = structuredClone(pendingState);

    const shielded = reduce(pendingState, 'p4', { type: 'useShield' });
    expect(shielded.ok).toBe(true);
    if (!shielded.ok) return;
    const next = shielded.state;
    expect(next.pending).toBeNull();
    expect(next.currentPlayerId).toBe('p4');
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(next.activeColor).toBe('red');
    expect(next.discardPile).toEqual(pendingState.discardPile);
    expect(next.players.map((p) => p.hand)).toEqual(
      pendingState.players.map((p) => p.hand),
    );
    expect(next.drawPile).toEqual(pendingState.drawPile);
    expect(shielded.events).toEqual([
      { type: 'shieldUsed', playerId: 'p4', count: 8, topKind: 'wild4' },
    ]);
    expect(pendingState).toEqual(snapshot);

    expect(playableCardIds(next, 'p4')).toContain(red9.id);
    const played = reduce(next, 'p4', { type: 'playCard', cardId: red9.id });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    expect(played.state.pending).toBeNull();
    expect(played.state.players[3].hand.map((c) => c.id)).toEqual([
      green8.id,
      blue7.id,
    ]);

    const drew = reduce(next, 'p4', { type: 'drawCard' });
    expect(drew.ok).toBe(true);
    if (!drew.ok) return;
    expect(drew.state.pending).toBeNull();
    expect(drew.state.players[3].hand).toHaveLength(4);
  });

  it('useShield cancels a fresh challengeable wild four without drawing or challenging', () => {
    const wild4 = card(null, 'wild4');
    const p1Extra = card('blue', 'number', 3);
    const red1 = card('red', 'number', 1);
    const red2 = card('red', 'number', 2);
    const state = makeTable({
      hands: { p1: [wild4, p1Extra], p2: [red1], p3: [red2] },
      top: card('blue', 'number', 7),
      drawPile: pileTopFirst(...numberedDraws(4)),
    });

    const lead = reduce(state, 'p1', {
      type: 'playCard',
      cardId: wild4.id,
      chosenColor: 'red',
    });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;
    const pendingState = lead.state;
    expect(pendingState.pending).toEqual({
      kind: 'penalty',
      responderId: 'p2',
      count: 4,
      topKind: 'wild4',
      challenge: { sourceId: 'p1', guilty: true },
    });
    const snapshot = structuredClone(pendingState);

    const shielded = reduce(pendingState, 'p2', { type: 'useShield' });
    expect(shielded.ok).toBe(true);
    if (!shielded.ok) return;
    const next = shielded.state;
    expect(next.pending).toBeNull();
    expect(next.currentPlayerId).toBe('p2');
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(next.activeColor).toBe('red');
    expect(next.discardPile).toEqual(pendingState.discardPile);
    expect(next.drawPile).toEqual(pendingState.drawPile);
    expect(next.players.map((p) => p.hand)).toEqual(
      pendingState.players.map((p) => p.hand),
    );
    expect(shielded.events).toEqual([
      { type: 'shieldUsed', playerId: 'p2', count: 4, topKind: 'wild4' },
    ]);
    expect(
      shielded.events.some(
        (event) => event.type === 'cardsDrawn' || event.type === 'challengeResolved',
      ),
    ).toBe(false);
    expect(pendingState).toEqual(snapshot);
  });

  it('rejects useShield without a penalty pending, with a color pending, or from the wrong actor', () => {
    const noPending = makeTable({
      hands: {
        p1: [card('blue', 'number', 2)],
        p2: [card('red', 'number', 1)],
      },
      top: card('blue', 'number', 7),
    });
    const noPendingSnapshot = structuredClone(noPending);
    for (const actorId of ['p1', 'p2']) {
      const result = reduce(noPending, actorId, { type: 'useShield' });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('not_pending');
    }
    expect(noPending).toEqual(noPendingSnapshot);

    const chooseColorPending = makeTable({
      hands: {
        p1: [card('blue', 'number', 2)],
        p2: [card('red', 'number', 1)],
      },
      top: card(null, 'wild'),
      activeColor: null,
      pending: { kind: 'chooseColor', playerId: 'p1' },
      currentPlayerId: 'p1',
    });
    const chooseColorSnapshot = structuredClone(chooseColorPending);
    const wrongPendingKind = reduce(chooseColorPending, 'p1', { type: 'useShield' });
    expect(wrongPendingKind.ok).toBe(false);
    if (!wrongPendingKind.ok) expect(wrongPendingKind.error.code).toBe('not_pending');
    expect(chooseColorPending).toEqual(chooseColorSnapshot);

    const penaltyPending = makeTable({
      hands: {
        p1: [card('blue', 'number', 2)],
        p2: [card('red', 'number', 1)],
        p3: [card('green', 'number', 3)],
      },
      top: card('blue', 'draw2'),
      activeColor: 'blue',
      pending: { kind: 'penalty', responderId: 'p2', count: 2, topKind: 'draw2' },
      currentPlayerId: 'p2',
    });
    const penaltySnapshot = structuredClone(penaltyPending);
    for (const actorId of ['p1', 'p3']) {
      const result = reduce(penaltyPending, actorId, { type: 'useShield' });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('not_your_turn');
    }
    expect(penaltyPending).toEqual(penaltySnapshot);
  });

  it('creates a pending penalty for a stack responder without a stack card and autoPlayActions accepts it', () => {
    const blueD2 = card('blue', 'draw2');
    const blue9 = card('blue', 'number', 9);
    const redD2 = card('red', 'draw2');
    const red1 = card('red', 'number', 1);
    const greenD2 = card('green', 'draw2');
    const red2 = card('red', 'number', 2);
    const yellow1 = card('yellow', 'number', 1);
    const draws = numberedDraws(6);
    const state = makeTable({
      hands: {
        p1: [blueD2, blue9],
        p2: [redD2, red1],
        p3: [greenD2, red2],
        p4: [yellow1],
      },
      top: card('blue', 'number', 7),
      drawPile: pileTopFirst(...draws),
      config: { stackDraw2: true },
    });

    const lead = reduce(state, 'p1', { type: 'playCard', cardId: blueD2.id });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;
    const firstStack = reduce(lead.state, 'p2', { type: 'playCard', cardId: redD2.id });
    expect(firstStack.ok).toBe(true);
    if (!firstStack.ok) return;
    const secondStack = reduce(firstStack.state, 'p3', {
      type: 'playCard',
      cardId: greenD2.id,
    });
    expect(secondStack.ok).toBe(true);
    if (!secondStack.ok) return;
    const pendingState = secondStack.state;
    expect(pendingState.pending).toEqual({
      kind: 'penalty',
      responderId: 'p4',
      count: 6,
      topKind: 'draw2',
    });
    expect(pendingState.currentPlayerId).toBe('p4');
    expect(pendingState.activeColor).toBe('green');
    expect(pendingState.lastActorId).toBe('p3');
    expect(pendingState.players[3].hand.map((c) => c.id)).toEqual([yellow1.id]);
    expect(secondStack.events).toContainEqual({
      type: 'penaltyCreated',
      responderId: 'p4',
      count: 6,
      topKind: 'draw2',
      challengeable: false,
    });
    expect(
      secondStack.events.some(
        (event) => event.type === 'cardsDrawn' || event.type === 'penaltyAccepted',
      ),
    ).toBe(false);
    expect(autoPlayActions(pendingState)).toEqual([{ type: 'acceptPenalty' }]);

    const accepted = reduce(pendingState, 'p4', { type: 'acceptPenalty' });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.state.pending).toBeNull();
    expect(accepted.state.currentPlayerId).toBe('p1');
    expect(accepted.state.players[3].hand).toHaveLength(7);
    expect(accepted.state.players[3].hand.map((c) => c.id)).toEqual([
      yellow1.id,
      ...draws.map((c) => c.id),
    ]);
    expect(accepted.events).toContainEqual({
      type: 'penaltyAccepted',
      playerId: 'p4',
      count: 6,
    });
  });
});

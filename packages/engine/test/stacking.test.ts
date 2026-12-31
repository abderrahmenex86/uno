import { describe, expect, it } from 'vitest';
import { playableCardIds, reduce, stackableCardIds } from '../src/index';
import type { GameState, Pending } from '../src/index';
import { card, makeTable } from './helpers';

// takeCards draws from the end of drawPile; callers list cards top-first.
function pileTopFirst(...cards: ReturnType<typeof card>[]): ReturnType<typeof card>[] {
  return [...cards].reverse();
}

function numberedDraws(count: number) {
  return Array.from({ length: count }, (_, index) => card('red', 'number', (index % 9) + 1));
}

function penaltyPending(state: GameState): Extract<Pending, { kind: 'penalty' }> {
  if (state.pending === null || state.pending.kind !== 'penalty') {
    throw new Error('Expected a pending penalty');
  }
  return state.pending;
}

describe('penalty stacking', () => {
  it('stacks draw twos around the table and creates a pending penalty for a responder without one', () => {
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
    const snapshot = structuredClone(state);

    const lead = reduce(state, 'p1', { type: 'playCard', cardId: blueD2.id });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;
    const leadPending = penaltyPending(lead.state);
    expect(leadPending).toEqual({
      kind: 'penalty',
      responderId: 'p2',
      count: 2,
      topKind: 'draw2',
    });
    expect('challenge' in leadPending).toBe(false);
    expect(lead.state.currentPlayerId).toBe('p2');

    const firstStack = reduce(lead.state, 'p2', { type: 'playCard', cardId: redD2.id });
    expect(firstStack.ok).toBe(true);
    if (!firstStack.ok) return;
    const firstPending = penaltyPending(firstStack.state);
    expect(firstPending).toEqual({
      kind: 'penalty',
      responderId: 'p3',
      count: 4,
      topKind: 'draw2',
    });
    expect('challenge' in firstPending).toBe(false);
    expect(firstStack.state.activeColor).toBe('red');
    expect(firstStack.state.players[0].hand).toHaveLength(1);
    expect(firstStack.state.currentPlayerId).toBe('p3');
    expect(firstStack.state.lastActorId).toBe('p2');
    expect(firstStack.state.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(firstStack.events).toContainEqual({
      type: 'cardStacked',
      playerId: 'p2',
      card: redD2,
      count: 4,
      topKind: 'draw2',
    });
    const firstStackedEvent = firstStack.events.find((event) => event.type === 'cardStacked');
    expect(firstStackedEvent?.type).toBe('cardStacked');
    if (firstStackedEvent?.type === 'cardStacked') {
      expect(firstStackedEvent.card).not.toBe(
        firstStack.state.discardPile[firstStack.state.discardPile.length - 1],
      );
    }

    const secondStack = reduce(firstStack.state, 'p3', {
      type: 'playCard',
      cardId: greenD2.id,
    });
    expect(secondStack.ok).toBe(true);
    if (!secondStack.ok) return;
    const pendingState = secondStack.state;
    const pending = penaltyPending(pendingState);
    expect(pending).toEqual({
      kind: 'penalty',
      responderId: 'p4',
      count: 6,
      topKind: 'draw2',
    });
    expect('challenge' in pending).toBe(false);
    expect(pendingState.activeColor).toBe('green');
    expect(pendingState.currentPlayerId).toBe('p4');
    expect(pendingState.lastActorId).toBe('p3');
    expect(pendingState.players[3].hand).toHaveLength(1);
    expect(pendingState.players[3].hand.map((c) => c.id)).toEqual([yellow1.id]);
    expect(pendingState.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(secondStack.events).toContainEqual({
      type: 'cardStacked',
      playerId: 'p3',
      card: greenD2,
      count: 6,
      topKind: 'draw2',
    });
    expect(secondStack.events).toContainEqual({
      type: 'penaltyCreated',
      responderId: 'p4',
      count: 6,
      topKind: 'draw2',
      challengeable: false,
    });
    expect(secondStack.events).toContainEqual({
      type: 'turnChanged',
      currentPlayerId: 'p4',
    });
    expect(
      secondStack.events.some(
        (event) => event.type === 'cardsDrawn' || event.type === 'penaltyAccepted',
      ),
    ).toBe(false);

    const accepted = reduce(pendingState, 'p4', { type: 'acceptPenalty' });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    const next = accepted.state;
    expect(next.pending).toBeNull();
    expect(next.activeColor).toBe('green');
    expect(next.currentPlayerId).toBe('p1');
    expect(next.lastActorId).toBe('p3');
    expect(next.drawPile).toEqual([]);
    expect(next.players[3].hand).toHaveLength(7);
    expect(next.players[3].hand.map((c) => c.id)).toEqual([
      yellow1.id,
      ...draws.map((c) => c.id),
    ]);
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(accepted.events).toContainEqual({
      type: 'cardsDrawn',
      playerId: 'p4',
      cards: draws,
    });
    expect(accepted.events).toContainEqual({
      type: 'penaltyAccepted',
      playerId: 'p4',
      count: 6,
    });
    expect(accepted.events).toContainEqual({
      type: 'turnChanged',
      currentPlayerId: 'p1',
    });
    expect(state).toEqual(snapshot);
  });

  it('creates a pending draw two lead when the responder has no stack option', () => {
    const blueD2 = card('blue', 'draw2');
    const blue9 = card('blue', 'number', 9);
    const yellow1 = card('yellow', 'number', 1);
    const draws = numberedDraws(2);
    const state = makeTable({
      hands: {
        p1: [blueD2, blue9],
        p2: [yellow1],
        p3: [card('green', 'number', 2)],
        p4: [card('red', 'number', 5)],
      },
      top: card('blue', 'number', 7),
      drawPile: pileTopFirst(...draws),
      config: { stackDraw2: true },
    });
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', { type: 'playCard', cardId: blueD2.id });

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
    expect(
      result.events.some(
        (event) => event.type === 'cardsDrawn' || event.type === 'penaltyAccepted',
      ),
    ).toBe(false);

    const accepted = reduce(pendingState, 'p2', { type: 'acceptPenalty' });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    const next = accepted.state;
    expect(next.pending).toBeNull();
    expect(next.players[1].hand).toHaveLength(3);
    expect(next.players[1].hand.map((c) => c.id)).toEqual([
      yellow1.id,
      ...draws.map((c) => c.id),
    ]);
    expect(next.currentPlayerId).toBe('p3');
    expect(next.activeColor).toBe('blue');
    expect(next.drawPile).toEqual([]);
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(accepted.events).toContainEqual({
      type: 'cardsDrawn',
      playerId: 'p2',
      cards: draws,
    });
    expect(accepted.events).toContainEqual({
      type: 'penaltyAccepted',
      playerId: 'p2',
      count: 2,
    });
    expect(accepted.events).toContainEqual({ type: 'turnChanged', currentPlayerId: 'p3' });
    expect(state).toEqual(snapshot);
  });

  it('lets a responder with a stackable card accept the penalty voluntarily', () => {
    const blueD2 = card('blue', 'draw2');
    const blue9 = card('blue', 'number', 9);
    const redD2 = card('red', 'draw2');
    const draws = numberedDraws(2);
    const state = makeTable({
      hands: {
        p1: [blueD2, blue9],
        p2: [redD2],
        p3: [card('green', 'number', 2)],
        p4: [card('red', 'number', 5)],
      },
      top: card('blue', 'number', 7),
      drawPile: pileTopFirst(...draws),
      config: { stackDraw2: true },
    });

    const lead = reduce(state, 'p1', { type: 'playCard', cardId: blueD2.id });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;
    expect(lead.state.pending).toEqual({
      kind: 'penalty',
      responderId: 'p2',
      count: 2,
      topKind: 'draw2',
    });
    expect(lead.state.currentPlayerId).toBe('p2');

    const result = reduce(lead.state, 'p2', { type: 'acceptPenalty' });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;
    expect(next.pending).toBeNull();
    expect(next.players[1].hand).toHaveLength(3);
    expect(next.players[1].hand.map((c) => c.id)).toEqual([
      redD2.id,
      ...draws.map((c) => c.id),
    ]);
    expect(next.currentPlayerId).toBe('p3');
    expect(next.activeColor).toBe('blue');
    expect(result.events).toContainEqual({
      type: 'penaltyAccepted',
      playerId: 'p2',
      count: 2,
    });
  });

  it('stacks wild fours with challenge on and removes the challenge after a stack', () => {
    const w4a = card(null, 'wild4');
    const w4b = card(null, 'wild4');
    const w4c = card(null, 'wild4');
    const blue2 = card('blue', 'number', 2);
    const red1 = card('red', 'number', 1);
    const yellow1 = card('yellow', 'number', 1);
    const green8 = card('green', 'number', 8);
    const draws = numberedDraws(12);
    const state = makeTable({
      hands: {
        p1: [w4a, blue2],
        p2: [w4b, red1],
        p3: [w4c, yellow1],
        p4: [green8],
      },
      top: card('blue', 'number', 7),
      drawPile: pileTopFirst(...draws),
      config: { stackDraw4: true },
    });
    const snapshot = structuredClone(state);

    const lead = reduce(state, 'p1', {
      type: 'playCard',
      cardId: w4a.id,
      chosenColor: 'red',
    });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;
    expect(lead.state.pending).toEqual({
      kind: 'penalty',
      responderId: 'p2',
      count: 4,
      topKind: 'wild4',
      challenge: { sourceId: 'p1', guilty: true },
    });
    expect(lead.state.activeColor).toBe('red');
    expect(lead.state.currentPlayerId).toBe('p2');

    const secondStack = reduce(lead.state, 'p2', {
      type: 'playCard',
      cardId: w4b.id,
      chosenColor: 'green',
    });
    expect(secondStack.ok).toBe(true);
    if (!secondStack.ok) return;
    const secondPending = penaltyPending(secondStack.state);
    expect(secondPending).toEqual({
      kind: 'penalty',
      responderId: 'p3',
      count: 8,
      topKind: 'wild4',
    });
    expect((secondPending as { challenge?: unknown }).challenge).toBeUndefined();
    expect('challenge' in secondPending).toBe(false);
    expect(secondStack.state.activeColor).toBe('green');
    expect(secondStack.state.currentPlayerId).toBe('p3');
    expect(secondStack.events).toContainEqual({
      type: 'cardStacked',
      playerId: 'p2',
      card: w4b,
      count: 8,
      topKind: 'wild4',
      chosenColor: 'green',
    });

    const challengeAttempt = reduce(secondStack.state, 'p3', { type: 'challengeWild4' });
    expect(challengeAttempt.ok).toBe(false);
    if (!challengeAttempt.ok) expect(challengeAttempt.error.code).toBe('not_pending');

    const thirdStack = reduce(secondStack.state, 'p3', {
      type: 'playCard',
      cardId: w4c.id,
      chosenColor: 'blue',
    });
    expect(thirdStack.ok).toBe(true);
    if (!thirdStack.ok) return;
    const pendingState = thirdStack.state;
    expect(penaltyPending(pendingState)).toEqual({
      kind: 'penalty',
      responderId: 'p4',
      count: 12,
      topKind: 'wild4',
    });
    expect(pendingState.currentPlayerId).toBe('p4');
    expect(pendingState.activeColor).toBe('blue');
    expect(pendingState.players[3].hand).toHaveLength(1);
    expect(pendingState.players[3].hand.map((c) => c.id)).toEqual([green8.id]);
    expect(thirdStack.events).toContainEqual({
      type: 'cardStacked',
      playerId: 'p3',
      card: w4c,
      count: 12,
      topKind: 'wild4',
      chosenColor: 'blue',
    });
    expect(thirdStack.events).toContainEqual({
      type: 'penaltyCreated',
      responderId: 'p4',
      count: 12,
      topKind: 'wild4',
      challengeable: false,
    });
    expect(thirdStack.events).toContainEqual({
      type: 'turnChanged',
      currentPlayerId: 'p4',
    });

    const accepted = reduce(pendingState, 'p4', { type: 'acceptPenalty' });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    const next = accepted.state;
    expect(next.pending).toBeNull();
    expect(next.players[3].hand).toHaveLength(13);
    expect(next.currentPlayerId).toBe('p1');
    expect(next.activeColor).toBe('blue');
    expect(next.drawPile).toEqual([]);
    expect(accepted.events).toContainEqual({
      type: 'penaltyAccepted',
      playerId: 'p4',
      count: 12,
    });
    expect(state).toEqual(snapshot);
  });

  it('creates a pending penalty after a wild four stack when the next responder has no wild four', () => {
    const w4a = card(null, 'wild4');
    const w4b = card(null, 'wild4');
    const blue2 = card('blue', 'number', 2);
    const red1 = card('red', 'number', 1);
    const yellow1 = card('yellow', 'number', 1);
    const green8 = card('green', 'number', 8);
    const draws = numberedDraws(8);
    const state = makeTable({
      hands: {
        p1: [w4a, blue2],
        p2: [w4b, red1],
        p3: [yellow1],
        p4: [green8],
      },
      top: card('blue', 'number', 7),
      drawPile: pileTopFirst(...draws),
      config: { stackDraw4: true },
    });

    const lead = reduce(state, 'p1', {
      type: 'playCard',
      cardId: w4a.id,
      chosenColor: 'red',
    });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;

    const result = reduce(lead.state, 'p2', {
      type: 'playCard',
      cardId: w4b.id,
      chosenColor: 'green',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const pendingState = result.state;
    expect(pendingState.pending).toEqual({
      kind: 'penalty',
      responderId: 'p3',
      count: 8,
      topKind: 'wild4',
    });
    expect(pendingState.currentPlayerId).toBe('p3');
    expect(pendingState.players[2].hand.map((c) => c.id)).toEqual([yellow1.id]);
    expect(result.events).toContainEqual({
      type: 'cardStacked',
      playerId: 'p2',
      card: w4b,
      count: 8,
      topKind: 'wild4',
      chosenColor: 'green',
    });
    expect(result.events).toContainEqual({
      type: 'penaltyCreated',
      responderId: 'p3',
      count: 8,
      topKind: 'wild4',
      challengeable: false,
    });
    expect(
      result.events.some(
        (event) => event.type === 'cardsDrawn' || event.type === 'penaltyAccepted',
      ),
    ).toBe(false);

    const accepted = reduce(pendingState, 'p3', { type: 'acceptPenalty' });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    const next = accepted.state;
    expect(next.pending).toBeNull();
    expect(next.players[2].hand).toHaveLength(9);
    expect(next.currentPlayerId).toBe('p4');
    expect(next.activeColor).toBe('green');
    expect(next.drawPile).toEqual([]);
    expect(accepted.events).toContainEqual({
      type: 'penaltyAccepted',
      playerId: 'p3',
      count: 8,
    });
  });

  it('stacks a wild four on a draw two when only stackDraw4OnDraw2 is enabled', () => {
    const blueD2 = card('blue', 'draw2');
    const blue9 = card('blue', 'number', 9);
    const w4 = card(null, 'wild4');
    const red1 = card('red', 'number', 1);
    const green5 = card('green', 'number', 5);
    const yellow8 = card('yellow', 'number', 8);
    const draws = numberedDraws(6);
    const state = makeTable({
      hands: {
        p1: [blueD2, blue9],
        p2: [w4, red1],
        p3: [green5],
        p4: [yellow8],
      },
      top: card('blue', 'number', 7),
      drawPile: pileTopFirst(...draws),
      config: { stackDraw4OnDraw2: true },
    });

    const lead = reduce(state, 'p1', { type: 'playCard', cardId: blueD2.id });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;
    expect(lead.state.pending).toEqual({
      kind: 'penalty',
      responderId: 'p2',
      count: 2,
      topKind: 'draw2',
    });
    expect(lead.state.currentPlayerId).toBe('p2');

    const stack = reduce(lead.state, 'p2', {
      type: 'playCard',
      cardId: w4.id,
      chosenColor: 'red',
    });

    expect(stack.ok).toBe(true);
    if (!stack.ok) return;
    const pendingState = stack.state;
    expect(pendingState.pending).toEqual({
      kind: 'penalty',
      responderId: 'p3',
      count: 6,
      topKind: 'wild4',
    });
    expect(pendingState.currentPlayerId).toBe('p3');
    expect(pendingState.activeColor).toBe('red');
    expect(pendingState.players[1].hand).toHaveLength(1);
    expect(pendingState.players[2].hand).toHaveLength(1);
    expect(stack.events).toContainEqual({
      type: 'cardStacked',
      playerId: 'p2',
      card: w4,
      count: 6,
      topKind: 'wild4',
      chosenColor: 'red',
    });
    expect(stack.events).toContainEqual({
      type: 'penaltyCreated',
      responderId: 'p3',
      count: 6,
      topKind: 'wild4',
      challengeable: false,
    });

    const accepted = reduce(pendingState, 'p3', { type: 'acceptPenalty' });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    const next = accepted.state;
    expect(next.pending).toBeNull();
    expect(next.activeColor).toBe('red');
    expect(next.players[1].hand).toHaveLength(1);
    expect(next.players[2].hand).toHaveLength(7);
    expect(next.currentPlayerId).toBe('p4');
    expect(next.drawPile).toEqual([]);
    expect(accepted.events).toContainEqual({
      type: 'penaltyAccepted',
      playerId: 'p3',
      count: 6,
    });
  });

  it('creates a pending draw two lead when the responder only holds a draw two but stackDraw2 is off', () => {
    const blueD2 = card('blue', 'draw2');
    const blue9 = card('blue', 'number', 9);
    const redD2 = card('red', 'draw2');
    const red1 = card('red', 'number', 1);
    const draws = numberedDraws(2);
    const state = makeTable({
      hands: {
        p1: [blueD2, blue9],
        p2: [redD2, red1],
        p3: [card('green', 'number', 5)],
        p4: [card('yellow', 'number', 8)],
      },
      top: card('blue', 'number', 7),
      drawPile: pileTopFirst(...draws),
      config: { stackDraw4OnDraw2: true },
    });

    const result = reduce(state, 'p1', { type: 'playCard', cardId: blueD2.id });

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
    expect(pendingState.players[1].hand).toHaveLength(2);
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
    const next = accepted.state;
    expect(next.pending).toBeNull();
    expect(next.players[1].hand).toHaveLength(4);
    expect(next.currentPlayerId).toBe('p3');
    expect(next.activeColor).toBe('blue');
    expect(accepted.events).toContainEqual({
      type: 'penaltyAccepted',
      playerId: 'p2',
      count: 2,
    });
  });

  it('stacks a draw two on a wild four when only stackDraw2OnDraw4 is enabled and challenge is off', () => {
    const w4 = card(null, 'wild4');
    const red2 = card('red', 'number', 2);
    const greenD2 = card('green', 'draw2');
    const red1 = card('red', 'number', 1);
    const yellow3 = card('yellow', 'number', 3);
    const blue4 = card('blue', 'number', 4);
    const draws = numberedDraws(6);
    const state = makeTable({
      hands: {
        p1: [w4, red2],
        p2: [greenD2, red1],
        p3: [yellow3],
        p4: [blue4],
      },
      top: card('blue', 'number', 7),
      drawPile: pileTopFirst(...draws),
      config: { stackDraw2OnDraw4: true, challengeWild4: false },
    });

    const lead = reduce(state, 'p1', {
      type: 'playCard',
      cardId: w4.id,
      chosenColor: 'yellow',
    });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;
    expect(lead.state.pending).toEqual({
      kind: 'penalty',
      responderId: 'p2',
      count: 4,
      topKind: 'wild4',
    });

    const stack = reduce(lead.state, 'p2', {
      type: 'playCard',
      cardId: greenD2.id,
    });

    expect(stack.ok).toBe(true);
    if (!stack.ok) return;
    const pendingState = stack.state;
    expect(pendingState.pending).toEqual({
      kind: 'penalty',
      responderId: 'p3',
      count: 6,
      topKind: 'draw2',
    });
    expect(pendingState.activeColor).toBe('green');
    expect(pendingState.players[2].hand).toHaveLength(1);
    expect(pendingState.currentPlayerId).toBe('p3');
    expect(stack.events).toContainEqual({
      type: 'cardStacked',
      playerId: 'p2',
      card: greenD2,
      count: 6,
      topKind: 'draw2',
    });
    expect(stack.events).toContainEqual({
      type: 'penaltyCreated',
      responderId: 'p3',
      count: 6,
      topKind: 'draw2',
      challengeable: false,
    });

    const accepted = reduce(pendingState, 'p3', { type: 'acceptPenalty' });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    const next = accepted.state;
    expect(next.activeColor).toBe('green');
    expect(next.players[2].hand).toHaveLength(7);
    expect(next.currentPlayerId).toBe('p4');
    expect(next.pending).toBeNull();
    expect(accepted.events).toContainEqual({
      type: 'penaltyAccepted',
      playerId: 'p3',
      count: 6,
    });
  });

  it('accumulates all four stack switches into one pending penalty', () => {
    const blueD2 = card('blue', 'draw2');
    const blue9 = card('blue', 'number', 9);
    const w4b = card(null, 'wild4');
    const red1 = card('red', 'number', 1);
    const w4c = card(null, 'wild4');
    const yellow1 = card('yellow', 'number', 1);
    const greenD2 = card('green', 'draw2');
    const yellow2 = card('yellow', 'number', 2);
    const draws = numberedDraws(12);
    const state = makeTable({
      hands: {
        p1: [blueD2, blue9],
        p2: [w4b, red1],
        p3: [w4c, yellow1],
        p4: [greenD2, yellow2],
      },
      top: card('blue', 'number', 7),
      drawPile: pileTopFirst(...draws),
      config: {
        stackDraw2: true,
        stackDraw4: true,
        stackDraw4OnDraw2: true,
        stackDraw2OnDraw4: true,
      },
    });

    const lead = reduce(state, 'p1', { type: 'playCard', cardId: blueD2.id });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;
    expect(lead.state.pending).toEqual({
      kind: 'penalty',
      responderId: 'p2',
      count: 2,
      topKind: 'draw2',
    });

    const step2 = reduce(lead.state, 'p2', {
      type: 'playCard',
      cardId: w4b.id,
      chosenColor: 'red',
    });
    expect(step2.ok).toBe(true);
    if (!step2.ok) return;
    expect(step2.state.pending).toEqual({
      kind: 'penalty',
      responderId: 'p3',
      count: 6,
      topKind: 'wild4',
    });

    const step3 = reduce(step2.state, 'p3', {
      type: 'playCard',
      cardId: w4c.id,
      chosenColor: 'yellow',
    });
    expect(step3.ok).toBe(true);
    if (!step3.ok) return;
    expect(step3.state.pending).toEqual({
      kind: 'penalty',
      responderId: 'p4',
      count: 10,
      topKind: 'wild4',
    });

    const result = reduce(step3.state, 'p4', {
      type: 'playCard',
      cardId: greenD2.id,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const pendingState = result.state;
    expect(pendingState.pending).toEqual({
      kind: 'penalty',
      responderId: 'p1',
      count: 12,
      topKind: 'draw2',
    });
    expect(pendingState.currentPlayerId).toBe('p1');
    expect(pendingState.activeColor).toBe('green');
    expect(pendingState.players[0].hand.map((c) => c.id)).toEqual([blue9.id]);
    expect(result.events).toContainEqual({
      type: 'cardStacked',
      playerId: 'p4',
      card: greenD2,
      count: 12,
      topKind: 'draw2',
    });
    expect(result.events).toContainEqual({
      type: 'penaltyCreated',
      responderId: 'p1',
      count: 12,
      topKind: 'draw2',
      challengeable: false,
    });

    const accepted = reduce(pendingState, 'p1', { type: 'acceptPenalty' });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    const next = accepted.state;
    expect(next.pending).toBeNull();
    expect(next.players[0].hand).toHaveLength(13);
    expect(next.activeColor).toBe('green');
    expect(next.currentPlayerId).toBe('p2');
    expect(next.drawPile).toEqual([]);
    expect(accepted.events).toContainEqual({
      type: 'penaltyAccepted',
      playerId: 'p1',
      count: 12,
    });
  });

  it('requires a chosen color when stacking a wild four', () => {
    const w4a = card(null, 'wild4');
    const w4b = card(null, 'wild4');
    const blue2 = card('blue', 'number', 2);
    const red1 = card('red', 'number', 1);
    const state = makeTable({
      hands: {
        p1: [w4a, blue2],
        p2: [w4b, red1],
        p3: [card('yellow', 'number', 3)],
        p4: [card('green', 'number', 4)],
      },
      top: card('blue', 'number', 7),
      config: { stackDraw4: true },
    });
    const lead = reduce(state, 'p1', {
      type: 'playCard',
      cardId: w4a.id,
      chosenColor: 'red',
    });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;
    const pendingState = lead.state;
    const snapshot = structuredClone(pendingState);

    const result = reduce(pendingState, 'p2', { type: 'playCard', cardId: w4b.id });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('color_required');
    expect(pendingState).toEqual(snapshot);
  });

  it('ends the round when a stack play empties the stacker hand', () => {
    const blueD2 = card('blue', 'draw2');
    const blue9 = card('blue', 'number', 9);
    const greenD2 = card('green', 'draw2');
    const red5 = card('red', 'number', 5);
    const yellow1 = card('yellow', 'number', 1);
    const draws = [1, 2, 3, 4].map((value) => card('red', 'number', value));
    const state = makeTable({
      hands: {
        p1: [blueD2, blue9],
        p2: [greenD2],
        p3: [red5],
        p4: [yellow1],
      },
      top: card('blue', 'number', 7),
      drawPile: pileTopFirst(...draws),
      config: { stackDraw2: true },
    });
    const snapshot = structuredClone(state);

    const lead = reduce(state, 'p1', { type: 'playCard', cardId: blueD2.id });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;
    expect(lead.state.pending).toEqual({
      kind: 'penalty',
      responderId: 'p2',
      count: 2,
      topKind: 'draw2',
    });

    const result = reduce(lead.state, 'p2', { type: 'playCard', cardId: greenD2.id });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;
    expect(next.phase).toBe('matchOver');
    expect(next.pending).toBeNull();
    expect(next.roundResult).toEqual({
      round: 1,
      winnerId: 'p2',
      roundPoints: 25,
      scores: { p1: 0, p2: 25, p3: 0, p4: 0 },
      hands: {
        p1: [blue9],
        p2: [],
        p3: [red5, ...draws],
        p4: [yellow1],
      },
      matchWinnerId: 'p2',
    });
    expect(next.roundResult?.hands.p3).toHaveLength(5);
    expect(next.players[2].hand).toHaveLength(5);
    expect(result.events).toContainEqual({
      type: 'cardStacked',
      playerId: 'p2',
      card: greenD2,
      count: 4,
      topKind: 'draw2',
    });
    expect(result.events).toContainEqual({
      type: 'roundEnded',
      result: next.roundResult,
    });
    expect(state).toEqual(snapshot);
  });

  it('exposes stackable cards only to the penalty responder', () => {
    const blueD2 = card('blue', 'draw2');
    const blue9 = card('blue', 'number', 9);
    const redD2 = card('red', 'draw2');
    const w4 = card(null, 'wild4');
    const red1 = card('red', 'number', 1);
    const state = makeTable({
      hands: {
        p1: [blueD2, blue9],
        p2: [redD2, w4, red1],
        p3: [card('yellow', 'number', 1)],
        p4: [card('green', 'number', 2)],
      },
      top: card('blue', 'number', 7),
      config: { stackDraw2: true, stackDraw4OnDraw2: true },
    });

    const result = reduce(state, 'p1', { type: 'playCard', cardId: blueD2.id });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const expected = [redD2.id, w4.id].sort();
    expect([...stackableCardIds(result.state, 'p2')].sort()).toEqual(expected);
    expect([...playableCardIds(result.state, 'p2')].sort()).toEqual(expected);
    expect(stackableCardIds(result.state, 'p3')).toEqual([]);
    expect(playableCardIds(result.state, 'p3')).toEqual([]);
    expect(stackableCardIds(result.state, 'p1')).toEqual([]);
    expect(playableCardIds(result.state, 'p1')).toEqual([]);
  });
});

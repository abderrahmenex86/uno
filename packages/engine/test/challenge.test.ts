import { describe, expect, it } from 'vitest';
import { playableCardIds, reduce } from '../src/index';
import type { Card } from '../src/index';
import { card, makeTable } from './helpers';

// takeCards draws from the end of drawPile; callers list cards top-first.
function pileTopFirst(...cards: Card[]): Card[] {
  return [...cards].reverse();
}

function numberedDraws(count: number): Card[] {
  return Array.from({ length: count }, (_, index) => card('green', 'number', index + 1));
}

function wild4LeadTable(drawPile: Card[], p1Extra: Card = card('blue', 'number', 3)) {
  const wild4 = card(null, 'wild4');
  const blue7 = card('blue', 'number', 7);
  const red1 = card('red', 'number', 1);
  const red2 = card('red', 'number', 2);
  const state = makeTable({
    hands: { p1: [wild4, p1Extra], p2: [red1], p3: [red2] },
    top: blue7,
    drawPile,
  });
  return { state, wild4, p1Extra, blue7, red1, red2 };
}

describe('Wild Draw Four challenge (enabled)', () => {
  it('always allows a wild4 lead and creates a challengeable penalty pending', () => {
    const draws = numberedDraws(4);
    const { state, wild4, p1Extra } = wild4LeadTable(draws);
    const snapshot = structuredClone(state);

    expect(playableCardIds(state, 'p1')).toContain(wild4.id);

    const missingColor = reduce(state, 'p1', { type: 'playCard', cardId: wild4.id });
    expect(missingColor.ok).toBe(false);
    if (!missingColor.ok) expect(missingColor.error.code).toBe('color_required');
    expect(state).toEqual(snapshot);

    const result = reduce(state, 'p1', {
      type: 'playCard',
      cardId: wild4.id,
      chosenColor: 'red',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;
    expect(next.pending).toEqual({
      kind: 'penalty',
      responderId: 'p2',
      count: 4,
      topKind: 'wild4',
      challenge: { sourceId: 'p1', guilty: true },
    });
    expect(next.currentPlayerId).toBe('p2');
    expect(next.activeColor).toBe('red');
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(next.players[0].hand.map((c) => c.id)).toEqual([p1Extra.id]);
    expect(next.discardPile[next.discardPile.length - 1].id).toBe(wild4.id);
    expect(result.events).toContainEqual({
      type: 'cardPlayed',
      playerId: 'p1',
      card: wild4,
      chosenColor: 'red',
    });
    expect(result.events).toContainEqual({
      type: 'penaltyCreated',
      responderId: 'p2',
      count: 4,
      topKind: 'wild4',
      challengeable: true,
    });
    expect(result.events).toContainEqual({ type: 'turnChanged', currentPlayerId: 'p2' });
    expect(state).toEqual(snapshot);
  });

  it('lets the responder accept the penalty and skips them', () => {
    const draws = numberedDraws(4);
    const { state, wild4, red1 } = wild4LeadTable(pileTopFirst(...draws));
    const lead = reduce(state, 'p1', {
      type: 'playCard',
      cardId: wild4.id,
      chosenColor: 'red',
    });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;
    const pendingState = lead.state;
    const snapshot = structuredClone(pendingState);

    const result = reduce(pendingState, 'p2', { type: 'acceptPenalty' });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;
    expect(next.players[1].hand.map((c) => c.id)).toEqual([
      red1.id,
      ...draws.map((c) => c.id),
    ]);
    expect(next.players[1].hand).toHaveLength(5);
    expect(next.pending).toBeNull();
    expect(next.currentPlayerId).toBe('p3');
    expect(next.activeColor).toBe('red');
    expect(next.discardPile[next.discardPile.length - 1].id).toBe(wild4.id);
    expect(next.drawPile).toEqual([]);
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(result.events).toEqual([
      { type: 'cardsDrawn', playerId: 'p2', cards: draws },
      { type: 'penaltyAccepted', playerId: 'p2', count: 4 },
      { type: 'turnChanged', currentPlayerId: 'p3' },
    ]);
    const drawn = result.events[0];
    expect(drawn.type).toBe('cardsDrawn');
    if (drawn.type === 'cardsDrawn') {
      expect(drawn.cards[0]).not.toBe(next.players[1].hand[1]);
    }
    expect(pendingState).toEqual(snapshot);
  });

  it('makes a guilty +4 player draw four and leaves the challenger in control', () => {
    const draws = numberedDraws(4);
    const { state, wild4, p1Extra, red1 } = wild4LeadTable(pileTopFirst(...draws));
    const lead = reduce(state, 'p1', {
      type: 'playCard',
      cardId: wild4.id,
      chosenColor: 'green',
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
    const pendingState = lead.state;
    const snapshot = structuredClone(pendingState);

    const result = reduce(pendingState, 'p2', { type: 'challengeWild4' });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;
    expect(next.players[0].hand).toHaveLength(5);
    expect(next.players[0].hand.map((c) => c.id)).toEqual([
      p1Extra.id,
      ...draws.map((c) => c.id),
    ]);
    expect(next.players[1].hand.map((c) => c.id)).toEqual([red1.id]);
    expect(next.currentPlayerId).toBe('p2');
    expect(next.pending).toBeNull();
    expect(next.activeColor).toBe('green');
    expect(next.drawPile).toEqual([]);
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(result.events).toEqual([
      { type: 'cardsDrawn', playerId: 'p1', cards: draws },
      {
        type: 'challengeResolved',
        challengerId: 'p2',
        sourceId: 'p1',
        guilty: true,
        drawn: 4,
      },
      { type: 'turnChanged', currentPlayerId: 'p2' },
    ]);
    const resolved = result.events[1];
    expect(resolved.type).toBe('challengeResolved');
    expect(resolved).not.toHaveProperty('revealedHand');
    expect(pendingState).toEqual(snapshot);
  });

  it('makes an innocent challenger draw six and lose their turn', () => {
    const draws = numberedDraws(6);
    const p1Extra = card('red', 'number', 2);
    const { state, wild4, red1 } = wild4LeadTable(pileTopFirst(...draws), p1Extra);
    const lead = reduce(state, 'p1', {
      type: 'playCard',
      cardId: wild4.id,
      chosenColor: 'yellow',
    });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;
    expect(lead.state.pending).toEqual({
      kind: 'penalty',
      responderId: 'p2',
      count: 4,
      topKind: 'wild4',
      challenge: { sourceId: 'p1', guilty: false },
    });
    const pendingState = lead.state;
    const snapshot = structuredClone(pendingState);

    const result = reduce(pendingState, 'p2', { type: 'challengeWild4' });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;
    expect(next.players[1].hand.map((c) => c.id)).toEqual([
      red1.id,
      ...draws.map((c) => c.id),
    ]);
    expect(next.players[1].hand).toHaveLength(7);
    expect(next.players[0].hand.map((c) => c.id)).toEqual([p1Extra.id]);
    expect(next.players[0].hand).toHaveLength(1);
    expect(next.currentPlayerId).toBe('p3');
    expect(next.pending).toBeNull();
    expect(next.activeColor).toBe('yellow');
    expect(next.drawPile).toEqual([]);
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(result.events).toEqual([
      { type: 'cardsDrawn', playerId: 'p2', cards: draws },
      {
        type: 'challengeResolved',
        challengerId: 'p2',
        sourceId: 'p1',
        guilty: false,
        drawn: 6,
      },
      { type: 'turnChanged', currentPlayerId: 'p3' },
    ]);
    expect(result.events[1]).not.toHaveProperty('revealedHand');
    expect(pendingState).toEqual(snapshot);
  });

  it('ends the match with a bonus draw and no challenge when +4 is the last card', () => {
    const wild4 = card(null, 'wild4');
    const blue9 = card('blue', 'number', 9);
    const draws = [1, 2, 3, 4].map((value) => card('green', 'number', value));
    const state = makeTable({
      hands: { p1: [wild4], p2: [blue9] },
      top: card('blue', 'number', 7),
      drawPile: pileTopFirst(...draws),
    });
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', {
      type: 'playCard',
      cardId: wild4.id,
      chosenColor: 'green',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;
    expect(next.phase).toBe('matchOver');
    expect(next.pending).toBeNull();
    expect(next.players[1].hand).toHaveLength(5);
    expect(next.players[1].hand.map((c) => c.id)).toEqual([
      blue9.id,
      ...draws.map((c) => c.id),
    ]);
    expect(next.activeColor).toBe('green');
    expect(next.roundResult?.winnerId).toBe('p1');
    expect(next.roundResult?.roundPoints).toBe(19);
    expect(result.events.some((event) => event.type === 'penaltyCreated')).toBe(false);
    expect(state).toEqual(snapshot);
  });

  it('rejects penalty responses without a matching pending or from the wrong player', () => {
    const noPending = makeTable({
      hands: {
        p1: [card('blue', 'number', 2)],
        p2: [card('red', 'number', 1)],
      },
      top: card('blue', 'number', 7),
    });
    const noPendingSnapshot = structuredClone(noPending);

    for (const action of [
      { type: 'acceptPenalty' as const },
      { type: 'challengeWild4' as const },
    ]) {
      for (const actorId of ['p1', 'p2']) {
        const result = reduce(noPending, actorId, action);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.code).toBe('not_pending');
      }
      expect(noPending).toEqual(noPendingSnapshot);
    }

    const { state, wild4 } = wild4LeadTable(numberedDraws(4));
    const lead = reduce(state, 'p1', {
      type: 'playCard',
      cardId: wild4.id,
      chosenColor: 'red',
    });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;
    const pendingState = lead.state;
    const snapshot = structuredClone(pendingState);

    for (const action of [
      { type: 'acceptPenalty' as const },
      { type: 'challengeWild4' as const },
    ]) {
      for (const actorId of ['p3', 'p1']) {
        const result = reduce(pendingState, actorId, action);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.code).toBe('not_your_turn');
      }
    }
    expect(pendingState).toEqual(snapshot);

    const chooseColorPending = makeTable({
      hands: {
        p1: [card('blue', 'number', 2)],
        p2: [card('red', 'number', 1)],
      },
      top: card(null, 'wild'),
      activeColor: null,
      pending: { kind: 'chooseColor', playerId: 'p1' },
    });
    for (const action of [
      { type: 'acceptPenalty' as const },
      { type: 'challengeWild4' as const },
    ]) {
      const result = reduce(chooseColorPending, 'p1', action);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('not_pending');
    }

    const nonChallengeablePending = makeTable({
      hands: {
        p1: [card('blue', 'number', 2)],
        p2: [card('red', 'number', 1)],
      },
      top: card('blue', 'draw2'),
      currentPlayerId: 'p2',
      pending: { kind: 'penalty', responderId: 'p2', count: 2, topKind: 'draw2' },
    });
    const nonChallengeable = reduce(nonChallengeablePending, 'p2', {
      type: 'challengeWild4',
    });
    expect(nonChallengeable.ok).toBe(false);
    if (!nonChallengeable.ok) expect(nonChallengeable.error.code).toBe('not_pending');
  });
});

describe('Wild Draw Four challenge (disabled)', () => {
  it('blocks a +4 play while the actor holds a card printed in the active color', () => {
    const wild4 = card(null, 'wild4');
    const blue2 = card('blue', 'number', 2);
    const state = makeTable({
      hands: { p1: [wild4, blue2], p2: [card('red', 'number', 1)] },
      top: card('blue', 'number', 7),
      config: { challengeWild4: false },
    });
    const snapshot = structuredClone(state);

    expect(playableCardIds(state, 'p1')).not.toContain(wild4.id);
    expect(playableCardIds(state, 'p1')).toEqual([blue2.id]);

    const result = reduce(state, 'p1', {
      type: 'playCard',
      cardId: wild4.id,
      chosenColor: 'red',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('illegal_action');
    expect(state).toEqual(snapshot);
  });

  it('allows a +4 when the companions are off-color, symbol matches, or wild, then accepts the pending', () => {
    const companions: { label: string; make: () => Card }[] = [
      { label: 'off-color number matching symbol', make: () => card('red', 'number', 7) },
      { label: 'off-color action card', make: () => card('red', 'skip') },
      { label: 'wild card', make: () => card(null, 'wild') },
    ];

    for (const { make } of companions) {
      const wild4 = card(null, 'wild4');
      const companion = make();
      const draws = numberedDraws(4);
      const red1 = card('red', 'number', 1);
      const state = makeTable({
        hands: { p1: [wild4, companion], p2: [red1] },
        top: card('blue', 'number', 7),
        drawPile: pileTopFirst(...draws),
        config: { challengeWild4: false },
      });
      const snapshot = structuredClone(state);

      expect(playableCardIds(state, 'p1')).toContain(wild4.id);

      const result = reduce(state, 'p1', {
        type: 'playCard',
        cardId: wild4.id,
        chosenColor: 'red',
      });
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      const pendingState = result.state;
      expect(pendingState.pending).toEqual({
        kind: 'penalty',
        responderId: 'p2',
        count: 4,
        topKind: 'wild4',
      });
      expect(pendingState.currentPlayerId).toBe('p2');
      expect(pendingState.players[1].hand).toHaveLength(1);
      expect(result.events).toContainEqual({
        type: 'penaltyCreated',
        responderId: 'p2',
        count: 4,
        topKind: 'wild4',
        challengeable: false,
      });
      expect(result.events).toContainEqual({
        type: 'turnChanged',
        currentPlayerId: 'p2',
      });

      const accepted = reduce(pendingState, 'p2', { type: 'acceptPenalty' });
      expect(accepted.ok).toBe(true);
      if (!accepted.ok) continue;
      const next = accepted.state;
      expect(next.pending).toBeNull();
      expect(next.players[1].hand).toHaveLength(5);
      expect(next.players[1].hand.map((c) => c.id)).toEqual([
        red1.id,
        ...draws.map((c) => c.id),
      ]);
      expect(next.currentPlayerId).toBe('p1');
      expect(next.activeColor).toBe('red');
      expect(next.players[0].hand.map((c) => c.id)).toEqual([companion.id]);
      expect(next.drawPile).toEqual([]);
      expect(accepted.events).toContainEqual({
        type: 'cardsDrawn',
        playerId: 'p2',
        cards: draws,
      });
      expect(accepted.events).toContainEqual({
        type: 'penaltyAccepted',
        playerId: 'p2',
        count: 4,
      });
      expect(accepted.events).toContainEqual({
        type: 'turnChanged',
        currentPlayerId: 'p1',
      });
      expect(state).toEqual(snapshot);
    }
  });

  it('creates a non-challengeable pending in a three-player game and resolves after acceptance', () => {
    const wild4 = card(null, 'wild4');
    const red2 = card('red', 'number', 2);
    const red1 = card('red', 'number', 1);
    const red4 = card('red', 'number', 4);
    const draws = numberedDraws(4);
    const state = makeTable({
      hands: { p1: [wild4, red2], p2: [red1], p3: [red4] },
      top: card('blue', 'number', 7),
      drawPile: pileTopFirst(...draws),
      config: { challengeWild4: false },
    });
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', {
      type: 'playCard',
      cardId: wild4.id,
      chosenColor: 'yellow',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const pendingState = result.state;
    expect(pendingState.pending).toEqual({
      kind: 'penalty',
      responderId: 'p2',
      count: 4,
      topKind: 'wild4',
    });
    expect(pendingState.currentPlayerId).toBe('p2');
    expect(pendingState.players[1].hand).toHaveLength(1);
    expect(result.events).toContainEqual({
      type: 'penaltyCreated',
      responderId: 'p2',
      count: 4,
      topKind: 'wild4',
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
    expect(next.pending).toBeNull();
    expect(next.players[1].hand).toHaveLength(5);
    expect(next.players[1].hand.map((c) => c.id)).toEqual([
      red1.id,
      ...draws.map((c) => c.id),
    ]);
    expect(next.players[0].hand.map((c) => c.id)).toEqual([red2.id]);
    expect(next.players[2].hand.map((c) => c.id)).toEqual([red4.id]);
    expect(next.currentPlayerId).toBe('p3');
    expect(next.activeColor).toBe('yellow');
    expect(next.drawPile).toEqual([]);
    expect(accepted.events).toContainEqual({
      type: 'cardsDrawn',
      playerId: 'p2',
      cards: draws,
    });
    expect(accepted.events).toContainEqual({
      type: 'penaltyAccepted',
      playerId: 'p2',
      count: 4,
    });
    expect(accepted.events).toContainEqual({
      type: 'turnChanged',
      currentPlayerId: 'p3',
    });
    expect(state).toEqual(snapshot);
  });

  it('uses the challenge-off restriction when checking a drawn Wild Draw Four', () => {
    const wild4 = card(null, 'wild4');
    const blocked = makeTable({
      hands: { p1: [card('blue', 'number', 2)], p2: [card('red', 'number', 1)] },
      top: card('blue', 'number', 7),
      drawPile: pileTopFirst(wild4),
      config: { challengeWild4: false },
    });

    const blockedResult = reduce(blocked, 'p1', { type: 'drawCard' });
    expect(blockedResult.ok).toBe(true);
    if (!blockedResult.ok) return;
    expect(blockedResult.state.players[0].hand).toHaveLength(2);
    expect(blockedResult.state.currentPlayerId).toBe('p2');
    expect(blockedResult.state.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(blockedResult.events).toContainEqual({
      type: 'turnChanged',
      currentPlayerId: 'p2',
    });

    const playableWild4 = card(null, 'wild4');
    const allowed = makeTable({
      hands: { p1: [card('red', 'number', 1)], p2: [card('yellow', 'number', 2)] },
      top: card('blue', 'number', 7),
      drawPile: pileTopFirst(playableWild4),
      config: { challengeWild4: false },
    });
    const allowedResult = reduce(allowed, 'p1', { type: 'drawCard' });
    expect(allowedResult.ok).toBe(true);
    if (!allowedResult.ok) return;
    expect(allowedResult.state.currentPlayerId).toBe('p1');
    expect(allowedResult.state.turn).toEqual({
      hasDrawn: true,
      drawnCardId: playableWild4.id,
    });
    expect(playableCardIds(allowedResult.state, 'p1')).toEqual([playableWild4.id]);

    const enabledWild4 = card(null, 'wild4');
    const challengeEnabled = makeTable({
      hands: { p1: [card('blue', 'number', 2)], p2: [card('yellow', 'number', 2)] },
      top: card('blue', 'number', 7),
      drawPile: pileTopFirst(enabledWild4),
    });
    const enabledResult = reduce(challengeEnabled, 'p1', { type: 'drawCard' });
    expect(enabledResult.ok).toBe(true);
    if (!enabledResult.ok) return;
    expect(enabledResult.state.currentPlayerId).toBe('p1');
    expect(enabledResult.state.turn).toEqual({
      hasDrawn: true,
      drawnCardId: enabledWild4.id,
    });
  });
});

import { describe, expect, it } from 'vitest';
import { playableCardIds, reduce, toPlayerView, toPublicEvents } from '../src/index';
import type { EngineEvent } from '../src/index';
import { card, makeTable } from './helpers';

describe('toPlayerView privacy', () => {
  it('hides opponent hands, draw pile cards, and extra player fields', () => {
    const red7 = card('red', 'number', 7);
    const red2 = card('red', 'number', 2);
    const blue1 = card('blue', 'number', 1);
    const wild4 = card(null, 'wild4');
    const green9 = card('green', 'number', 9);
    const yellow3 = card('yellow', 'number', 3);
    const yellow4 = card('yellow', 'number', 4);
    const top = card('red', 'number', 5);
    const state = makeTable({
      hands: { p1: [red7, red2], p2: [blue1, wild4], p3: [green9] },
      top,
      drawPile: [yellow3, yellow4],
    });
    const snapshot = structuredClone(state);

    const view = toPlayerView(state, 'p1');
    expect(view.you.id).toBe('p1');
    expect(view.you.hand).toEqual([red7, red2]);
    expect(view.topCard).toEqual(top);
    expect(view.drawPileCount).toBe(2);
    expect(view.discardCount).toBe(1);
    expect(view.players.map((player) => player.id)).toEqual(['p1', 'p2', 'p3']);
    expect(Object.keys(view.players[1]).sort()).toEqual([
      'cardCount',
      'id',
      'name',
      'score',
    ]);
    expect('hand' in view.players[1]).toBe(false);

    const json = JSON.stringify(view);
    for (const hiddenId of [blue1.id, wild4.id, green9.id, yellow3.id, yellow4.id]) {
      expect(json).not.toContain(hiddenId);
    }
    if (view.topCard !== null) {
      view.topCard.value = 99;
    }
    expect(state).toEqual(snapshot);
  });

  it('maps pending penalty without leaking guilty or sourceId and returns fresh copies', () => {
    const wild4 = card(null, 'wild4');
    const blue2 = card('blue', 'number', 2);
    const p2Card = card('red', 'number', 1);
    const state = makeTable({
      hands: { p1: [wild4, blue2], p2: [p2Card] },
      top: card('blue', 'number', 5),
    });

    const played = reduce(state, 'p1', {
      type: 'playCard',
      cardId: wild4.id,
      chosenColor: 'red',
    });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    expect(played.state.players[1].hand).toHaveLength(1);

    const view = toPlayerView(played.state, 'p2');
    expect(view.pending).toEqual({
      kind: 'penalty',
      responderId: 'p2',
      count: 4,
      topKind: 'wild4',
      challengeable: true,
      youAreResponder: true,
    });
    const json = JSON.stringify(view);
    expect(json).not.toContain('guilty');
    expect(json).not.toContain('sourceId');

    view.you.hand.push(card('green', 'number', 9));
    expect(played.state.players[1].hand).toHaveLength(1);
  });

  it('maps a pending color choice without leaking extra state', () => {
    const state = makeTable({
      hands: { p1: [card('red', 'number', 7)], p2: [card('blue', 'number', 1)] },
      top: card(null, 'wild'),
      activeColor: null,
      pending: { kind: 'chooseColor', playerId: 'p1' },
    });

    const view = toPlayerView(state, 'p2');
    expect(view.pending).toEqual({ kind: 'chooseColor', playerId: 'p1' });
    expect(view.activeColor).toBeNull();
    expect(view.you.canDraw).toBe(false);
    expect(view.you.canPass).toBe(false);
  });

  it('returns no playable hints during a pending chooseColor until a color is chosen', () => {
    const wild = card(null, 'wild');
    const red2 = card('red', 'number', 2);
    const state = makeTable({
      hands: { p1: [wild, red2], p2: [card('blue', 'number', 1)] },
      top: card(null, 'wild'),
      activeColor: null,
      pending: { kind: 'chooseColor', playerId: 'p1' },
      currentPlayerId: 'p1',
    });
    const snapshot = structuredClone(state);

    expect(playableCardIds(state, 'p1')).toEqual([]);
    const view = toPlayerView(state, 'p1');
    expect(view.you.playableCardIds).toEqual([]);
    expect(view.you.stackableCardIds).toEqual([]);
    expect(view.pending).toEqual({ kind: 'chooseColor', playerId: 'p1' });

    const rejected = reduce(state, 'p1', {
      type: 'playCard',
      cardId: wild.id,
      chosenColor: 'red',
    });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.error.code).toBe('illegal_action');
    expect(state).toEqual(snapshot);

    const chosen = reduce(state, 'p1', { type: 'chooseColor', color: 'red' });
    expect(chosen.ok).toBe(true);
    if (!chosen.ok) return;
    expect(playableCardIds(chosen.state, 'p1')).toEqual([wild.id, red2.id]);
    const after = toPlayerView(chosen.state, 'p1');
    expect(after.you.playableCardIds).toEqual([wild.id, red2.id]);
    expect(after.you.stackableCardIds).toEqual([]);
  });

  it('builds an empty view for an unknown viewer without throwing', () => {
    const state = makeTable({
      hands: {
        p1: [card('red', 'number', 7)],
        p2: [card('blue', 'number', 1)],
        p3: [card('green', 'number', 9)],
      },
      top: card('red', 'number', 5),
    });

    const view = toPlayerView(state, 'ghost');
    expect(view.you.id).toBe('ghost');
    expect(view.you.hand).toEqual([]);
    expect(view.you.playableCardIds).toEqual([]);
    expect(view.you.stackableCardIds).toEqual([]);
    expect(view.you.canDraw).toBe(false);
    expect(view.you.canPass).toBe(false);
    expect(view.you.canArmUno).toBe(false);
    expect(view.you.canCallUnoNow).toBe(false);
    expect(view.you.canCatchUno).toBe(false);
    expect(view.you.canAcceptPenalty).toBe(false);
    expect(view.you.canChallenge).toBe(false);
    expect(view.you.drawnCardId).toBeNull();
    expect(view.players).toHaveLength(3);
    const json = JSON.stringify(view);
    for (const player of state.players) {
      for (const card of player.hand) {
        expect(json).not.toContain(card.id);
      }
    }
  });
});

describe('toPlayerView hints', () => {
  it('computes normal-turn hints for the current player only', () => {
    const red7 = card('red', 'number', 7);
    const red2 = card('red', 'number', 2);
    const state = makeTable({
      hands: { p1: [red7, red2], p2: [card('yellow', 'number', 1)] },
      top: card('red', 'number', 5),
    });

    const p1 = toPlayerView(state, 'p1');
    expect(p1.you.playableCardIds).toEqual([red7.id, red2.id]);
    expect(p1.you.stackableCardIds).toEqual([]);
    expect(p1.you.canDraw).toBe(true);
    expect(p1.you.canPass).toBe(false);
    expect(p1.you.canArmUno).toBe(true);
    expect(p1.you.drawnCardId).toBeNull();

    const p2 = toPlayerView(state, 'p2');
    expect(p2.you.playableCardIds).toEqual([]);
    expect(p2.you.stackableCardIds).toEqual([]);
    expect(p2.you.canDraw).toBe(false);
    expect(p2.you.canPass).toBe(false);
    expect(p2.you.canArmUno).toBe(false);
    expect(p2.you.canCallUnoNow).toBe(false);
    expect(p2.you.canCatchUno).toBe(false);
    expect(p2.you.canAcceptPenalty).toBe(false);
    expect(p2.you.canChallenge).toBe(false);
    expect(p2.you.drawnCardId).toBeNull();
  });

  it('computes post-draw hints from the drawn card', () => {
    const red7 = card('red', 'number', 7);
    const yellow5 = card('yellow', 'number', 5);
    const state = makeTable({
      hands: { p1: [red7], p2: [card('yellow', 'number', 1)] },
      top: card('red', 'number', 5),
      drawPile: [yellow5],
    });

    const drawn = reduce(state, 'p1', { type: 'drawCard' });
    expect(drawn.ok).toBe(true);
    if (!drawn.ok) return;

    const view = toPlayerView(drawn.state, 'p1');
    expect(view.you.canDraw).toBe(false);
    expect(view.you.canPass).toBe(true);
    expect(view.you.canArmUno).toBe(false);
    expect(view.you.drawnCardId).toBe(yellow5.id);
    expect(view.you.playableCardIds).toEqual([yellow5.id]);
  });

  it('computes penalty hints and stackable ids for the responder only', () => {
    const wild4a = card(null, 'wild4');
    const wild4b = card(null, 'wild4');
    const yellow9 = card('yellow', 'number', 9);
    const state = makeTable({
      hands: {
        p1: [wild4a, card('blue', 'number', 2)],
        p2: [wild4b, card('red', 'number', 1)],
        p3: [yellow9],
      },
      top: card('blue', 'number', 7),
      config: { stackDraw4: true },
    });

    const played = reduce(state, 'p1', {
      type: 'playCard',
      cardId: wild4a.id,
      chosenColor: 'red',
    });
    expect(played.ok).toBe(true);
    if (!played.ok) return;

    const p2 = toPlayerView(played.state, 'p2');
    expect(p2.you.canAcceptPenalty).toBe(true);
    expect(p2.you.canChallenge).toBe(true);
    expect(p2.you.canDraw).toBe(false);
    expect(p2.you.canPass).toBe(false);
    expect(p2.you.canArmUno).toBe(false);
    expect(p2.you.stackableCardIds).toEqual([wild4b.id]);
    expect(p2.you.playableCardIds).toEqual([wild4b.id]);
    expect(p2.pending).toEqual({
      kind: 'penalty',
      responderId: 'p2',
      count: 4,
      topKind: 'wild4',
      challengeable: true,
      youAreResponder: true,
    });

    const p3 = toPlayerView(played.state, 'p3');
    expect(p3.you.canAcceptPenalty).toBe(false);
    expect(p3.you.canChallenge).toBe(false);
    expect(p3.pending).toEqual({
      kind: 'penalty',
      responderId: 'p2',
      count: 4,
      topKind: 'wild4',
      challengeable: true,
      youAreResponder: false,
    });
  });

  it('computes UNO and jump-in hints', () => {
    const red9 = card('red', 'number', 9);
    const p2Yellow1 = card('yellow', 'number', 1);
    const p3Red9 = card('red', 'number', 9);
    const state = makeTable({
      hands: {
        p1: [red9, card('green', 'number', 1)],
        p2: [p2Yellow1],
        p3: [p3Red9],
      },
      top: card('blue', 'number', 9),
      drawPile: [card('yellow', 'number', 3), card('yellow', 'number', 4)],
      config: { jumpIn: true },
    });

    const played = reduce(state, 'p1', { type: 'playCard', cardId: red9.id });
    expect(played.ok).toBe(true);
    if (!played.ok) return;

    const p1 = toPlayerView(played.state, 'p1');
    expect(p1.you.canCallUnoNow).toBe(true);
    expect(p1.you.canCatchUno).toBe(false);

    const p2 = toPlayerView(played.state, 'p2');
    expect(p2.you.canCatchUno).toBe(true);
    expect(p2.you.canCallUnoNow).toBe(false);
    expect(p2.jumpInOpen).toBe(true);

    const p3 = toPlayerView(played.state, 'p3');
    expect(p3.you.playableCardIds).toEqual([p3Red9.id]);
    expect(p3.you.canCatchUno).toBe(true);
  });

  it('exposes roundResult only after the round ends and clears hints off-phase', () => {
    const red7 = card('red', 'number', 7);
    const blue9 = card('blue', 'number', 9);
    const wild = card(null, 'wild');
    const state = makeTable({
      hands: { p1: [red7], p2: [blue9, wild] },
      top: card('red', 'number', 5),
    });
    expect(toPlayerView(state, 'p1').roundResult).toBeNull();

    const played = reduce(state, 'p1', { type: 'playCard', cardId: red7.id });
    expect(played.ok).toBe(true);
    if (!played.ok) return;

    const view = toPlayerView(played.state, 'p1');
    expect(view.phase).toBe('matchOver');
    expect(view.roundResult).not.toBeNull();
    expect(view.roundResult?.hands.p2).toHaveLength(2);
    expect(view.roundResult?.hands.p2).toEqual([blue9, wild]);
    if (view.roundResult !== null) {
      view.roundResult.hands.p2.push(card('green', 'number', 1));
      view.roundResult.scores.p1 = 999;
    }
    expect(played.state.roundResult?.hands.p2).toEqual([blue9, wild]);
    expect(played.state.roundResult?.scores.p1).not.toBe(999);

    const p2 = toPlayerView(played.state, 'p2');
    expect(p2.you.playableCardIds).toEqual([]);
    expect(p2.you.stackableCardIds).toEqual([]);
    expect(p2.you.canDraw).toBe(false);
    expect(p2.you.canPass).toBe(false);
    expect(p2.you.canArmUno).toBe(false);
    expect(p2.you.canCallUnoNow).toBe(false);
    expect(p2.you.canCatchUno).toBe(false);
    expect(p2.you.canAcceptPenalty).toBe(false);
    expect(p2.you.canChallenge).toBe(false);
    expect(p2.you.drawnCardId).toBeNull();
  });
});

describe('toPublicEvents', () => {
  it('sanitizes cardsDrawn and challengeResolved per viewer without mutating inputs', () => {
    const a = card('red', 'number', 3);
    const b = card('yellow', 'number', 4);
    const reveal = card('green', 'skip');
    const events: EngineEvent[] = [
      { type: 'cardsDrawn', playerId: 'p1', cards: [a, b] },
      {
        type: 'challengeResolved',
        challengerId: 'p2',
        sourceId: 'p1',
        guilty: true,
        drawn: 4,
        revealedHand: [reveal],
      },
      { type: 'turnChanged', currentPlayerId: 'p2' },
    ];
    const snapshot = structuredClone(events);

    const p1Events = toPublicEvents('p1', events);
    expect(p1Events[0]).toEqual({
      type: 'cardsDrawn',
      playerId: 'p1',
      count: 2,
      cards: [a, b],
    });
    expect(p1Events[1]).toEqual({
      type: 'challengeResolved',
      challengerId: 'p2',
      sourceId: 'p1',
      guilty: true,
      drawn: 4,
    });
    expect('revealedHand' in p1Events[1]).toBe(false);
    expect(p1Events[2]).toEqual({ type: 'turnChanged', currentPlayerId: 'p2' });
    expect(p1Events[2]).not.toBe(events[2]);

    const p2Events = toPublicEvents('p2', events);
    expect(p2Events[0]).toEqual({ type: 'cardsDrawn', playerId: 'p1', count: 2 });
    expect('cards' in p2Events[0]).toBe(false);
    expect(p2Events[1]).toEqual({
      type: 'challengeResolved',
      challengerId: 'p2',
      sourceId: 'p1',
      guilty: true,
      drawn: 4,
      revealedHand: [reveal],
    });
    expect(p2Events[2]).toEqual({ type: 'turnChanged', currentPlayerId: 'p2' });

    expect(events).toEqual(snapshot);

    const p1Drawn = p1Events[0];
    if (p1Drawn.type === 'cardsDrawn') {
      p1Drawn.cards?.push(card('blue', 'number', 1));
    }
    const p2Challenge = p2Events[1];
    if (p2Challenge.type === 'challengeResolved') {
      p2Challenge.revealedHand?.push(card('blue', 'number', 2));
    }
    expect(events).toEqual(snapshot);
  });
});

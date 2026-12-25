import { describe, expect, it } from 'vitest';
import { playableCardIds, reduce } from '../src/index';
import type { Card, EngineEvent, GameState } from '../src/index';
import { card, makeTable } from './helpers';

// makeTable states drawPile bottom-first (takeCards pops from the end), while
// these tests describe the draw order top-first.
function drawPileTopFirst(cards: Card[]): Card[] {
  return [...cards].reverse();
}

function handIds(state: GameState, playerId: string): string[] {
  const player = state.players.find((p) => p.id === playerId);
  if (player === undefined) {
    throw new Error(`Unknown player: ${playerId}`);
  }
  return player.hand.map((c) => c.id);
}

function cardsDrawnEvents(
  events: EngineEvent[],
): Extract<EngineEvent, { type: 'cardsDrawn' }>[] {
  return events.filter(
    (event): event is Extract<EngineEvent, { type: 'cardsDrawn' }> =>
      event.type === 'cardsDrawn',
  );
}

describe('draw-until-playable house rule', () => {
  it('keeps drawing until a playable card appears and restricts play to it', () => {
    const redSkip = card('red', 'skip');
    const yellow1 = card('yellow', 'number', 1);
    const green4 = card('green', 'number', 4);
    const yellow9 = card('yellow', 'number', 9);
    const red2 = card('red', 'number', 2);
    const state = makeTable({
      hands: { p1: [redSkip], p2: [yellow1] },
      top: card('blue', 'number', 9),
      drawPile: drawPileTopFirst([green4, yellow9, red2]),
      config: { drawUntilPlayable: true },
    });
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', { type: 'drawCard' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;

    expect(state).toEqual(snapshot);
    expect(handIds(next, 'p1')).toEqual([redSkip.id, green4.id, yellow9.id]);
    expect(next.drawPile.map((c) => c.id)).toEqual([red2.id]);
    expect(next.turn).toEqual({ hasDrawn: true, drawnCardId: yellow9.id });
    expect(next.currentPlayerId).toBe('p1');
    expect(playableCardIds(next, 'p1')).toEqual([yellow9.id]);
    expect(cardsDrawnEvents(result.events)).toEqual([
      { type: 'cardsDrawn', playerId: 'p1', cards: [green4, yellow9] },
    ]);
    expect(next.jumpInOpen).toBe(false);
  });

  it('treats a Wild Draw Four blocked by the challenge-off rule as unplayable', () => {
    const blue2 = card('blue', 'number', 2);
    const yellow1 = card('yellow', 'number', 1);
    const red4 = card('red', 'number', 4);
    const wild4 = card(null, 'wild4');
    const yellow9 = card('yellow', 'number', 9);
    const state = makeTable({
      hands: { p1: [blue2], p2: [yellow1] },
      top: card('blue', 'number', 9),
      drawPile: drawPileTopFirst([red4, wild4, yellow9]),
      config: { drawUntilPlayable: true, challengeWild4: false },
    });
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', { type: 'drawCard' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;

    expect(state).toEqual(snapshot);
    expect(handIds(next, 'p1')).toEqual([blue2.id, red4.id, wild4.id, yellow9.id]);
    expect(next.turn).toEqual({ hasDrawn: true, drawnCardId: yellow9.id });
    expect(next.drawPile).toEqual([]);
    expect(cardsDrawnEvents(result.events)).toEqual([
      { type: 'cardsDrawn', playerId: 'p1', cards: [red4, wild4, yellow9] },
    ]);
  });

  it('always treats a drawn Wild as playable', () => {
    const blue2 = card('blue', 'number', 2);
    const yellow1 = card('yellow', 'number', 1);
    const red4 = card('red', 'number', 4);
    const wild = card(null, 'wild');
    const state = makeTable({
      hands: { p1: [blue2], p2: [yellow1] },
      top: card('blue', 'number', 9),
      drawPile: drawPileTopFirst([red4, wild]),
      config: { drawUntilPlayable: true },
    });

    const result = reduce(state, 'p1', { type: 'drawCard' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;

    expect(handIds(next, 'p1')).toEqual([blue2.id, red4.id, wild.id]);
    expect(next.turn).toEqual({ hasDrawn: true, drawnCardId: wild.id });
    expect(next.drawPile).toEqual([]);
    expect(cardsDrawnEvents(result.events)).toEqual([
      { type: 'cardsDrawn', playerId: 'p1', cards: [red4, wild] },
    ]);
  });

  it('reshuffles the discard pile and auto-passes when no playable card remains', () => {
    const redSkip = card('red', 'skip');
    const yellow1 = card('yellow', 'number', 1);
    const blue9 = card('blue', 'number', 9);
    const red8 = card('red', 'number', 8);
    const green4 = card('green', 'number', 4);
    const state = makeTable({
      hands: { p1: [redSkip], p2: [yellow1] },
      top: blue9,
      discardUnder: [red8],
      drawPile: drawPileTopFirst([green4]),
      config: { drawUntilPlayable: true },
    });
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', { type: 'drawCard' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;

    expect(state).toEqual(snapshot);
    expect(handIds(next, 'p1')).toEqual([redSkip.id, green4.id, red8.id]);
    expect(next.currentPlayerId).toBe('p2');
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(next.drawPile).toEqual([]);
    expect(next.discardPile.map((c) => c.id)).toEqual([blue9.id]);
    const allIds = [
      ...next.drawPile,
      ...next.discardPile,
      ...next.players.flatMap((p) => p.hand),
    ].map((c) => c.id);
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(cardsDrawnEvents(result.events)).toEqual([
      { type: 'cardsDrawn', playerId: 'p1', cards: [green4, red8] },
    ]);
    expect(result.events).toContainEqual({ type: 'turnChanged', currentPlayerId: 'p2' });
  });

  it('allows only the drawn card to be played and keeps all cards on pass', () => {
    const red7 = card('red', 'number', 7);
    const yellow1 = card('yellow', 'number', 1);
    const blue5 = card('blue', 'number', 5);
    const green2 = card('green', 'number', 2);
    const state = makeTable({
      hands: { p1: [red7], p2: [yellow1] },
      top: card('red', 'number', 5),
      drawPile: drawPileTopFirst([green2, blue5]),
      config: { drawUntilPlayable: true },
    });

    const drawn = reduce(state, 'p1', { type: 'drawCard' });
    expect(drawn.ok).toBe(true);
    if (!drawn.ok) return;
    const afterDraw = drawn.state;

    expect(handIds(afterDraw, 'p1')).toEqual([red7.id, green2.id, blue5.id]);
    expect(afterDraw.turn).toEqual({ hasDrawn: true, drawnCardId: blue5.id });
    expect(playableCardIds(afterDraw, 'p1')).toEqual([blue5.id]);
    expect(cardsDrawnEvents(drawn.events)).toEqual([
      { type: 'cardsDrawn', playerId: 'p1', cards: [green2, blue5] },
    ]);

    const afterDrawSnapshot = structuredClone(afterDraw);
    const illegal = reduce(afterDraw, 'p1', { type: 'playCard', cardId: red7.id });
    expect(illegal.ok).toBe(false);
    if (!illegal.ok) expect(illegal.error.code).toBe('illegal_action');
    expect(afterDraw).toEqual(afterDrawSnapshot);

    const passed = reduce(afterDraw, 'p1', { type: 'passTurn' });
    expect(passed.ok).toBe(true);
    if (!passed.ok) return;
    expect(afterDraw).toEqual(afterDrawSnapshot);
    expect(passed.state.currentPlayerId).toBe('p2');
    expect(handIds(passed.state, 'p1')).toEqual([red7.id, green2.id, blue5.id]);
    expect(passed.state.turn).toEqual({ hasDrawn: false, drawnCardId: null });
  });

  it('draws exactly one card and auto-passes when the rule is off', () => {
    const redSkip = card('red', 'skip');
    const yellow1 = card('yellow', 'number', 1);
    const yellow9 = card('yellow', 'number', 9);
    const green4 = card('green', 'number', 4);
    const state = makeTable({
      hands: { p1: [redSkip], p2: [yellow1] },
      top: card('blue', 'number', 9),
      drawPile: drawPileTopFirst([green4, yellow9]),
    });
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', { type: 'drawCard' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;

    expect(state).toEqual(snapshot);
    expect(handIds(next, 'p1')).toEqual([redSkip.id, green4.id]);
    expect(next.currentPlayerId).toBe('p2');
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(next.drawPile.map((c) => c.id)).toEqual([yellow9.id]);
    expect(cardsDrawnEvents(result.events)).toEqual([
      { type: 'cardsDrawn', playerId: 'p1', cards: [green4] },
    ]);
  });

  it('does not change penalty draws when the rule is on', () => {
    const yellow1 = card('yellow', 'number', 1);
    const red1 = card('red', 'number', 1);
    const blue5 = card('blue', 'number', 5);
    const green2 = card('green', 'number', 2);
    const state = makeTable({
      hands: { p1: [red1], p2: [yellow1] },
      top: card('blue', 'draw2'),
      activeColor: 'blue',
      pending: { kind: 'penalty', responderId: 'p2', count: 2, topKind: 'draw2' },
      currentPlayerId: 'p2',
      drawPile: drawPileTopFirst([green2, blue5]),
      config: { drawUntilPlayable: true },
    });

    const result = reduce(state, 'p2', { type: 'acceptPenalty' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;

    expect(handIds(next, 'p2')).toEqual([yellow1.id, green2.id, blue5.id]);
    expect(next.drawPile).toEqual([]);
    expect(next.currentPlayerId).toBe('p1');
    expect(cardsDrawnEvents(result.events)).toEqual([
      { type: 'cardsDrawn', playerId: 'p2', cards: [green2, blue5] },
    ]);
  });
});

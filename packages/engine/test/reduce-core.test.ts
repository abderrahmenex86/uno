import { describe, expect, it } from 'vitest';
import { playableCardIds, reduce } from '../src/index';
import type { Action, GameState } from '../src/index';
import { card, makeTable } from './helpers';

const red7 = card('red', 'number', 7);
const blue9 = card('blue', 'number', 9);
const green7 = card('green', 'number', 7);
const greenSkip = card('green', 'skip');
const wild = card(null, 'wild');
const redSkip = card('red', 'skip');
const topBlue7 = card('blue', 'number', 7);
const yellow1 = card('yellow', 'number', 1);

function base(): GameState {
  return makeTable({
    hands: {
      p1: [red7, blue9, green7, greenSkip, wild, redSkip],
      p2: [yellow1],
    },
    top: topBlue7,
  });
}

describe('playableCardIds', () => {
  it('returns cards matching the active color or top number value', () => {
    const state = base();

    expect(new Set(playableCardIds(state, 'p1'))).toEqual(
      new Set([red7.id, blue9.id, green7.id, wild.id]),
    );
    expect(playableCardIds(state, 'p2')).toEqual([]);
  });

  it('matches only the active color after a wild top card', () => {
    const green5 = card('green', 'number', 5);
    const red5 = card('red', 'number', 5);
    const handWild = card(null, 'wild');
    const state = makeTable({
      hands: {
        p1: [green5, red5, greenSkip, handWild],
        p2: [yellow1],
      },
      top: wild,
      activeColor: 'green',
    });

    const hand = [green5, red5, greenSkip, handWild];
    const byId = new Map(hand.map((c) => [c.id, c]));
    const playable = playableCardIds(state, 'p1').map((id) => byId.get(id)!);

    expect(playable.map((c) => c.kind)).toEqual(['number', 'skip', 'wild']);
    expect(playable.map((c) => c.color)).toEqual(['green', 'green', null]);
  });

  it('matches action cards by symbol across colors', () => {
    const blueSkip = card('blue', 'skip');
    const state = makeTable({
      hands: { p1: [blueSkip], p2: [yellow1] },
      top: redSkip,
    });

    expect(playableCardIds(state, 'p1')).toEqual([blueSkip.id]);
  });

  it('restricts play to the drawn card after drawing', () => {
    const yellow7 = card('yellow', 'number', 7);
    const state = makeTable({
      hands: { p1: [red7, redSkip], p2: [yellow1] },
      top: topBlue7,
      drawPile: [yellow7],
      turn: { hasDrawn: true, drawnCardId: yellow7.id },
    });
    state.players[0].hand.push({ ...yellow7 });

    expect(playableCardIds(state, 'p1')).toEqual([yellow7.id]);
  });
});

describe('reduce validation', () => {
  it('rejects actions when the phase is not playing', () => {
    const state = base();
    state.phase = 'matchOver';
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', { type: 'drawCard' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('wrong_phase');
    expect(state).toEqual(snapshot);
  });

  it('rejects unknown actors', () => {
    const state = base();
    const snapshot = structuredClone(state);

    const result = reduce(state, 'zz', { type: 'drawCard' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('unknown_player');
    expect(state).toEqual(snapshot);
  });

  it('rejects actions by a player whose turn it is not', () => {
    const state = base();
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p2', { type: 'drawCard' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('not_your_turn');
    expect(state).toEqual(snapshot);
  });

  it('rejects actions reserved for later tasks', () => {
    const state = base();
    const actions: Action[] = [
      { type: 'callUno' },
      { type: 'catchUno' },
      { type: 'acceptPenalty' },
      { type: 'challengeWild4' },
    ];

    for (const action of actions) {
      const result = reduce(state, 'p1', action);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('illegal_action');
    }
  });
});

describe('playCard', () => {
  it('rejects an unplayable card without mutating state', () => {
    const state = base();
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', { type: 'playCard', cardId: greenSkip.id });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('illegal_action');
    expect(state).toEqual(snapshot);
  });

  it('rejects a card that is not in the hand', () => {
    const state = base();

    const result = reduce(state, 'p1', { type: 'playCard', cardId: 'missing' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('illegal_action');
  });

  it('rejects action cards and wild draw four until later tasks', () => {
    const blueSkip = card('blue', 'skip');
    const blueReverse = card('blue', 'reverse');
    const blueDraw2 = card('blue', 'draw2');
    const wild4 = card(null, 'wild4');
    const state = makeTable({
      hands: { p1: [blueSkip, blueReverse, blueDraw2, wild4], p2: [yellow1] },
      top: card('blue', 'number', 5),
    });

    for (const c of [blueSkip, blueReverse, blueDraw2]) {
      const result = reduce(state, 'p1', { type: 'playCard', cardId: c.id });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('illegal_action');
    }

    const wild4Result = reduce(state, 'p1', {
      type: 'playCard',
      cardId: wild4.id,
      chosenColor: 'green',
    });
    expect(wild4Result.ok).toBe(false);
    if (!wild4Result.ok) expect(wild4Result.error.code).toBe('illegal_action');
  });

  it('plays a matching number card and advances the turn', () => {
    const state = base();
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', { type: 'playCard', cardId: red7.id });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;
    expect(next.discardPile[next.discardPile.length - 1].id).toBe(red7.id);
    expect(next.activeColor).toBe('red');
    expect(next.currentPlayerId).toBe('p2');
    expect(next.players[0].hand.map((c) => c.id)).not.toContain(red7.id);
    expect(next.players[0].hand).toHaveLength(5);
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(result.events).toContainEqual({ type: 'cardPlayed', playerId: 'p1', card: red7 });
    expect(result.events).toContainEqual({ type: 'turnChanged', currentPlayerId: 'p2' });
    expect(state).toEqual(snapshot);

    const replay = reduce(result.state, 'p1', { type: 'playCard', cardId: red7.id });
    expect(replay.ok).toBe(false);
  });

  it('requires a valid color for a wild card', () => {
    const state = base();
    const snapshot = structuredClone(state);

    const missing = reduce(state, 'p1', { type: 'playCard', cardId: wild.id });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('color_required');
    expect(state).toEqual(snapshot);

    const invalid = reduce(state, 'p1', {
      type: 'playCard',
      cardId: wild.id,
      chosenColor: 'purple' as never,
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error.code).toBe('color_required');
    expect(state).toEqual(snapshot);
  });

  it('plays a wild card with a chosen color', () => {
    const state = base();
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', {
      type: 'playCard',
      cardId: wild.id,
      chosenColor: 'green',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;
    expect(next.activeColor).toBe('green');
    expect(next.currentPlayerId).toBe('p2');
    expect(next.discardPile[next.discardPile.length - 1].id).toBe(wild.id);
    expect(next.players[0].hand).toHaveLength(5);
    expect(result.events).toContainEqual({
      type: 'cardPlayed',
      playerId: 'p1',
      card: wild,
      chosenColor: 'green',
    });
    expect(state).toEqual(snapshot);
  });
});

describe('chooseColor', () => {
  it('handles pending chooseColor only for the pending player', () => {
    const state = makeTable({
      hands: { p1: [red7], p2: [yellow1] },
      top: wild,
      activeColor: null,
      pending: { kind: 'chooseColor', playerId: 'p1' },
    });
    const snapshot = structuredClone(state);

    const wrong = reduce(state, 'p2', { type: 'chooseColor', color: 'red' });
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.error.code).toBe('not_your_turn');
    expect(state).toEqual(snapshot);

    const blockedPlay = reduce(state, 'p1', { type: 'playCard', cardId: red7.id });
    expect(blockedPlay.ok).toBe(false);
    if (!blockedPlay.ok) expect(blockedPlay.error.code).toBe('illegal_action');
    expect(state).toEqual(snapshot);

    const result = reduce(state, 'p1', { type: 'chooseColor', color: 'red' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.activeColor).toBe('red');
    expect(result.state.pending).toBeNull();
    expect(result.state.currentPlayerId).toBe('p1');
    expect(result.events).toEqual([{ type: 'colorChosen', playerId: 'p1', color: 'red' }]);
    expect(state).toEqual(snapshot);
  });

  it('rejects chooseColor when no color choice is pending', () => {
    const state = base();
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', { type: 'chooseColor', color: 'red' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('not_pending');
    expect(state).toEqual(snapshot);
  });
});

describe('drawCard and passTurn', () => {
  it('draws one card and passes when the drawn card is unplayable', () => {
    const green3 = card('green', 'number', 3);
    const state = makeTable({
      hands: { p1: [redSkip], p2: [yellow1] },
      top: topBlue7,
      drawPile: [green3],
    });
    const snapshot = structuredClone(state);

    const result = reduce(state, 'p1', { type: 'drawCard' });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.state;
    expect(next.players[0].hand.map((c) => c.id)).toEqual([redSkip.id, green3.id]);
    expect(next.currentPlayerId).toBe('p2');
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(next.drawPile).toEqual([]);
    expect(result.events).toContainEqual({ type: 'cardsDrawn', playerId: 'p1', cards: [green3] });
    expect(result.events).toContainEqual({ type: 'turnChanged', currentPlayerId: 'p2' });
    expect(state).toEqual(snapshot);
  });

  it('allows drawing even while holding a playable card', () => {
    const green3 = card('green', 'number', 3);
    const state = makeTable({
      hands: { p1: [red7], p2: [yellow1] },
      top: topBlue7,
      drawPile: [green3],
    });

    const result = reduce(state, 'p1', { type: 'drawCard' });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.players[0].hand).toHaveLength(2);
    expect(result.state.currentPlayerId).toBe('p2');
  });

  it('rejects a second draw in the same turn', () => {
    const yellow7 = card('yellow', 'number', 7);
    const state = makeTable({
      hands: { p1: [red7], p2: [yellow1] },
      top: topBlue7,
      drawPile: [yellow7],
      turn: { hasDrawn: true, drawnCardId: yellow7.id },
    });

    const result = reduce(state, 'p1', { type: 'drawCard' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('illegal_action');
  });

  it('restricts play to the drawn card and allows passing it', () => {
    const yellow7 = card('yellow', 'number', 7);
    const state = makeTable({
      hands: { p1: [red7, redSkip], p2: [yellow1] },
      top: topBlue7,
      drawPile: [yellow7],
    });
    const snapshot = structuredClone(state);

    const earlyPass = reduce(state, 'p1', { type: 'passTurn' });
    expect(earlyPass.ok).toBe(false);
    if (!earlyPass.ok) expect(earlyPass.error.code).toBe('illegal_action');
    expect(state).toEqual(snapshot);

    const drawn = reduce(state, 'p1', { type: 'drawCard' });
    expect(drawn.ok).toBe(true);
    if (!drawn.ok) return;
    expect(drawn.state.currentPlayerId).toBe('p1');
    expect(drawn.state.turn).toEqual({ hasDrawn: true, drawnCardId: yellow7.id });
    expect(playableCardIds(drawn.state, 'p1')).toEqual([yellow7.id]);
    expect(drawn.events.some((e) => e.type === 'turnChanged')).toBe(false);

    const wrongPlay = reduce(drawn.state, 'p1', { type: 'playCard', cardId: red7.id });
    expect(wrongPlay.ok).toBe(false);
    if (!wrongPlay.ok) expect(wrongPlay.error.code).toBe('illegal_action');

    const pass = reduce(drawn.state, 'p1', { type: 'passTurn' });
    expect(pass.ok).toBe(true);
    if (!pass.ok) return;
    expect(pass.state.currentPlayerId).toBe('p2');
    expect(pass.state.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(pass.state.players[0].hand.map((c) => c.id)).toEqual([
      red7.id,
      redSkip.id,
      yellow7.id,
    ]);
    expect(pass.events).toEqual([{ type: 'turnChanged', currentPlayerId: 'p2' }]);
  });

  it('plays the drawn card and advances the turn', () => {
    const yellow7 = card('yellow', 'number', 7);
    const state = makeTable({
      hands: { p1: [red7, redSkip], p2: [yellow1] },
      top: topBlue7,
      drawPile: [yellow7],
    });

    const drawn = reduce(state, 'p1', { type: 'drawCard' });
    expect(drawn.ok).toBe(true);
    if (!drawn.ok) return;

    const played = reduce(drawn.state, 'p1', { type: 'playCard', cardId: yellow7.id });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    expect(played.state.currentPlayerId).toBe('p2');
    expect(played.state.activeColor).toBe('yellow');
    expect(played.state.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(played.state.players[0].hand.map((c) => c.id)).toEqual([red7.id, redSkip.id]);
  });

  it('advances when nothing can be drawn', () => {
    const state = makeTable({
      hands: { p1: [redSkip], p2: [yellow1] },
      top: topBlue7,
    });

    const result = reduce(state, 'p1', { type: 'drawCard' });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.players[0].hand).toHaveLength(1);
    expect(result.state.currentPlayerId).toBe('p2');
    expect(result.state.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(result.events).toEqual([{ type: 'turnChanged', currentPlayerId: 'p2' }]);
  });

  it('rejects passTurn by a non-current player', () => {
    const state = makeTable({
      hands: { p1: [red7], p2: [yellow1] },
      top: topBlue7,
      turn: { hasDrawn: true, drawnCardId: 'whatever' },
    });

    const result = reduce(state, 'p2', { type: 'passTurn' });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('not_your_turn');
  });
});

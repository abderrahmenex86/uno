import { describe, expect, it } from 'vitest';
import { autoPlayActions, mostCommonColor, reduce } from '../src/index';
import type { Action, Card, GameState } from '../src/index';
import { card, makeTable } from './helpers';

function applyAction(state: GameState, actorId: string, action: Action): GameState {
  const result = reduce(state, actorId, action);
  expect(result.ok).toBe(true);
  if (!result.ok) {
    throw new Error(`Action ${action.type} failed: ${result.error.code}`);
  }
  return result.state;
}

function applyAll(state: GameState, actorId: string, actions: readonly Action[]): GameState {
  let current = state;
  for (const action of actions) {
    current = applyAction(current, actorId, action);
  }
  return current;
}

function handLength(state: GameState, playerId: string): number {
  const player = state.players.find((p) => p.id === playerId);
  if (player === undefined) {
    throw new Error(`Unknown player: ${playerId}`);
  }
  return player.hand.length;
}

describe('mostCommonColor', () => {
  it('defaults to red for empty hands and all-wild hands', () => {
    expect(mostCommonColor([])).toBe('red');
    expect(mostCommonColor([card(null, 'wild'), card(null, 'wild4')])).toBe('red');
  });

  it('picks the most frequent printed color and breaks ties by red, yellow, green, blue', () => {
    expect(mostCommonColor([card('blue', 'number', 1), card('red', 'number', 2)])).toBe('red');
    expect(
      mostCommonColor([
        card('blue', 'number', 1),
        card('blue', 'number', 2),
        card('green', 'number', 3),
      ]),
    ).toBe('blue');
    expect(
      mostCommonColor([
        card(null, 'wild'),
        card('green', 'number', 1),
        card('green', 'number', 2),
      ]),
    ).toBe('green');
    expect(mostCommonColor([card('green', 'number', 1), card('yellow', 'number', 2)])).toBe(
      'yellow',
    );
    expect(mostCommonColor([card('blue', 'number', 1), card('green', 'number', 2)])).toBe(
      'green',
    );
  });
});

describe('autoPlayActions', () => {
  it('chooses the most common hand color for a pending chooseColor', () => {
    const blue1 = card('blue', 'number', 1);
    const blue2 = card('blue', 'number', 2);
    const red3 = card('red', 'number', 3);
    const state = makeTable({
      hands: { p1: [blue1, blue2, red3], p2: [card('yellow', 'number', 1)] },
      top: card(null, 'wild'),
      pending: { kind: 'chooseColor', playerId: 'p1' },
    });
    const snapshot = structuredClone(state);

    const actions = autoPlayActions(state);
    expect(state).toEqual(snapshot);
    expect(actions).toEqual([{ type: 'chooseColor', color: 'blue' }]);

    const next = applyAction(state, 'p1', actions[0]);
    expect(next.activeColor).toBe('blue');
    expect(next.pending).toBeNull();
  });

  it('always accepts a pending penalty, including when stacking and challenging are available', () => {
    const wild4 = card(null, 'wild4');
    const p1Extra = card('red', 'number', 3);
    const stackWild4 = card(null, 'wild4');
    const p3Cards = [card('yellow', 'number', 1), card('green', 'number', 2)];
    const leadState = makeTable({
      hands: {
        p1: [wild4, p1Extra],
        p2: [stackWild4],
        p3: p3Cards,
      },
      top: card('blue', 'number', 5),
      drawPile: [
        card('yellow', 'number', 3),
        card('green', 'number', 4),
        card('blue', 'number', 1),
        card('red', 'number', 2),
      ],
      config: { stackDraw4: true },
    });

    const lead = reduce(leadState, 'p1', {
      type: 'playCard',
      cardId: wild4.id,
      chosenColor: 'red',
    });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;
    expect(lead.state.currentPlayerId).toBe('p2');
    expect(lead.state.pending).toMatchObject({
      kind: 'penalty',
      responderId: 'p2',
      count: 4,
      topKind: 'wild4',
    });

    const snapshot = structuredClone(lead.state);
    const actions = autoPlayActions(lead.state);
    expect(lead.state).toEqual(snapshot);
    expect(actions).toEqual([{ type: 'acceptPenalty' }]);

    const next = applyAll(lead.state, 'p2', actions);
    expect(handLength(next, 'p2')).toBe(5);
    expect(next.currentPlayerId).toBe('p3');
    expect(next.pending).toBeNull();
  });

  it('prefers the lowest number card on a normal turn', () => {
    const wild = card(null, 'wild');
    const redSkip = card('red', 'skip');
    const red5 = card('red', 'number', 5);
    const red2 = card('red', 'number', 2);
    const blue9 = card('blue', 'number', 9);
    const state = makeTable({
      hands: { p1: [wild, redSkip, red5, red2, blue9], p2: [card('yellow', 'number', 1)] },
      top: card('red', 'number', 9),
    });

    expect(autoPlayActions(state)).toEqual([{ type: 'playCard', cardId: red2.id }]);
  });

  it('orders action cards Skip, then Reverse, then Draw Two, after numbers', () => {
    const top = card('blue', 'number', 7);
    const draw2 = card('blue', 'draw2');
    const reverse = card('blue', 'reverse');
    const skip = card('blue', 'skip');

    const withAll = makeTable({
      hands: { p1: [draw2, reverse, skip], p2: [card('yellow', 'number', 1)] },
      top,
    });
    expect(autoPlayActions(withAll)).toEqual([{ type: 'playCard', cardId: skip.id }]);

    // callUno is off here to isolate the single card-selection action from the
    // trailing callUno that a two-card hand would add.
    const withTwo = makeTable({
      hands: { p1: [draw2, reverse], p2: [card('yellow', 'number', 1)] },
      top,
      config: { callUno: false },
    });
    expect(autoPlayActions(withTwo)).toEqual([{ type: 'playCard', cardId: reverse.id }]);

    const withDraw2 = makeTable({
      hands: { p1: [draw2], p2: [card('yellow', 'number', 1)] },
      top,
    });
    expect(autoPlayActions(withDraw2)).toEqual([{ type: 'playCard', cardId: draw2.id }]);
  });

  it('prefers a plain Wild over Wild Draw Four and chooses the most common remaining color', () => {
    const wild4 = card(null, 'wild4');
    const wild = card(null, 'wild');
    const red3 = card('red', 'number', 3);
    const red5 = card('red', 'number', 5);
    const green2 = card('green', 'number', 2);
    const state = makeTable({
      hands: {
        p1: [wild4, wild, red3, red5, green2],
        p2: [card('yellow', 'number', 1)],
      },
      top: card('blue', 'number', 7),
    });

    const actions = autoPlayActions(state);
    expect(actions).toEqual([{ type: 'playCard', cardId: wild.id, chosenColor: 'red' }]);
    expect(actions).toHaveLength(1);
  });

  it('plays Wild Draw Four when the challenge restriction is off and it is the only legal play', () => {
    const wild4 = card(null, 'wild4');
    const red3 = card('red', 'number', 3);
    const state = makeTable({
      hands: { p1: [wild4, red3], p2: [card('yellow', 'number', 1)] },
      top: card('blue', 'number', 7),
      config: { challengeWild4: false, callUno: false },
    });

    expect(autoPlayActions(state)).toEqual([
      { type: 'playCard', cardId: wild4.id, chosenColor: 'red' },
    ]);
  });

  it('appends callUno when a two-card hand plays a non-7/0 card leaving one card', () => {
    const wild4 = card(null, 'wild4');
    const red3 = card('red', 'number', 3);
    const state = makeTable({
      hands: { p1: [wild4, red3], p2: [card('yellow', 'number', 1)] },
      top: card('blue', 'number', 7),
      config: { challengeWild4: false },
    });

    expect(autoPlayActions(state)).toEqual([
      { type: 'playCard', cardId: wild4.id, chosenColor: 'red' },
      { type: 'callUno' },
    ]);
  });

  it('draws when nothing is playable and passes the turn if the drawn card is unplayable', () => {
    const red3 = card('red', 'number', 3);
    const green9 = card('green', 'number', 9);
    const state = makeTable({
      hands: { p1: [red3], p2: [card('yellow', 'number', 1)] },
      top: card('blue', 'number', 7),
      drawPile: [green9],
    });
    const snapshot = structuredClone(state);

    const actions = autoPlayActions(state);
    expect(state).toEqual(snapshot);
    expect(actions).toEqual([{ type: 'drawCard' }]);

    const next = applyAll(state, 'p1', actions);
    expect(handLength(next, 'p1')).toBe(2);
    expect(next.currentPlayerId).toBe('p2');
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
  });

  it('appends and successfully resolves callUno after playing a two-card hand down to one', () => {
    const red7 = card('red', 'number', 7);
    const blue9 = card('blue', 'number', 9);
    const state = makeTable({
      hands: { p1: [red7, blue9], p2: [card('yellow', 'number', 1)] },
      top: card('blue', 'number', 7),
    });
    const snapshot = structuredClone(state);

    const actions = autoPlayActions(state);
    expect(state).toEqual(snapshot);
    expect(actions).toEqual([
      { type: 'playCard', cardId: red7.id },
      { type: 'callUno' },
    ]);

    const afterPlay = applyAction(state, 'p1', actions[0]);
    expect(afterPlay.unoWindow).toEqual({ playerId: 'p1' });
    expect(afterPlay.currentPlayerId).toBe('p2');

    const afterCall = applyAction(afterPlay, 'p1', actions[1]);
    expect(afterCall.unoWindow).toBeNull();
    expect(afterCall.currentPlayerId).toBe('p2');
    expect(handLength(afterCall, 'p1')).toBe(1);
  });

  it('omits the trailing callUno when callUno is disabled', () => {
    const red7 = card('red', 'number', 7);
    const blue9 = card('blue', 'number', 9);
    const state = makeTable({
      hands: { p1: [red7, blue9], p2: [card('yellow', 'number', 1)] },
      top: card('blue', 'number', 7),
      config: { callUno: false },
    });

    const actions = autoPlayActions(state);
    expect(actions).toEqual([{ type: 'playCard', cardId: red7.id }]);

    const next = applyAll(state, 'p1', actions);
    expect(next.unoWindow).toBeNull();
    expect(next.currentPlayerId).toBe('p2');
    expect(handLength(next, 'p1')).toBe(1);
  });

  it('swaps with the opponent holding the fewest cards on a 7 with 7-0 enabled', () => {
    const red7 = card('red', 'number', 7);
    const green2 = card('green', 'number', 2);
    const p3Yellow1 = card('yellow', 'number', 1);
    const state = makeTable({
      hands: {
        p1: [red7, green2],
        p2: [card('blue', 'number', 1), card('blue', 'number', 2)],
        p3: [p3Yellow1],
        p4: [card('green', 'number', 3), card('green', 'number', 4)],
      },
      top: card('red', 'number', 5),
      config: { sevenZero: true },
    });
    const snapshot = structuredClone(state);

    const actions = autoPlayActions(state);
    expect(state).toEqual(snapshot);
    expect(actions).toEqual([
      { type: 'playCard', cardId: red7.id, swapTargetId: 'p3' },
    ]);

    const next = applyAll(state, 'p1', actions);
    expect(next.unoWindow).toBeNull();
    expect(next.currentPlayerId).toBe('p2');
  });

  it('forces the sole opponent as the 7 swap target in a two-player game without calling UNO', () => {
    const red7 = card('red', 'number', 7);
    const green2 = card('green', 'number', 2);
    const state = makeTable({
      hands: { p1: [red7, green2], p2: [card('yellow', 'number', 1)] },
      top: card('red', 'number', 5),
      config: { sevenZero: true },
    });

    const actions = autoPlayActions(state);
    expect(actions).toEqual([{ type: 'playCard', cardId: red7.id, swapTargetId: 'p2' }]);
    expect(actions).toHaveLength(1);
  });

  it('breaks 7 swap-target ties by walking in the current direction', () => {
    const red7 = card('red', 'number', 7);
    const green2 = card('green', 'number', 2);
    const twoCards = () => [card('blue', 'number', 1), card('blue', 'number', 2)];
    const forward = makeTable({
      hands: { p1: [red7, green2], p2: twoCards(), p3: twoCards() },
      top: card('red', 'number', 5),
      config: { sevenZero: true },
    });
    expect(autoPlayActions(forward)).toEqual([
      { type: 'playCard', cardId: red7.id, swapTargetId: 'p2' },
    ]);

    const backward = makeTable({
      hands: { p1: [red7, green2], p2: twoCards(), p3: twoCards() },
      top: card('red', 'number', 5),
      direction: -1,
      config: { sevenZero: true },
    });
    expect(autoPlayActions(backward)).toEqual([
      { type: 'playCard', cardId: red7.id, swapTargetId: 'p3' },
    ]);
  });

  it('suppresses trailing callUno for a 0 played under 7-0', () => {
    const red0 = card('red', 'number', 0);
    const blue9 = card('blue', 'number', 9);
    const state = makeTable({
      hands: { p1: [red0, blue9], p2: [card('yellow', 'number', 1)] },
      top: card('red', 'number', 5),
      config: { sevenZero: true },
    });
    const snapshot = structuredClone(state);

    const actions = autoPlayActions(state);
    expect(state).toEqual(snapshot);
    expect(actions).toEqual([{ type: 'playCard', cardId: red0.id }]);

    const next = applyAll(state, 'p1', actions);
    expect(next.unoWindow).toBeNull();
    expect(next.currentPlayerId).toBe('p2');
  });

  it('plays the drawn card after a voluntary draw when it is playable', () => {
    const blue9 = card('blue', 'number', 9);
    const green7 = card('green', 'number', 7);
    const state = makeTable({
      hands: { p1: [blue9], p2: [card('yellow', 'number', 1)] },
      top: card('blue', 'number', 7),
      drawPile: [green7],
    });

    const drew = applyAction(state, 'p1', { type: 'drawCard' });
    expect(drew.turn).toEqual({ hasDrawn: true, drawnCardId: green7.id });
    expect(drew.currentPlayerId).toBe('p1');

    const actions = autoPlayActions(drew);
    expect(actions).toEqual([
      { type: 'playCard', cardId: green7.id },
      { type: 'callUno' },
    ]);

    const afterPlay = applyAction(drew, 'p1', actions[0]);
    expect(afterPlay.unoWindow).toEqual({ playerId: 'p1' });
    const afterCall = applyAction(afterPlay, 'p1', actions[1]);
    expect(afterCall.currentPlayerId).toBe('p2');
    expect(handLength(afterCall, 'p1')).toBe(1);
    expect(afterCall.unoWindow).toBeNull();
  });

  it('passes after drawing when the drawn card is not playable', () => {
    const red7 = card('red', 'number', 7);
    const green2 = card('green', 'number', 2);
    const state = makeTable({
      hands: { p1: [red7, green2], p2: [card('yellow', 'number', 1)] },
      top: card('red', 'number', 5),
      turn: { hasDrawn: true, drawnCardId: green2.id },
    });

    const actions = autoPlayActions(state);
    expect(actions).toEqual([{ type: 'passTurn' }]);

    const next = applyAll(state, 'p1', actions);
    expect(next.currentPlayerId).toBe('p2');
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
  });

  it('returns no actions outside the playing phase', () => {
    for (const phase of ['roundOver', 'matchOver', 'aborted'] as const) {
      const state = makeTable({
        hands: { p1: [card('red', 'number', 7), card('green', 'number', 2)] },
        top: card('red', 'number', 5),
      });
      state.phase = phase;
      expect(autoPlayActions(state)).toEqual([]);
    }
  });

  it('is deterministic across repeated calls', () => {
    const redReverse = card('red', 'reverse');
    const red4a = card('red', 'number', 4);
    const red4b = card('red', 'number', 4);
    const state = makeTable({
      hands: {
        p1: [redReverse, red4a, red4b, card('green', 'number', 1)],
        p2: [card('yellow', 'number', 1)],
      },
      top: card('red', 'number', 5),
    });

    const expected: Action[] = [{ type: 'playCard', cardId: red4a.id }];
    const first = autoPlayActions(state);
    expect(first).toEqual(expected);
    expect(first.length).toBeGreaterThan(0);
    expect(autoPlayActions(state)).toEqual(expected);
  });
});

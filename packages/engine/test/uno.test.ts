import { describe, expect, it } from 'vitest';
import { reduce } from '../src/index';
import type { Card } from '../src/index';
import { card, makeTable } from './helpers';

// takeCards draws from the end of drawPile; callers list cards top-first.
function pileTopFirst(...cards: Card[]): Card[] {
  return [...cards].reverse();
}

function openWindowTable(drawPile: Card[] = []) {
  const red7 = card('red', 'number', 7);
  const blue9 = card('blue', 'number', 9);
  const yellow1 = card('yellow', 'number', 1);
  const green5 = card('green', 'number', 5);
  const state = makeTable({
    hands: { p1: [red7, blue9], p2: [yellow1], p3: [green5] },
    top: card('blue', 'number', 7),
    drawPile,
  });
  const played = reduce(state, 'p1', { type: 'playCard', cardId: red7.id });
  if (!played.ok) {
    throw new Error('Expected the opening play to succeed');
  }
  return { opened: played.state, events: played.events, red7, blue9, yellow1, green5 };
}

describe('calling UNO', () => {
  it('arms UNO and marks called when an armed play leaves one card', () => {
    const red7 = card('red', 'number', 7);
    const blue9 = card('blue', 'number', 9);
    const yellow1 = card('yellow', 'number', 1);
    const green3 = card('green', 'number', 3);
    const green4 = card('green', 'number', 4);
    const state = makeTable({
      hands: { p1: [red7, blue9], p2: [yellow1] },
      top: card('blue', 'number', 7),
      drawPile: [green3, green4],
    });
    const snapshot = structuredClone(state);

    const armed = reduce(state, 'p1', { type: 'callUno' });
    expect(armed.ok).toBe(true);
    if (!armed.ok) return;
    expect(armed.state.armedUno).toBe(true);
    expect(armed.state.unoWindow).toBeNull();
    expect(armed.events).toEqual([{ type: 'unoArmed', playerId: 'p1' }]);
    expect(state).toEqual(snapshot);

    const armedState = armed.state;
    const armedSnapshot = structuredClone(armedState);
    const failed = reduce(armedState, 'p1', { type: 'playCard', cardId: 'missing' });
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.error.code).toBe('illegal_action');
    expect(armedState).toEqual(armedSnapshot);

    const again = reduce(armedState, 'p1', { type: 'callUno' });
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.state.armedUno).toBe(true);
    expect(again.events).toEqual([]);

    const played = reduce(armedState, 'p1', { type: 'playCard', cardId: red7.id });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    expect(played.state.players[0].hand.map((c) => c.id)).toEqual([blue9.id]);
    expect(played.state.unoWindow).toBeNull();
    expect(played.state.armedUno).toBe(false);
    expect(played.events).toContainEqual({ type: 'unoCalled', playerId: 'p1' });
    expect(played.events.some((event) => event.type === 'unoWindowOpened')).toBe(false);
    expect(played.state.currentPlayerId).toBe('p2');

    const caught = reduce(played.state, 'p2', { type: 'catchUno' });
    expect(caught.ok).toBe(false);
    if (!caught.ok) expect(caught.error.code).toBe('illegal_action');
  });

  it('rejects arming when the hand size, turn, or draw state does not allow it', () => {
    const threeCard = makeTable({
      hands: {
        p1: [card('red', 'number', 7), card('blue', 'number', 9), card('green', 'number', 5)],
        p2: [card('yellow', 'number', 1), card('red', 'number', 1)],
      },
      top: card('blue', 'number', 7),
    });
    const threeSnapshot = structuredClone(threeCard);
    const tooMany = reduce(threeCard, 'p1', { type: 'callUno' });
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.error.code).toBe('illegal_action');
    expect(threeCard).toEqual(threeSnapshot);

    const notCurrent = reduce(threeCard, 'p2', { type: 'callUno' });
    expect(notCurrent.ok).toBe(false);
    if (!notCurrent.ok) expect(notCurrent.error.code).toBe('illegal_action');

    const yellow7 = card('yellow', 'number', 7);
    const postDraw = makeTable({
      hands: { p1: [card('red', 'number', 7)], p2: [card('yellow', 'number', 1)] },
      top: card('blue', 'number', 7),
      drawPile: [yellow7],
    });
    const drawn = reduce(postDraw, 'p1', { type: 'drawCard' });
    expect(drawn.ok).toBe(true);
    if (!drawn.ok) return;
    expect(drawn.state.players[0].hand).toHaveLength(2);
    expect(drawn.state.currentPlayerId).toBe('p1');
    expect(drawn.state.turn.hasDrawn).toBe(true);
    const afterDrawArm = reduce(drawn.state, 'p1', { type: 'callUno' });
    expect(afterDrawArm.ok).toBe(false);
    if (!afterDrawArm.ok) expect(afterDrawArm.error.code).toBe('illegal_action');

    const green3 = card('green', 'number', 3);
    const passed = makeTable({
      hands: { p1: [card('red', 'number', 7)], p2: [card('yellow', 'number', 1)] },
      top: card('blue', 'number', 7),
      drawPile: pileTopFirst(green3, card('green', 'number', 4)),
    });
    const drewAndPassed = reduce(passed, 'p1', { type: 'drawCard' });
    expect(drewAndPassed.ok).toBe(true);
    if (!drewAndPassed.ok) return;
    expect(drewAndPassed.state.players[0].hand[1].id).toBe(green3.id);
    expect(drewAndPassed.state.currentPlayerId).toBe('p2');
    const lateByOldPlayer = reduce(drewAndPassed.state, 'p1', { type: 'callUno' });
    expect(lateByOldPlayer.ok).toBe(false);
    if (!lateByOldPlayer.ok) expect(lateByOldPlayer.error.code).toBe('illegal_action');
  });

  it('opens an UNO window after an unarmed play to one card and lets another player catch', () => {
    const green3 = card('green', 'number', 3);
    const green4 = card('green', 'number', 4);
    const { opened: windowState, events, blue9 } = openWindowTable([green3, green4]);
    expect(windowState.unoWindow).toEqual({ playerId: 'p1' });
    expect(windowState.armedUno).toBe(false);
    expect(events).toContainEqual({ type: 'unoWindowOpened', playerId: 'p1' });
    expect(windowState.currentPlayerId).toBe('p2');

    const snapshot = structuredClone(windowState);
    const selfCatch = reduce(windowState, 'p1', { type: 'catchUno' });
    expect(selfCatch.ok).toBe(false);
    if (!selfCatch.ok) expect(selfCatch.error.code).toBe('illegal_action');
    expect(windowState).toEqual(snapshot);

    const caught = reduce(windowState, 'p2', { type: 'catchUno' });
    expect(caught.ok).toBe(true);
    if (!caught.ok) return;
    expect(caught.state.unoWindow).toBeNull();
    expect(caught.state.players[0].hand.map((c) => c.id)).toEqual([
      blue9.id,
      green4.id,
      green3.id,
    ]);
    expect(caught.state.players[0].hand).toHaveLength(3);
    expect(caught.state.currentPlayerId).toBe('p2');
    expect(caught.events).toContainEqual({
      type: 'cardsDrawn',
      playerId: 'p1',
      cards: [green4, green3],
    });
    expect(caught.events).toContainEqual({
      type: 'unoCaught',
      targetId: 'p1',
      catcherId: 'p2',
      count: 2,
    });
    expect(windowState).toEqual(snapshot);
  });

  it('lets the current player arm while another player has an open window', () => {
    const red7 = card('red', 'number', 7);
    const blue9 = card('blue', 'number', 9);
    const state = makeTable({
      hands: {
        p1: [red7, blue9],
        p2: [card('yellow', 'number', 1), card('yellow', 'number', 3)],
        p3: [card('green', 'number', 5)],
      },
      top: card('blue', 'number', 7),
    });
    const played = reduce(state, 'p1', { type: 'playCard', cardId: red7.id });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    expect(played.state.unoWindow).toEqual({ playerId: 'p1' });

    const armed = reduce(played.state, 'p2', { type: 'callUno' });
    expect(armed.ok).toBe(true);
    if (!armed.ok) return;
    expect(armed.state.armedUno).toBe(true);
    expect(armed.state.unoWindow).toEqual({ playerId: 'p1' });
    expect(armed.events).toEqual([{ type: 'unoArmed', playerId: 'p2' }]);
  });

  it('lets the target close their own window with a late callUno', () => {
    const { opened } = openWindowTable();
    const snapshot = structuredClone(opened);

    const late = reduce(opened, 'p1', { type: 'callUno' });
    expect(late.ok).toBe(true);
    if (!late.ok) return;
    expect(late.state.unoWindow).toBeNull();
    expect(late.state.players[0].hand).toHaveLength(1);
    expect(late.events).toEqual([{ type: 'unoCalled', playerId: 'p1' }]);
    expect(opened).toEqual(snapshot);

    const caught = reduce(late.state, 'p2', { type: 'catchUno' });
    expect(caught.ok).toBe(false);
    if (!caught.ok) expect(caught.error.code).toBe('illegal_action');
  });

  it('keeps the window open on a failed action and closes it on the next accepted action', () => {
    const green3 = card('green', 'number', 3);
    const green4 = card('green', 'number', 4);
    const { opened } = openWindowTable(pileTopFirst(green3, green4));
    const snapshot = structuredClone(opened);

    const failedPlay = reduce(opened, 'p3', { type: 'playCard', cardId: 'missing' });
    expect(failedPlay.ok).toBe(false);
    expect(opened).toEqual(snapshot);

    const failedByCurrent = reduce(opened, 'p2', { type: 'playCard', cardId: 'missing' });
    expect(failedByCurrent.ok).toBe(false);
    if (!failedByCurrent.ok) expect(failedByCurrent.error.code).toBe('illegal_action');
    expect(opened).toEqual(snapshot);

    const caught = reduce(opened, 'p3', { type: 'catchUno' });
    expect(caught.ok).toBe(true);
    if (!caught.ok) return;
    expect(caught.state.unoWindow).toBeNull();
    expect(caught.state.players[0].hand).toHaveLength(3);

    const drawn = reduce(opened, 'p2', { type: 'drawCard' });
    expect(drawn.ok).toBe(true);
    if (!drawn.ok) return;
    expect(drawn.state.unoWindow).toBeNull();
    expect(drawn.state.armedUno).toBe(false);
    expect(drawn.state.players[1].hand.map((c) => c.id)).toContain(green3.id);
    expect(drawn.state.currentPlayerId).toBe('p3');
    expect(drawn.events).toContainEqual({ type: 'turnChanged', currentPlayerId: 'p3' });

    const lateCatch = reduce(drawn.state, 'p3', { type: 'catchUno' });
    expect(lateCatch.ok).toBe(false);
    if (!lateCatch.ok) expect(lateCatch.error.code).toBe('illegal_action');
  });

  it('moves the UNO window along stack plays and lets a non-current player catch the stacker', () => {
    const blueD2 = card('blue', 'draw2');
    const blue9 = card('blue', 'number', 9);
    const redD2 = card('red', 'draw2');
    const red5 = card('red', 'number', 5);
    const greenD2 = card('green', 'draw2');
    const yellow5 = card('yellow', 'number', 5);
    const red1 = card('red', 'number', 1);
    const discardUnder = [
      card('red', 'number', 8),
      card('green', 'number', 8),
      card('blue', 'number', 8),
      card('yellow', 'number', 8),
    ];
    const state = makeTable({
      hands: {
        p1: [blueD2, blue9],
        p2: [redD2, red5],
        p3: [greenD2, yellow5],
        p4: [red1],
      },
      top: card('blue', 'number', 7),
      drawPile: pileTopFirst(
        card('yellow', 'number', 2),
        card('yellow', 'number', 3),
      ),
      discardUnder,
      config: { stackDraw2: true },
    });

    const lead = reduce(state, 'p1', { type: 'playCard', cardId: blueD2.id });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;
    expect(lead.state.unoWindow).toEqual({ playerId: 'p1' });
    expect(lead.events).toContainEqual({ type: 'unoWindowOpened', playerId: 'p1' });

    const second = reduce(lead.state, 'p2', { type: 'playCard', cardId: redD2.id });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.state.unoWindow).toEqual({ playerId: 'p2' });
    expect(second.events).toContainEqual({ type: 'unoWindowOpened', playerId: 'p2' });
    expect(second.events.some((event) => event.type === 'unoCalled')).toBe(false);

    const third = reduce(second.state, 'p3', { type: 'playCard', cardId: greenD2.id });
    expect(third.ok).toBe(true);
    if (!third.ok) return;
    const next = third.state;
    expect(next.unoWindow).toEqual({ playerId: 'p3' });
    expect(third.events).toContainEqual({ type: 'unoWindowOpened', playerId: 'p3' });
    expect(next.pending).toEqual({
      kind: 'penalty',
      responderId: 'p4',
      count: 6,
      topKind: 'draw2',
    });
    expect(next.players[3].hand).toHaveLength(1);
    expect(next.currentPlayerId).toBe('p4');

    const caught = reduce(next, 'p2', { type: 'catchUno' });
    expect(caught.ok).toBe(true);
    if (!caught.ok) return;
    expect(caught.state.unoWindow).toBeNull();
    expect(caught.state.players[2].hand).toHaveLength(3);
    expect(caught.state.currentPlayerId).toBe('p4');
    expect(caught.events).toContainEqual({
      type: 'unoCaught',
      targetId: 'p3',
      catcherId: 'p2',
      count: 2,
    });

    const accepted = reduce(caught.state, 'p4', { type: 'acceptPenalty' });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.state.pending).toBeNull();
    expect(accepted.state.players[3].hand).toHaveLength(7);
    expect(accepted.state.currentPlayerId).toBe('p1');
    expect(accepted.events).toContainEqual({
      type: 'penaltyAccepted',
      playerId: 'p4',
      count: 6,
    });
    expect(accepted.events).toContainEqual({
      type: 'turnChanged',
      currentPlayerId: 'p1',
    });
  });

  it('disables all UNO mechanics when callUno is off', () => {
    const red7 = card('red', 'number', 7);
    const blue9 = card('blue', 'number', 9);
    const yellow1 = card('yellow', 'number', 1);
    const state = makeTable({
      hands: { p1: [red7, blue9], p2: [yellow1] },
      top: card('blue', 'number', 7),
      config: { callUno: false },
    });
    const snapshot = structuredClone(state);

    const armed = reduce(state, 'p1', { type: 'callUno' });
    expect(armed.ok).toBe(false);
    if (!armed.ok) expect(armed.error.code).toBe('illegal_action');
    expect(state).toEqual(snapshot);

    const played = reduce(state, 'p1', { type: 'playCard', cardId: red7.id });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    expect(played.state.unoWindow).toBeNull();
    expect(played.state.armedUno).toBe(false);
    expect(
      played.events.some(
        (event) => event.type === 'unoWindowOpened' || event.type === 'unoCalled',
      ),
    ).toBe(false);

    const caught = reduce(played.state, 'p2', { type: 'catchUno' });
    expect(caught.ok).toBe(false);
    if (!caught.ok) expect(caught.error.code).toBe('illegal_action');
  });

  it('closes an open jump-in window on a successful late callUno', () => {
    const p1Card = card('red', 'number', 9);
    const p1Extra = card('green', 'number', 1);
    const p2Card = card('yellow', 'number', 1);
    const p3Card = card('red', 'number', 9);
    const state = makeTable({
      hands: {
        p1: [p1Card, p1Extra],
        p2: [p2Card],
        p3: [p3Card],
        p4: [card('blue', 'number', 2)],
      },
      top: card('blue', 'number', 9),
      config: { jumpIn: true },
    });
    const played = reduce(state, 'p1', { type: 'playCard', cardId: p1Card.id });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    const opened = played.state;
    expect(opened.unoWindow).toEqual({ playerId: 'p1' });
    expect(opened.jumpInOpen).toBe(true);
    const snapshot = structuredClone(opened);

    const late = reduce(opened, 'p1', { type: 'callUno' });
    expect(late.ok).toBe(true);
    if (!late.ok) return;
    expect(late.state.unoWindow).toBeNull();
    expect(late.state.jumpInOpen).toBe(false);
    expect(late.events).toEqual([{ type: 'unoCalled', playerId: 'p1' }]);
    expect(opened).toEqual(snapshot);

    const caught = reduce(late.state, 'p2', { type: 'catchUno' });
    expect(caught.ok).toBe(false);
    if (!caught.ok) expect(caught.error.code).toBe('illegal_action');

    const jump = reduce(late.state, 'p3', { type: 'playCard', cardId: p3Card.id });
    expect(jump.ok).toBe(false);
    if (!jump.ok) expect(jump.error.code).toBe('illegal_action');
  });

  it('closes an open jump-in window on a successful catchUno', () => {
    const p1Card = card('red', 'number', 9);
    const p1Extra = card('green', 'number', 1);
    const p2Card = card('yellow', 'number', 1);
    const p3Card = card('red', 'number', 9);
    const state = makeTable({
      hands: {
        p1: [p1Card, p1Extra],
        p2: [p2Card],
        p3: [p3Card],
        p4: [card('blue', 'number', 2)],
      },
      top: card('blue', 'number', 9),
      config: { jumpIn: true },
      drawPile: [card('yellow', 'number', 3), card('yellow', 'number', 4)],
    });
    const played = reduce(state, 'p1', { type: 'playCard', cardId: p1Card.id });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    const opened = played.state;
    expect(opened.unoWindow).toEqual({ playerId: 'p1' });
    expect(opened.jumpInOpen).toBe(true);
    const snapshot = structuredClone(opened);

    const caught = reduce(opened, 'p2', { type: 'catchUno' });
    expect(caught.ok).toBe(true);
    if (!caught.ok) return;
    expect(caught.state.unoWindow).toBeNull();
    expect(caught.state.jumpInOpen).toBe(false);
    expect(caught.state.players[0].hand).toHaveLength(3);
    expect(opened).toEqual(snapshot);

    const jump = reduce(caught.state, 'p3', { type: 'playCard', cardId: p3Card.id });
    expect(jump.ok).toBe(false);
    if (!jump.ok) expect(jump.error.code).toBe('illegal_action');
  });

  it('closes an open jump-in window when arming or idempotently calling UNO', () => {
    const p1Cards = [card('red', 'number', 5), card('green', 'number', 1)];
    const state = makeTable({
      hands: {
        p1: p1Cards,
        p2: [card('yellow', 'number', 1)],
        p3: [card('blue', 'number', 2)],
      },
      top: card('red', 'number', 7),
      currentPlayerId: 'p1',
      jumpInOpen: true,
      config: { jumpIn: true },
    });
    const snapshot = structuredClone(state);

    const armed = reduce(state, 'p1', { type: 'callUno' });
    expect(armed.ok).toBe(true);
    if (!armed.ok) return;
    expect(armed.state.armedUno).toBe(true);
    expect(armed.state.jumpInOpen).toBe(false);
    expect(armed.events).toEqual([{ type: 'unoArmed', playerId: 'p1' }]);
    expect(state).toEqual(snapshot);

    const idempotent = structuredClone(armed.state);
    idempotent.jumpInOpen = true;
    const again = reduce(idempotent, 'p1', { type: 'callUno' });
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.state.armedUno).toBe(true);
    expect(again.state.jumpInOpen).toBe(false);
    expect(again.events).toEqual([]);
  });

  it('keeps the jump-in window open when callUno or catchUno fails', () => {
    const p1Card = card('red', 'number', 9);
    const p1Extra = card('green', 'number', 1);
    const state = makeTable({
      hands: {
        p1: [p1Card, p1Extra],
        p2: [card('yellow', 'number', 1)],
        p3: [card('red', 'number', 9)],
      },
      top: card('blue', 'number', 9),
      config: { jumpIn: true },
    });
    const played = reduce(state, 'p1', { type: 'playCard', cardId: p1Card.id });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    const opened = played.state;
    expect(opened.unoWindow).toEqual({ playerId: 'p1' });
    expect(opened.jumpInOpen).toBe(true);
    const snapshot = structuredClone(opened);

    const failedCall = reduce(opened, 'p3', { type: 'callUno' });
    expect(failedCall.ok).toBe(false);
    if (!failedCall.ok) expect(failedCall.error.code).toBe('illegal_action');
    expect(opened).toEqual(snapshot);
    expect(opened.jumpInOpen).toBe(true);

    const failedCatch = reduce(opened, 'p1', { type: 'catchUno' });
    expect(failedCatch.ok).toBe(false);
    if (!failedCatch.ok) expect(failedCatch.error.code).toBe('illegal_action');
    expect(opened).toEqual(snapshot);
    expect(opened.jumpInOpen).toBe(true);
  });

  it('still emits unoCaught when no cards can be drawn', () => {
    const p1Card = card('red', 'number', 7);
    const windowState = makeTable({
      hands: { p1: [p1Card], p2: [card('yellow', 'number', 1)] },
      top: card('blue', 'number', 7),
      unoWindow: { playerId: 'p1' },
    });

    const caught = reduce(windowState, 'p2', { type: 'catchUno' });
    expect(caught.ok).toBe(true);
    if (!caught.ok) return;
    expect(caught.state.unoWindow).toBeNull();
    expect(caught.state.players[0].hand.map((c) => c.id)).toEqual([p1Card.id]);
    expect(caught.events.some((event) => event.type === 'cardsDrawn')).toBe(false);
    expect(caught.events).toContainEqual({
      type: 'unoCaught',
      targetId: 'p1',
      catcherId: 'p2',
      count: 2,
    });
  });

  it('does not open a window when the play ends the round', () => {
    const red7 = card('red', 'number', 7);
    const state = makeTable({
      hands: { p1: [red7], p2: [card('yellow', 'number', 1)] },
      top: card('blue', 'number', 7),
    });

    const played = reduce(state, 'p1', { type: 'playCard', cardId: red7.id });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    expect(played.state.phase).toBe('matchOver');
    expect(played.state.unoWindow).toBeNull();
    expect(played.state.armedUno).toBe(false);
    expect(played.events.some((event) => event.type === 'unoWindowOpened')).toBe(false);
  });
});

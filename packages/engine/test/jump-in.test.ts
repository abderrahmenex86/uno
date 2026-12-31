import { describe, expect, it } from 'vitest';
import { makeConfig, playableCardIds, reduce } from '../src/index';
import type { EngineEvent, GameState } from '../src/index';
import { isJumpInEligibleCard } from '../src/matching';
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

function cardPlayedEvents(events: EngineEvent[]): Extract<EngineEvent, { type: 'cardPlayed' }>[] {
  return events.filter(
    (event): event is Extract<EngineEvent, { type: 'cardPlayed' }> => event.type === 'cardPlayed',
  );
}

describe('isJumpInEligibleCard', () => {
  it('accepts numbers, Skip, and Reverse but rejects 7/0 while 7-0 is enabled', () => {
    const off = makeConfig({ sevenZero: false });
    expect(isJumpInEligibleCard(card('red', 'number', 9), off)).toBe(true);
    expect(isJumpInEligibleCard(card('red', 'number', 7), off)).toBe(true);
    expect(isJumpInEligibleCard(card('red', 'number', 0), off)).toBe(true);
    expect(isJumpInEligibleCard(card('blue', 'skip'), off)).toBe(true);
    expect(isJumpInEligibleCard(card('green', 'reverse'), off)).toBe(true);
    expect(isJumpInEligibleCard(card('red', 'draw2'), off)).toBe(false);
    expect(isJumpInEligibleCard(card(null, 'wild'), off)).toBe(false);
    expect(isJumpInEligibleCard(card(null, 'wild4'), off)).toBe(false);

    const on = makeConfig({ sevenZero: true });
    expect(isJumpInEligibleCard(card('red', 'number', 9), on)).toBe(true);
    expect(isJumpInEligibleCard(card('red', 'number', 7), on)).toBe(false);
    expect(isJumpInEligibleCard(card('red', 'number', 0), on)).toBe(false);
    expect(isJumpInEligibleCard(card('blue', 'skip'), on)).toBe(true);
    expect(isJumpInEligibleCard(card('green', 'reverse'), on)).toBe(true);
    expect(isJumpInEligibleCard(card('red', 'draw2'), on)).toBe(false);
    expect(isJumpInEligibleCard(card(null, 'wild'), on)).toBe(false);
    expect(isJumpInEligibleCard(card(null, 'wild4'), on)).toBe(false);
  });
});

describe('jump-in house rule', () => {
  it('opens the window and lets another player jump in with an identical card', () => {
    const red9a = card('red', 'number', 9);
    const green1 = card('green', 'number', 1);
    const red9b = card('red', 'number', 9);
    const yellow1 = card('yellow', 'number', 1);
    const red9c = card('red', 'number', 9);
    const blue2 = card('blue', 'number', 2);
    const red3 = card('red', 'number', 3);
    const state = makeTable({
      hands: {
        p1: [red9a, green1],
        p2: [red9b, yellow1],
        p3: [red9c, blue2],
        p4: [red3],
      },
      top: card('blue', 'number', 9),
      config: { jumpIn: true },
    });
    const snapshot = structuredClone(state);

    const played = reduce(state, 'p1', { type: 'playCard', cardId: red9a.id });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    const opened = played.state;
    expect(state).toEqual(snapshot);
    expect(opened.jumpInOpen).toBe(true);
    expect(opened.lastActorId).toBe('p1');
    expect(opened.currentPlayerId).toBe('p2');
    expect(opened.activeColor).toBe('red');
    expect(topId(opened)).toBe(red9a.id);
    expect(handIds(opened, 'p1')).toEqual([green1.id]);
    expect(playableCardIds(opened, 'p3')).toEqual([red9c.id]);
    expect(playableCardIds(opened, 'p1')).toEqual([]);
    expect(playableCardIds(opened, 'p4')).toEqual([]);

    const openedSnapshot = structuredClone(opened);
    const jumped = reduce(opened, 'p3', { type: 'playCard', cardId: red9c.id });
    expect(jumped.ok).toBe(true);
    if (!jumped.ok) return;
    const next = jumped.state;
    expect(opened).toEqual(openedSnapshot);
    expect(next.jumpInOpen).toBe(true);
    expect(next.lastActorId).toBe('p3');
    expect(next.currentPlayerId).toBe('p4');
    expect(next.activeColor).toBe('red');
    expect(next.direction).toBe(1);
    expect(topId(next)).toBe(red9c.id);
    expect(handIds(next, 'p3')).toEqual([blue2.id]);
    expect(handIds(next, 'p2')).toEqual([red9b.id, yellow1.id]);
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(next.phase).toBe('playing');
    expect(jumped.events).toContainEqual({
      type: 'cardPlayed',
      playerId: 'p3',
      card: red9c,
      jumpIn: true,
    });
    expect(jumped.events).toContainEqual({ type: 'turnChanged', currentPlayerId: 'p4' });
  });

  it('rejects invalid out-of-turn plays without mutating state and lets the current player play normally', () => {
    const red9a = card('red', 'number', 9);
    const red9p1 = card('red', 'number', 9);
    const red9b = card('red', 'number', 9);
    const yellow1 = card('yellow', 'number', 1);
    const red8 = card('red', 'number', 8);
    const blue9 = card('blue', 'number', 9);
    const green1 = card('green', 'number', 1);
    const top = card('blue', 'number', 9);
    const state = makeTable({
      hands: {
        p1: [red9a, red9p1],
        p2: [red9b, yellow1],
        p3: [red8, blue9],
        p4: [green1],
      },
      top,
      config: { jumpIn: true },
    });

    const played = reduce(state, 'p1', { type: 'playCard', cardId: red9a.id });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    const opened = played.state;
    expect(opened.jumpInOpen).toBe(true);
    expect(opened.unoWindow).toEqual({ playerId: 'p1' });
    const snapshot = structuredClone(opened);

    const wrongValue = reduce(opened, 'p3', { type: 'playCard', cardId: red8.id });
    expect(wrongValue.ok).toBe(false);
    if (!wrongValue.ok) expect(wrongValue.error.code).toBe('illegal_action');
    expect(opened).toEqual(snapshot);

    const wrongColor = reduce(opened, 'p3', { type: 'playCard', cardId: blue9.id });
    expect(wrongColor.ok).toBe(false);
    if (!wrongColor.ok) expect(wrongColor.error.code).toBe('illegal_action');
    expect(opened).toEqual(snapshot);

    const lastActor = reduce(opened, 'p1', { type: 'playCard', cardId: red9p1.id });
    expect(lastActor.ok).toBe(false);
    if (!lastActor.ok) expect(lastActor.error.code).toBe('illegal_action');
    expect(opened).toEqual(snapshot);
    expect(opened.unoWindow).toEqual({ playerId: 'p1' });
    expect(opened.jumpInOpen).toBe(true);

    const currentPlay = reduce(opened, 'p2', { type: 'playCard', cardId: red9b.id });
    expect(currentPlay.ok).toBe(true);
    if (!currentPlay.ok) return;
    const next = currentPlay.state;
    expect(next.currentPlayerId).toBe('p3');
    expect(next.lastActorId).toBe('p2');
    expect(next.jumpInOpen).toBe(true);
    expect(next.unoWindow).toEqual({ playerId: 'p2' });
    const cardPlayed = cardPlayedEvents(currentPlay.events);
    expect(cardPlayed).toEqual([
      { type: 'cardPlayed', playerId: 'p2', card: red9b },
    ]);
    expect(cardPlayed[0]).not.toHaveProperty('jumpIn');
  });

  it('does not open the window when jump-in is disabled', () => {
    const red9 = card('red', 'number', 9);
    const green1 = card('green', 'number', 1);
    const yellow1 = card('yellow', 'number', 1);
    const red9p3 = card('red', 'number', 9);
    const blue2 = card('blue', 'number', 2);
    const state = makeTable({
      hands: { p1: [red9, green1], p2: [yellow1], p3: [red9p3, blue2], p4: [card('green', 'number', 4)] },
      top: card('blue', 'number', 9),
    });

    const played = reduce(state, 'p1', { type: 'playCard', cardId: red9.id });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    const next = played.state;
    expect(next.jumpInOpen).toBe(false);
    expect(playableCardIds(next, 'p3')).toEqual([]);
    const snapshot = structuredClone(next);

    const attempted = reduce(next, 'p3', { type: 'playCard', cardId: red9p3.id });
    expect(attempted.ok).toBe(false);
    if (!attempted.ok) expect(attempted.error.code).toBe('illegal_action');
    expect(next).toEqual(snapshot);
  });

  it('closes the window when the current player draws', () => {
    const red9a = card('red', 'number', 9);
    const green1 = card('green', 'number', 1);
    const green2 = card('green', 'number', 2);
    const yellow4 = card('yellow', 'number', 4);
    const red9p3 = card('red', 'number', 9);
    const blue2 = card('blue', 'number', 2);
    const red9p4 = card('red', 'number', 9);
    const state = makeTable({
      hands: {
        p1: [red9a, green1],
        p2: [green2],
        p3: [red9p3, blue2],
        p4: [red9p4],
      },
      top: card('blue', 'number', 9),
      drawPile: [yellow4],
      config: { jumpIn: true },
    });

    const played = reduce(state, 'p1', { type: 'playCard', cardId: red9a.id });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    expect(played.state.jumpInOpen).toBe(true);
    expect(played.state.currentPlayerId).toBe('p2');

    const drawn = reduce(played.state, 'p2', { type: 'drawCard' });
    expect(drawn.ok).toBe(true);
    if (!drawn.ok) return;
    const next = drawn.state;
    expect(handIds(next, 'p2')).toEqual([green2.id, yellow4.id]);
    expect(next.currentPlayerId).toBe('p3');
    expect(next.jumpInOpen).toBe(false);
    expect(next.unoWindow).toBeNull();
    // p3 is now the current player; p4 is still out of turn and holds an identical red 9.
    expect(playableCardIds(next, 'p4')).toEqual([]);
    const snapshot = structuredClone(next);

    const attempted = reduce(next, 'p4', { type: 'playCard', cardId: red9p4.id });
    expect(attempted.ok).toBe(false);
    if (!attempted.ok) expect(attempted.error.code).toBe('illegal_action');
    expect(next).toEqual(snapshot);
  });

  it('applies Skip from the jumper seat', () => {
    const blueSkip = card('blue', 'skip');
    const red1 = card('red', 'number', 1);
    const blueSkipB = card('blue', 'skip');
    const green1 = card('green', 'number', 1);
    const yellow1 = card('yellow', 'number', 1);
    const green3 = card('green', 'number', 3);
    const state = makeTable({
      hands: {
        p1: [blueSkip, red1],
        p2: [blueSkipB, green1],
        p3: [yellow1],
        p4: [green3],
      },
      top: card('blue', 'number', 7),
      config: { jumpIn: true },
    });

    const played = reduce(state, 'p1', { type: 'playCard', cardId: blueSkip.id });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    const opened = played.state;
    expect(opened.currentPlayerId).toBe('p3');
    expect(opened.jumpInOpen).toBe(true);
    expect(opened.lastActorId).toBe('p1');
    expect(playableCardIds(opened, 'p2')).toEqual([blueSkipB.id]);

    const snapshot = structuredClone(opened);
    const jumped = reduce(opened, 'p2', { type: 'playCard', cardId: blueSkipB.id });
    expect(jumped.ok).toBe(true);
    if (!jumped.ok) return;
    const next = jumped.state;
    expect(opened).toEqual(snapshot);
    expect(next.currentPlayerId).toBe('p4');
    expect(next.jumpInOpen).toBe(true);
    expect(next.lastActorId).toBe('p2');
    expect(next.activeColor).toBe('blue');
    expect(topId(next)).toBe(blueSkipB.id);
    expect(handIds(next, 'p2')).toEqual([green1.id]);
    expect(jumped.events).toContainEqual({
      type: 'cardPlayed',
      playerId: 'p2',
      card: blueSkipB,
      jumpIn: true,
    });
    expect(jumped.events).toContainEqual({ type: 'turnChanged', currentPlayerId: 'p4' });
  });

  it('applies Reverse from the jumper seat in four and two player games', () => {
    const blueReverse = card('blue', 'reverse');
    const red1 = card('red', 'number', 1);
    const green1 = card('green', 'number', 1);
    const blueReverseB = card('blue', 'reverse');
    const green2 = card('green', 'number', 2);
    const green3 = card('green', 'number', 3);
    const state = makeTable({
      hands: {
        p1: [blueReverse, red1],
        p2: [green1],
        p3: [blueReverseB, green2],
        p4: [green3],
      },
      top: card('blue', 'number', 7),
      config: { jumpIn: true },
    });

    const played = reduce(state, 'p1', { type: 'playCard', cardId: blueReverse.id });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    const opened = played.state;
    expect(opened.direction).toBe(-1);
    expect(opened.currentPlayerId).toBe('p4');
    expect(opened.jumpInOpen).toBe(true);
    expect(opened.lastActorId).toBe('p1');

    const jumped = reduce(opened, 'p3', { type: 'playCard', cardId: blueReverseB.id });
    expect(jumped.ok).toBe(true);
    if (!jumped.ok) return;
    const next = jumped.state;
    expect(next.direction).toBe(1);
    expect(next.currentPlayerId).toBe('p4');
    expect(next.jumpInOpen).toBe(true);
    expect(next.lastActorId).toBe('p3');

    const reverseC = card('blue', 'reverse');
    const red2 = card('red', 'number', 2);
    const reverseD = card('blue', 'reverse');
    const yellow1 = card('yellow', 'number', 1);
    const twoPlayer = makeTable({
      hands: {
        p1: [reverseC, red2],
        p2: [reverseD, yellow1],
      },
      top: card('blue', 'number', 7),
      config: { jumpIn: true },
    });
    const lead = reduce(twoPlayer, 'p1', { type: 'playCard', cardId: reverseC.id });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;
    expect(lead.state.direction).toBe(-1);
    expect(lead.state.currentPlayerId).toBe('p1');
    expect(lead.state.jumpInOpen).toBe(true);
    expect(lead.state.lastActorId).toBe('p1');

    const twoPlayerSnapshot = structuredClone(lead.state);
    const jump = reduce(lead.state, 'p2', { type: 'playCard', cardId: reverseD.id });
    expect(jump.ok).toBe(true);
    if (!jump.ok) return;
    expect(lead.state).toEqual(twoPlayerSnapshot);
    expect(jump.state.direction).toBe(1);
    expect(jump.state.currentPlayerId).toBe('p2');
    expect(jump.state.lastActorId).toBe('p2');
    expect(jump.state.jumpInOpen).toBe(true);
    expect(handIds(jump.state, 'p2')).toEqual([yellow1.id]);
    expect(jump.events).toContainEqual({
      type: 'cardPlayed',
      playerId: 'p2',
      card: reverseD,
      jumpIn: true,
    });
  });

  it('allows chained jump-ins', () => {
    const red9a = card('red', 'number', 9);
    const green1 = card('green', 'number', 1);
    const red9b = card('red', 'number', 9);
    const yellow1 = card('yellow', 'number', 1);
    const red9c = card('red', 'number', 9);
    const blue3 = card('blue', 'number', 3);
    const blue2 = card('blue', 'number', 2);
    const state = makeTable({
      hands: {
        p1: [red9a, green1],
        p2: [red9b, yellow1],
        p3: [red9c, blue3],
        p4: [blue2],
      },
      top: card('blue', 'number', 9),
      config: { jumpIn: true },
    });

    const first = reduce(state, 'p1', { type: 'playCard', cardId: red9a.id });
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const second = reduce(first.state, 'p3', { type: 'playCard', cardId: red9c.id });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.state.currentPlayerId).toBe('p4');
    expect(second.state.lastActorId).toBe('p3');
    expect(second.state.jumpInOpen).toBe(true);
    expect(playableCardIds(second.state, 'p2')).toEqual([red9b.id]);
    expect(playableCardIds(second.state, 'p3')).toEqual([]);

    const third = reduce(second.state, 'p2', { type: 'playCard', cardId: red9b.id });
    expect(third.ok).toBe(true);
    if (!third.ok) return;
    expect(third.state.currentPlayerId).toBe('p3');
    expect(third.state.lastActorId).toBe('p2');
    expect(third.state.jumpInOpen).toBe(true);
    expect(topId(third.state)).toBe(red9b.id);
    expect(handIds(third.state, 'p2')).toEqual([yellow1.id]);
    expect(cardPlayedEvents(third.events)).toEqual([
      { type: 'cardPlayed', playerId: 'p2', card: red9b, jumpIn: true },
    ]);
    expect(third.events).toContainEqual({ type: 'turnChanged', currentPlayerId: 'p3' });
  });

  it('never opens the window for Draw Two', () => {
    const blueDraw2 = card('blue', 'draw2');
    const red1 = card('red', 'number', 1);
    const green1 = card('green', 'number', 1);
    const blue2 = card('blue', 'number', 2);
    const blueDraw2p4 = card('blue', 'draw2');
    const green3 = card('green', 'number', 3);
    const state = makeTable({
      hands: {
        p1: [blueDraw2, red1],
        p2: [green1],
        p3: [blue2],
        p4: [blueDraw2p4, green3],
      },
      top: card('blue', 'number', 7),
      drawPile: [card('yellow', 'number', 4), card('yellow', 'number', 5)],
      config: { jumpIn: true },
    });

    const played = reduce(state, 'p1', { type: 'playCard', cardId: blueDraw2.id });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    const pendingState = played.state;
    expect(pendingState.jumpInOpen).toBe(false);
    expect(pendingState.currentPlayerId).toBe('p2');
    expect(pendingState.pending).toEqual({
      kind: 'penalty',
      responderId: 'p2',
      count: 2,
      topKind: 'draw2',
    });
    expect(handIds(pendingState, 'p2')).toHaveLength(1);
    expect(playableCardIds(pendingState, 'p4')).toEqual([]);

    const accepted = reduce(pendingState, 'p2', { type: 'acceptPenalty' });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    const next = accepted.state;
    expect(next.jumpInOpen).toBe(false);
    expect(next.currentPlayerId).toBe('p3');
    expect(next.pending).toBeNull();
    expect(handIds(next, 'p2')).toHaveLength(3);
    expect(playableCardIds(next, 'p4')).toEqual([]);
    const snapshot = structuredClone(next);

    const attempted = reduce(next, 'p4', { type: 'playCard', cardId: blueDraw2p4.id });
    expect(attempted.ok).toBe(false);
    if (!attempted.ok) expect(attempted.error.code).toBe('illegal_action');
    expect(next).toEqual(snapshot);
  });

  it('never opens the window for Wild and a normal Wild play replaces an open window', () => {
    const red9 = card('red', 'number', 9);
    const green1 = card('green', 'number', 1);
    const wild = card(null, 'wild');
    const yellow1 = card('yellow', 'number', 1);
    const blue2 = card('blue', 'number', 2);
    const wildp4 = card(null, 'wild');
    const green3 = card('green', 'number', 3);
    const state = makeTable({
      hands: {
        p1: [red9, green1],
        p2: [wild, yellow1],
        p3: [blue2],
        p4: [wildp4, green3],
      },
      top: card('blue', 'number', 9),
      config: { jumpIn: true },
    });

    const opened = reduce(state, 'p1', { type: 'playCard', cardId: red9.id });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.state.jumpInOpen).toBe(true);
    expect(opened.state.lastActorId).toBe('p1');

    const played = reduce(opened.state, 'p2', {
      type: 'playCard',
      cardId: wild.id,
      chosenColor: 'green',
    });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    const next = played.state;
    expect(next.jumpInOpen).toBe(false);
    expect(next.lastActorId).toBe('p2');
    expect(next.activeColor).toBe('green');
    expect(next.currentPlayerId).toBe('p3');
    expect(handIds(next, 'p1')).toEqual([green1.id]);
    expect(next.unoWindow).toEqual({ playerId: 'p2' });
    expect(playableCardIds(next, 'p4')).toEqual([]);
    const snapshot = structuredClone(next);

    const attempted = reduce(next, 'p4', { type: 'playCard', cardId: wildp4.id });
    expect(attempted.ok).toBe(false);
    if (!attempted.ok) expect(attempted.error.code).toBe('illegal_action');
    expect(next).toEqual(snapshot);
    expect(next.unoWindow).toEqual({ playerId: 'p2' });
  });

  it('never opens the window for Wild Draw Four when challenge is off', () => {
    const wild4 = card(null, 'wild4');
    const red1 = card('red', 'number', 1);
    const green1 = card('green', 'number', 1);
    const blue2 = card('blue', 'number', 2);
    const wild4p4 = card(null, 'wild4');
    const green3 = card('green', 'number', 3);
    const state = makeTable({
      hands: {
        p1: [wild4, red1],
        p2: [green1],
        p3: [blue2],
        p4: [wild4p4, green3],
      },
      top: card('blue', 'number', 7),
      drawPile: [
        card('yellow', 'number', 1),
        card('yellow', 'number', 2),
        card('yellow', 'number', 3),
        card('yellow', 'number', 4),
      ],
      config: { jumpIn: true, challengeWild4: false },
    });

    const played = reduce(state, 'p1', {
      type: 'playCard',
      cardId: wild4.id,
      chosenColor: 'green',
    });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    const pendingState = played.state;
    expect(pendingState.jumpInOpen).toBe(false);
    expect(pendingState.currentPlayerId).toBe('p2');
    expect(pendingState.pending).toEqual({
      kind: 'penalty',
      responderId: 'p2',
      count: 4,
      topKind: 'wild4',
    });
    expect(handIds(pendingState, 'p2')).toHaveLength(1);
    expect(playableCardIds(pendingState, 'p4')).toEqual([]);

    const accepted = reduce(pendingState, 'p2', { type: 'acceptPenalty' });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    const next = accepted.state;
    expect(next.jumpInOpen).toBe(false);
    expect(next.currentPlayerId).toBe('p3');
    expect(next.pending).toBeNull();
    expect(handIds(next, 'p2')).toHaveLength(5);
    expect(playableCardIds(next, 'p4')).toEqual([]);
    const snapshot = structuredClone(next);

    const attempted = reduce(next, 'p4', { type: 'playCard', cardId: wild4p4.id });
    expect(attempted.ok).toBe(false);
    if (!attempted.ok) expect(attempted.error.code).toBe('illegal_action');
    expect(next).toEqual(snapshot);
  });

  it('never offers 7 or 0 while 7-0 is enabled, but allows them when it is off', () => {
    const red7a = card('red', 'number', 7);
    const blue2 = card('blue', 'number', 2);
    const green1 = card('green', 'number', 1);
    const red7p3 = card('red', 'number', 7);
    const green3 = card('green', 'number', 3);
    const blue4 = card('blue', 'number', 4);
    const top = card('red', 'number', 5);

    const sevenZeroOn = makeTable({
      hands: {
        p1: [red7a, blue2],
        p2: [green1],
        p3: [red7p3, green3],
        p4: [blue4],
      },
      top,
      config: { jumpIn: true, sevenZero: true },
    });
    const playedOn = reduce(sevenZeroOn, 'p1', {
      type: 'playCard',
      cardId: red7a.id,
      swapTargetId: 'p2',
    });
    expect(playedOn.ok).toBe(true);
    if (!playedOn.ok) return;
    const nextOn = playedOn.state;
    expect(nextOn.jumpInOpen).toBe(false);
    expect(nextOn.lastActorId).toBe('p1');
    expect(nextOn.currentPlayerId).toBe('p2');
    const onSnapshot = structuredClone(nextOn);

    const rejected = reduce(nextOn, 'p3', { type: 'playCard', cardId: red7p3.id });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.error.code).toBe('illegal_action');
    expect(nextOn).toEqual(onSnapshot);

    const sevenZeroOff = makeTable({
      hands: {
        p1: [red7a, blue2],
        p2: [green1],
        p3: [red7p3, green3],
        p4: [blue4],
      },
      top,
      config: { jumpIn: true, sevenZero: false },
    });
    const playedOff = reduce(sevenZeroOff, 'p1', { type: 'playCard', cardId: red7a.id });
    expect(playedOff.ok).toBe(true);
    if (!playedOff.ok) return;
    const nextOff = playedOff.state;
    expect(nextOff.jumpInOpen).toBe(true);
    expect(nextOff.lastActorId).toBe('p1');
    expect(nextOff.currentPlayerId).toBe('p2');
    expect(playableCardIds(nextOff, 'p3')).toEqual([red7p3.id]);

    const jumped = reduce(nextOff, 'p3', { type: 'playCard', cardId: red7p3.id });
    expect(jumped.ok).toBe(true);
    if (!jumped.ok) return;
    expect(jumped.state.currentPlayerId).toBe('p4');
    expect(jumped.state.lastActorId).toBe('p3');
    expect(jumped.state.jumpInOpen).toBe(true);
    expect(handIds(jumped.state, 'p3')).toEqual([green3.id]);
    expect(jumped.events).toContainEqual({
      type: 'cardPlayed',
      playerId: 'p3',
      card: red7p3,
      jumpIn: true,
    });
  });

  it('stays closed while a penalty is pending', () => {
    const blueDraw2 = card('blue', 'draw2');
    const red1 = card('red', 'number', 1);
    const redDraw2 = card('red', 'draw2');
    const green1 = card('green', 'number', 1);
    const blueDraw2p3 = card('blue', 'draw2');
    const blue2 = card('blue', 'number', 2);
    const state = makeTable({
      hands: {
        p1: [blueDraw2, red1],
        p2: [redDraw2, green1],
        p3: [blueDraw2p3, blue2],
        p4: [card('green', 'number', 3)],
      },
      top: card('blue', 'number', 7),
      config: { jumpIn: true, stackDraw2: true },
    });

    const played = reduce(state, 'p1', { type: 'playCard', cardId: blueDraw2.id });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    const next = played.state;
    expect(next.pending).toEqual({
      kind: 'penalty',
      responderId: 'p2',
      count: 2,
      topKind: 'draw2',
    });
    expect(next.currentPlayerId).toBe('p2');
    expect(next.jumpInOpen).toBe(false);
    expect(playableCardIds(next, 'p3')).toEqual([]);
    const snapshot = structuredClone(next);

    const attempted = reduce(next, 'p3', { type: 'playCard', cardId: blueDraw2p3.id });
    expect(attempted.ok).toBe(false);
    if (!attempted.ok) expect(attempted.error.code).toBe('illegal_action');
    expect(next).toEqual(snapshot);
  });

  it('ends the round when a player jumps in with their last card', () => {
    const red9a = card('red', 'number', 9);
    const green1 = card('green', 'number', 1);
    const yellow1 = card('yellow', 'number', 1);
    const red9c = card('red', 'number', 9);
    const blue2 = card('blue', 'number', 2);
    const state = makeTable({
      hands: {
        p1: [red9a, green1],
        p2: [yellow1],
        p3: [red9c],
        p4: [blue2],
      },
      top: card('blue', 'number', 9),
      config: { jumpIn: true },
    });

    const opened = reduce(state, 'p1', { type: 'playCard', cardId: red9a.id });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;

    const jumped = reduce(opened.state, 'p3', { type: 'playCard', cardId: red9c.id });
    expect(jumped.ok).toBe(true);
    if (!jumped.ok) return;
    const next = jumped.state;
    expect(next.phase).toBe('matchOver');
    expect(next.phase).not.toBe('playing');
    expect(next.jumpInOpen).toBe(false);
    expect(next.unoWindow).toBeNull();
    expect(handIds(next, 'p3')).toEqual([]);
    expect(topId(next)).toBe(red9c.id);
    expect(next.roundResult).toMatchObject({
      round: 1,
      winnerId: 'p3',
      roundPoints: 1 + 1 + 2,
      matchWinnerId: 'p3',
    });
    expect(next.roundResult?.scores.p3).toBe(4);
    expect(jumped.events).toContainEqual({
      type: 'cardPlayed',
      playerId: 'p3',
      card: red9c,
      jumpIn: true,
    });
    expect(jumped.events).toContainEqual({
      type: 'roundEnded',
      result: structuredClone(jumped.state.roundResult!),
    });
    expect(jumped.events.some((event) => event.type === 'turnChanged')).toBe(false);
  });

  it('opens the UNO window when a jump-in leaves the jumper with one card', () => {
    const red9a = card('red', 'number', 9);
    const green1 = card('green', 'number', 1);
    const yellow1 = card('yellow', 'number', 1);
    const red9c = card('red', 'number', 9);
    const blue2 = card('blue', 'number', 2);
    const green5 = card('green', 'number', 5);
    const state = makeTable({
      hands: {
        p1: [red9a, green1],
        p2: [yellow1],
        p3: [red9c, blue2],
        p4: [green5],
      },
      top: card('blue', 'number', 9),
      drawPile: [card('yellow', 'number', 4), card('green', 'number', 3)],
      config: { jumpIn: true },
    });

    const opened = reduce(state, 'p1', { type: 'playCard', cardId: red9a.id });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;

    const jumped = reduce(opened.state, 'p3', { type: 'playCard', cardId: red9c.id });
    expect(jumped.ok).toBe(true);
    if (!jumped.ok) return;
    const next = jumped.state;
    expect(handIds(next, 'p3')).toEqual([blue2.id]);
    expect(next.unoWindow).toEqual({ playerId: 'p3' });
    expect(next.currentPlayerId).toBe('p4');
    expect(next.lastActorId).toBe('p3');
    expect(next.jumpInOpen).toBe(true);
    expect(jumped.events).toContainEqual({ type: 'unoWindowOpened', playerId: 'p3' });
    expect(jumped.events.some((event) => event.type === 'unoCalled')).toBe(false);

    const snapshot = structuredClone(next);
    const caught = reduce(next, 'p2', { type: 'catchUno' });
    expect(caught.ok).toBe(true);
    if (!caught.ok) return;
    expect(next).toEqual(snapshot);
    expect(handIds(caught.state, 'p3')).toHaveLength(3);
    expect(caught.state.unoWindow).toBeNull();
    expect(caught.events).toContainEqual({
      type: 'unoCaught',
      targetId: 'p3',
      catcherId: 'p2',
      count: 2,
    });
  });

  it('rejects jump-ins during pending color choice and post-draw decisions', () => {
    const chooseState = makeTable({
      hands: {
        p1: [card('red', 'number', 9), card('blue', 'number', 2)],
        p2: [card('green', 'number', 1)],
        p3: [card('red', 'number', 9), card('blue', 'number', 3)],
      },
      top: card('red', 'number', 9),
      activeColor: null,
      pending: { kind: 'chooseColor', playerId: 'p1' },
      currentPlayerId: 'p1',
      jumpInOpen: true,
      lastActorId: 'p1',
    });
    const chooseSnapshot = structuredClone(chooseState);
    expect(playableCardIds(chooseState, 'p3')).toEqual([]);
    const chooseAttempt = reduce(chooseState, 'p3', {
      type: 'playCard',
      cardId: handIds(chooseState, 'p3')[0],
    });
    expect(chooseAttempt.ok).toBe(false);
    if (!chooseAttempt.ok) expect(chooseAttempt.error.code).toBe('illegal_action');
    expect(chooseState).toEqual(chooseSnapshot);

    const postDrawState = makeTable({
      hands: {
        p1: [card('blue', 'number', 2), card('green', 'number', 1)],
        p2: [card('yellow', 'number', 1)],
        p3: [card('red', 'number', 9), card('blue', 'number', 3)],
      },
      top: card('red', 'number', 9),
      activeColor: 'red',
      currentPlayerId: 'p1',
      turn: { hasDrawn: true, drawnCardId: 'x' },
      jumpInOpen: true,
      lastActorId: 'p1',
    });
    const postDrawSnapshot = structuredClone(postDrawState);
    expect(playableCardIds(postDrawState, 'p3')).toEqual([]);
    const postDrawAttempt = reduce(postDrawState, 'p3', {
      type: 'playCard',
      cardId: handIds(postDrawState, 'p3')[0],
    });
    expect(postDrawAttempt.ok).toBe(false);
    if (!postDrawAttempt.ok) expect(postDrawAttempt.error.code).toBe('illegal_action');
    expect(postDrawState).toEqual(postDrawSnapshot);
  });

  it('closes the window on pass, penalty accept, challenge, color choice, and stack plays', () => {
    const passBase = makeTable({
      hands: {
        p1: [card('red', 'number', 1), card('blue', 'number', 2)],
        p2: [card('yellow', 'number', 3)],
      },
      top: card('blue', 'number', 7),
      turn: { hasDrawn: true, drawnCardId: 'drawn' },
      jumpInOpen: true,
      lastActorId: 'p2',
    });
    const passed = reduce(passBase, 'p1', { type: 'passTurn' });
    expect(passed.ok).toBe(true);
    if (passed.ok) expect(passed.state.jumpInOpen).toBe(false);

    const wild = card(null, 'wild');
    const chooseBase = makeTable({
      hands: {
        p1: [card('red', 'number', 1), card('blue', 'number', 2)],
        p2: [card('yellow', 'number', 3)],
      },
      top: wild,
      activeColor: null,
      pending: { kind: 'chooseColor', playerId: 'p1' },
      currentPlayerId: 'p1',
      jumpInOpen: true,
      lastActorId: 'p2',
    });
    const chosen = reduce(chooseBase, 'p1', { type: 'chooseColor', color: 'green' });
    expect(chosen.ok).toBe(true);
    if (chosen.ok) expect(chosen.state.jumpInOpen).toBe(false);

    const acceptBase = makeTable({
      hands: {
        p1: [card('green', 'number', 1)],
        p2: [card('red', 'number', 1), card('yellow', 'number', 2)],
      },
      top: card('blue', 'draw2'),
      activeColor: 'blue',
      pending: { kind: 'penalty', responderId: 'p2', count: 2, topKind: 'draw2' },
      currentPlayerId: 'p2',
      jumpInOpen: true,
      lastActorId: 'p1',
      drawPile: [card('green', 'number', 3), card('green', 'number', 4)],
    });
    const accepted = reduce(acceptBase, 'p2', { type: 'acceptPenalty' });
    expect(accepted.ok).toBe(true);
    if (accepted.ok) expect(accepted.state.jumpInOpen).toBe(false);

    const challengeBase = makeTable({
      hands: {
        p1: [card('red', 'number', 1), card('blue', 'number', 2)],
        p2: [card('yellow', 'number', 3), card('green', 'number', 4)],
      },
      top: card(null, 'wild4'),
      activeColor: 'blue',
      pending: {
        kind: 'penalty',
        responderId: 'p2',
        count: 4,
        topKind: 'wild4',
        challenge: { sourceId: 'p1', guilty: false },
      },
      currentPlayerId: 'p2',
      jumpInOpen: true,
      lastActorId: 'p1',
      drawPile: Array.from({ length: 6 }, (_, index) =>
        card('green', 'number', ((index + 5) % 9) + 1),
      ),
    });
    const challenged = reduce(challengeBase, 'p2', { type: 'challengeWild4' });
    expect(challenged.ok).toBe(true);
    if (challenged.ok) expect(challenged.state.jumpInOpen).toBe(false);

    const blueStack = card('blue', 'draw2');
    const stackBase = makeTable({
      hands: {
        p1: [card('red', 'number', 1)],
        p2: [blueStack, card('green', 'number', 1)],
      },
      top: card('blue', 'draw2'),
      activeColor: 'blue',
      pending: { kind: 'penalty', responderId: 'p2', count: 2, topKind: 'draw2' },
      currentPlayerId: 'p2',
      jumpInOpen: true,
      lastActorId: 'p1',
      drawPile: Array.from({ length: 4 }, (_, index) => card('yellow', 'number', index + 2)),
      config: { stackDraw2: true },
    });
    const stacked = reduce(stackBase, 'p2', { type: 'playCard', cardId: blueStack.id });
    expect(stacked.ok).toBe(true);
    if (stacked.ok) expect(stacked.state.jumpInOpen).toBe(false);
  });
});

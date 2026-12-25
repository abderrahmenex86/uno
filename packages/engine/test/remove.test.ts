import { describe, expect, it } from 'vitest';
import {
  autoPlayActions,
  createMatch,
  makeConfig,
  reduce,
  removePlayer,
  startNextRound,
  toPlayerView,
} from '../src/index';
import { card, makeTable } from './helpers';

describe('removePlayer', () => {
  it('removes a non-current player and shuffles their hand into the draw pile', () => {
    const p1Card = card('yellow', 'number', 1);
    const p2Cards = [card('red', 'number', 2), card('red', 'number', 3)];
    const p3Card = card('green', 'number', 5);
    const drawPile = [card('green', 'number', 4), card('green', 'number', 6)];
    const state = makeTable({
      hands: { p1: [p1Card], p2: p2Cards, p3: [p3Card] },
      top: card('blue', 'number', 7),
      drawPile,
    });
    const snapshot = structuredClone(state);

    const result = removePlayer(state, 'p2');

    expect(result.state.players.map((player) => player.id)).toEqual(['p1', 'p3']);
    expect(result.state.currentPlayerId).toBe('p1');
    expect(result.state.discardPile).toEqual(snapshot.discardPile);
    expect(result.state.drawPile).toHaveLength(4);
    const expectedIds = [...drawPile, ...p2Cards]
      .map((c) => c.id)
      .sort();
    expect(result.state.drawPile.map((c) => c.id).sort()).toEqual(expectedIds);
    expect(result.events).toEqual([{ type: 'playerRemoved', playerId: 'p2' }]);
    expect(result.state.phase).toBe('playing');

    expect(state).toEqual(snapshot);
    expect(state.players).toHaveLength(3);

    const attempt = reduce(result.state, 'p2', { type: 'drawCard' });
    expect(attempt.ok).toBe(false);
    if (!attempt.ok) expect(attempt.error.code).toBe('unknown_player');
  });

  it('passes the turn to the next active player in the reversed direction and clears transient state', () => {
    const p1Card = card('red', 'number', 1);
    const p2Card = card('yellow', 'number', 2);
    const state = makeTable({
      hands: {
        p1: [p1Card],
        p2: [p2Card],
        p3: [card('green', 'number', 3)],
        p4: [card('blue', 'number', 4)],
      },
      top: card('blue', 'number', 7),
      currentPlayerId: 'p1',
      direction: -1,
      turn: { hasDrawn: true, drawnCardId: p2Card.id },
      unoWindow: { playerId: 'p2' },
      armedUno: true,
      jumpInOpen: true,
      lastActorId: 'p1',
    });
    const snapshot = structuredClone(state);

    const result = removePlayer(state, 'p1');
    const next = result.state;

    expect(next.players.map((player) => player.id)).toEqual(['p2', 'p3', 'p4']);
    expect(next.currentPlayerId).toBe('p4');
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(next.unoWindow).toBeNull();
    expect(next.armedUno).toBe(false);
    expect(next.jumpInOpen).toBe(false);
    expect(next.lastActorId).toBeNull();
    expect(next.drawPile.map((c) => c.id)).toEqual([p1Card.id]);
    expect(result.events).toEqual([
      { type: 'playerRemoved', playerId: 'p1' },
      { type: 'turnChanged', currentPlayerId: 'p4' },
    ]);
    expect(state).toEqual(snapshot);
  });

  it('voids a pending penalty when its responder is removed without drawing for anyone', () => {
    const wild4 = card(null, 'wild4');
    const p1Extra = card('blue', 'number', 3);
    const p2Card = card('red', 'number', 1);
    const p3Card = card('green', 'number', 5);
    const state = makeTable({
      hands: { p1: [wild4, p1Extra], p2: [p2Card], p3: [p3Card] },
      top: card('blue', 'number', 7),
    });
    const lead = reduce(state, 'p1', {
      type: 'playCard',
      cardId: wild4.id,
      chosenColor: 'green',
    });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;
    const pendingState = lead.state;
    expect(pendingState.pending).toMatchObject({
      kind: 'penalty',
      responderId: 'p2',
      challenge: { sourceId: 'p1' },
    });
    const snapshot = structuredClone(pendingState);

    const result = removePlayer(pendingState, 'p2');
    const next = result.state;

    expect(next.pending).toBeNull();
    expect(next.currentPlayerId).toBe('p3');
    expect(next.players.find((player) => player.id === 'p3')?.hand).toHaveLength(1);
    expect(next.players.find((player) => player.id === 'p3')?.hand.map((c) => c.id)).toEqual([
      p3Card.id,
    ]);
    expect(next.activeColor).toBe('green');
    expect(next.discardPile[next.discardPile.length - 1].id).toBe(wild4.id);
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(next.drawPile.map((c) => c.id)).toEqual([p2Card.id]);
    expect(result.events).toEqual([
      { type: 'playerRemoved', playerId: 'p2' },
      { type: 'turnChanged', currentPlayerId: 'p3' },
    ]);
    expect(result.events.some((event) => event.type === 'cardsDrawn')).toBe(false);
    expect(pendingState).toEqual(snapshot);
  });

  it('voids a challengeable pending penalty when its source is removed and gives the responder a normal turn', () => {
    const wild4 = card(null, 'wild4');
    const p1Extra = card('blue', 'number', 3);
    const p2Card = card('red', 'number', 1);
    const p3Card = card('red', 'number', 2);
    const state = makeTable({
      hands: { p1: [wild4, p1Extra], p2: [p2Card], p3: [p3Card] },
      top: card('blue', 'number', 7),
    });
    const lead = reduce(state, 'p1', {
      type: 'playCard',
      cardId: wild4.id,
      chosenColor: 'red',
    });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;
    const pendingState = lead.state;
    expect(pendingState.pending).toMatchObject({
      kind: 'penalty',
      responderId: 'p2',
      challenge: { sourceId: 'p1' },
    });
    const snapshot = structuredClone(pendingState);

    const result = removePlayer(pendingState, 'p1');
    const next = result.state;

    expect(next.pending).toBeNull();
    expect(next.currentPlayerId).toBe('p2');
    expect(next.players.find((player) => player.id === 'p2')?.hand).toHaveLength(1);
    expect(next.players.find((player) => player.id === 'p2')?.hand.map((c) => c.id)).toEqual([
      p2Card.id,
    ]);
    expect(next.activeColor).toBe('red');
    expect(next.phase).toBe('playing');
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(next.drawPile.map((c) => c.id)).toEqual([p1Extra.id]);
    expect(result.events).toEqual([
      { type: 'playerRemoved', playerId: 'p1' },
      { type: 'turnChanged', currentPlayerId: 'p2' },
    ]);
    expect(result.events.some((event) => event.type === 'cardsDrawn')).toBe(false);
    expect(pendingState).toEqual(snapshot);
  });

  it('moves a pending color choice to the next clockwise player when the chooser is removed', () => {
    const p2Card = card('yellow', 'number', 2);
    const state = makeTable({
      hands: {
        p1: [card('red', 'number', 1)],
        p2: [p2Card],
        p3: [card('green', 'number', 3)],
        p4: [card('blue', 'number', 4)],
      },
      top: card(null, 'wild'),
      activeColor: null,
      pending: { kind: 'chooseColor', playerId: 'p2' },
      currentPlayerId: 'p2',
      direction: -1,
    });
    const snapshot = structuredClone(state);

    const result = removePlayer(state, 'p2');
    const next = result.state;

    expect(next.players.map((player) => player.id)).toEqual(['p1', 'p3', 'p4']);
    expect(next.pending).toEqual({ kind: 'chooseColor', playerId: 'p3' });
    expect(next.currentPlayerId).toBe('p3');
    expect(next.activeColor).toBeNull();
    expect(next.drawPile.map((c) => c.id)).toEqual([p2Card.id]);
    expect(result.events).toEqual([{ type: 'playerRemoved', playerId: 'p2' }]);
    expect(state).toEqual(snapshot);

    const chosen = reduce(next, 'p3', { type: 'chooseColor', color: 'blue' });
    expect(chosen.ok).toBe(true);
    if (!chosen.ok) return;
    expect(chosen.state.activeColor).toBe('blue');
    expect(chosen.state.pending).toBeNull();
    expect(chosen.events).toEqual([
      { type: 'colorChosen', playerId: 'p3', color: 'blue' },
    ]);
  });

  it('aborts the round when fewer than two players remain', () => {
    const p1Card = card('red', 'number', 1);
    const p2Card = card('yellow', 'number', 2);
    const state = makeTable({
      hands: { p1: [p1Card], p2: [p2Card] },
      top: card(null, 'wild'),
      activeColor: null,
      pending: { kind: 'chooseColor', playerId: 'p2' },
      currentPlayerId: 'p2',
      turn: { hasDrawn: true, drawnCardId: p1Card.id },
      unoWindow: { playerId: 'p2' },
      armedUno: true,
      jumpInOpen: true,
      lastActorId: 'p2',
    });
    const snapshot = structuredClone(state);

    const result = removePlayer(state, 'p2');
    const next = result.state;

    expect(next.phase).toBe('aborted');
    expect(next.players.map((player) => player.id)).toEqual(['p1']);
    expect(next.roundResult).toBeNull();
    expect(next.pending).toBeNull();
    expect(next.currentPlayerId).toBe('p1');
    expect(next.turn).toEqual({ hasDrawn: false, drawnCardId: null });
    expect(next.lastActorId).toBeNull();
    expect(next.unoWindow).toBeNull();
    expect(next.armedUno).toBe(false);
    expect(next.jumpInOpen).toBe(false);
    expect(next.drawPile.map((c) => c.id)).toEqual([p2Card.id]);
    expect(result.events).toEqual([
      { type: 'playerRemoved', playerId: 'p2' },
      { type: 'roundAborted' },
    ]);
    expect(state).toEqual(snapshot);

    const further = reduce(next, 'p1', { type: 'drawCard' });
    expect(further.ok).toBe(false);
    if (!further.ok) expect(further.error.code).toBe('wrong_phase');
  });

  it('conserves all 108 unique cards when removing the current player from a real match', () => {
    const state = createMatch({
      players: [
        { id: 'p1', name: 'P1' },
        { id: 'p2', name: 'P2' },
        { id: 'p3', name: 'P3' },
      ],
      config: makeConfig(),
      seed: 5,
    });
    const snapshot = structuredClone(state);
    const removedId = state.currentPlayerId;

    const result = removePlayer(state, removedId);
    const cards = [
      ...result.state.players.flatMap((player) => player.hand),
      ...result.state.drawPile,
      ...result.state.discardPile,
    ];

    expect(cards).toHaveLength(108);
    expect(new Set(cards.map((c) => c.id)).size).toBe(108);
    expect(result.state.players).toHaveLength(2);
    expect(result.state.players.some((player) => player.id === removedId)).toBe(false);
    expect(result.state.currentPlayerId).not.toBe(removedId);
    expect(result.state.phase).toBe('playing');
    expect(result.events[0]).toEqual({ type: 'playerRemoved', playerId: removedId });
    expect(state).toEqual(snapshot);

    const before = structuredClone(result.state);
    const again = removePlayer(result.state, removedId);
    expect(again.events).toEqual([]);
    expect(again.state).toEqual(before);
    expect(again.state).not.toBe(result.state);
    expect(result.state).toEqual(before);
  });

  it('reassigns dealerId to the seated predecessor when the dealer is removed in play', () => {
    const state = createMatch({
      players: [
        { id: 'p1', name: 'P1' },
        { id: 'p2', name: 'P2' },
        { id: 'p3', name: 'P3' },
        { id: 'p4', name: 'P4' },
      ],
      config: makeConfig({ matchMode: 'to500' }),
      seed: 7,
    });
    const snapshot = structuredClone(state);
    expect(state.dealerId).toBe('p1');

    const removed = removePlayer(state, state.dealerId);
    const next = removed.state;
    expect(state).toEqual(snapshot);
    expect(next.phase).toBe('playing');
    expect(next.players.map((player) => player.id)).toEqual(['p2', 'p3', 'p4']);
    expect(next.dealerId).toBe('p4');
    expect(next.players.some((player) => player.id === next.dealerId)).toBe(true);
    expect(toPlayerView(next, 'p2').dealerId).toBe('p4');

    let current = next;
    let guard = 0;
    while (current.phase === 'playing') {
      guard += 1;
      expect(guard).toBeLessThan(5000);
      const actorId = current.currentPlayerId;
      const actions = autoPlayActions(current);
      expect(actions.length).toBeGreaterThan(0);
      for (const action of actions) {
        const step = reduce(current, actorId, action);
        expect(step.ok).toBe(true);
        if (!step.ok) return;
        current = step.state;
      }
    }
    expect(current.phase).toBe('roundOver');

    const started = startNextRound(current, 99);
    expect(started.phase).toBe('playing');
    expect(started.dealerId).toBe('p2');
  });

  it('reassigns dealerId to the seated predecessor when the dealer is removed at round over', () => {
    const red7 = card('red', 'number', 7);
    const state = makeTable({
      hands: {
        p1: [red7],
        p2: [card('blue', 'number', 9)],
        p3: [card('green', 'number', 2)],
        p4: [card('yellow', 'number', 5)],
      },
      top: card('blue', 'number', 7),
      config: { matchMode: 'to500' },
      dealerId: 'p2',
    });

    const ended = reduce(state, 'p1', { type: 'playCard', cardId: red7.id });
    expect(ended.ok).toBe(true);
    if (!ended.ok) return;
    expect(ended.state.phase).toBe('roundOver');
    const snapshot = structuredClone(ended.state);

    const removed = removePlayer(ended.state, 'p2');
    const next = removed.state;
    expect(ended.state).toEqual(snapshot);
    expect(next.phase).toBe('roundOver');
    expect(next.players.map((player) => player.id)).toEqual(['p1', 'p3', 'p4']);
    expect(next.dealerId).toBe('p1');
    expect(toPlayerView(next, 'p1').dealerId).toBe('p1');

    const started = startNextRound(next, 99);
    expect(started.phase).toBe('playing');
    expect(started.dealerId).toBe('p3');
  });

  it('keeps dealerId when a non-dealer is removed', () => {
    const state = makeTable({
      hands: {
        p1: [card('red', 'number', 1)],
        p2: [card('blue', 'number', 2)],
        p3: [card('green', 'number', 3)],
      },
      top: card('blue', 'number', 7),
      dealerId: 'p2',
    });
    const snapshot = structuredClone(state);

    const result = removePlayer(state, 'p3');

    expect(result.state.dealerId).toBe('p2');
    expect(result.state.players.map((player) => player.id)).toEqual(['p1', 'p2']);
    expect(state).toEqual(snapshot);
  });

  it('reassigns dealerId to the remaining player when dealer removal aborts a two-player game', () => {
    const state = makeTable({
      hands: {
        p1: [card('red', 'number', 1)],
        p2: [card('blue', 'number', 2)],
      },
      top: card('blue', 'number', 7),
      dealerId: 'p1',
    });
    const snapshot = structuredClone(state);

    const result = removePlayer(state, 'p1');

    expect(result.state.phase).toBe('aborted');
    expect(result.state.players.map((player) => player.id)).toEqual(['p2']);
    expect(result.state.dealerId).toBe('p2');
    expect(state).toEqual(snapshot);
  });

  it('removes a player from the results without changing the winner or phase', () => {
    const red7 = card('red', 'number', 7);
    const blue9 = card('blue', 'number', 9);
    const green2 = card('green', 'number', 2);
    const state = makeTable({
      hands: { p1: [red7], p2: [blue9], p3: [green2] },
      top: card('red', 'number', 5),
    });

    const played = reduce(state, 'p1', { type: 'playCard', cardId: red7.id });
    expect(played.ok).toBe(true);
    if (!played.ok) return;
    const ended = played.state;
    expect(ended.phase).toBe('matchOver');
    expect(ended.roundResult?.roundPoints).toBe(11);
    expect(ended.roundResult?.winnerId).toBe('p1');
    expect(ended.roundResult?.matchWinnerId).toBe('p1');
    const endedSnapshot = structuredClone(ended);

    const removed = removePlayer(ended, 'p3');
    const next = removed.state;

    expect(next.phase).toBe('matchOver');
    expect(next.roundResult?.winnerId).toBe('p1');
    expect(next.roundResult?.matchWinnerId).toBe('p1');
    expect(next.roundResult?.roundPoints).toBe(11);
    expect(next.players.map((player) => player.id)).toEqual(['p1', 'p2']);
    expect(Object.keys(next.roundResult?.scores ?? {})).toEqual(['p1', 'p2']);
    expect(Object.keys(next.roundResult?.hands ?? {})).toEqual(['p1', 'p2']);
    expect(next.roundResult?.scores).toEqual({ p1: 11, p2: 0 });
    expect(next.drawPile).toEqual([]);
    expect(removed.events).toEqual([{ type: 'playerRemoved', playerId: 'p3' }]);
    expect(ended).toEqual(endedSnapshot);

    const unknown = removePlayer(next, 'zz');
    expect(unknown.events).toEqual([]);
    expect(unknown.state).toEqual(next);
  });
});

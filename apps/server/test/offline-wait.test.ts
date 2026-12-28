import { describe, expect, it } from 'vitest';
import { evictDurableObject } from 'cloudflare:test';
import { autoPlayActions } from '@uno/engine';
import type { JoinedMessage, ServerMessage, StateMessage } from '@uno/protocol';
import {
  createLobbyRoom,
  normalizeRoomSnapshot,
} from '../src/room-state';
import { HEARTBEAT_STALE_MS, OFFLINE_ABORT_MS } from '../src/timings';
import {
  applyJoined,
  clientsByPlayerId,
  closeAndAwaitOffline,
  connect,
  driveToNonPlaying,
  getAlarm,
  getRoom,
  invitePlayers,
  patchRoom,
  roomStub,
  startGame,
  triggerAlarm,
  waitForClientSeq,
  waitForSnapshot,
} from './helpers';

function expectState(message: ServerMessage): StateMessage {
  expect(message.t).toBe('state');
  if (message.t !== 'state') throw new Error(`expected state, got ${message.t}`);
  return message;
}

function expectJoined(message: ServerMessage): JoinedMessage {
  expect(message.t).toBe('joined');
  if (message.t !== 'joined') throw new Error(`expected joined, got ${message.t}`);
  return message;
}

function expectWaitView(view: StateMessage['view']): void {
  expect(view.offlineWaitInMs).not.toBeNull();
  if (view.offlineWaitInMs === null) throw new Error('missing offlineWaitInMs');
  expect(view.offlineWaitInMs).toBeGreaterThan(0);
  expect(view.offlineWaitInMs).toBeLessThanOrEqual(OFFLINE_ABORT_MS);
}

describe('Offline wait and abort', () => {
  it('sets an offline wait on socket close and does not advance before expiry', async () => {
    const code = 'ABCDEF';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    if (!started.engine) throw new Error('missing engine');
    const actorId = started.engine.currentPlayerId;
    const actor = actorId === a.playerId ? a : b;
    const watcher = actor === a ? b : a;

    const offline = await closeAndAwaitOffline(code, actor, watcher);
    expect(offline.offlineAbortAt).not.toBeNull();
    if (offline.offlineAbortAt === null) throw new Error('missing offlineAbortAt');
    const seat = offline.seats.find((candidate) => candidate.id === actorId);
    if (!seat || seat.offlineSince === null) throw new Error('missing offline actor');
    expect(offline.offlineAbortAt).toBe(seat.offlineSince + OFFLINE_ABORT_MS);
    const offlineState = expectState(await waitForClientSeq(watcher, offline.seq));
    expectWaitView(offlineState.view);

    const engineBefore = JSON.stringify(offline.engine);
    const seqBefore = offline.seq;
    const alarm = await getAlarm(code);
    expect(alarm).not.toBeNull();

    await triggerAlarm(code);
    const beforeDeadline = await getRoom(code);
    if (!beforeDeadline) throw new Error('missing room before deadline');
    expect(beforeDeadline.seq).toBe(seqBefore);
    expect(beforeDeadline.phase).toBe('playing');
    expect(beforeDeadline.engine?.currentPlayerId).toBe(actorId);
    expect(JSON.stringify(beforeDeadline.engine)).toBe(engineBefore);
    expect(beforeDeadline.offlineAbortAt).toBe(offline.offlineAbortAt);
  });

  it('aborts to lobby at expiry keeping all seats and changing no wallet or result', async () => {
    const code = 'GHJKMN';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    if (!started.engine) throw new Error('missing engine');
    const actorId = started.engine.currentPlayerId;
    const actor = actorId === a.playerId ? a : b;
    const watcher = actor === a ? b : a;

    const offline = await closeAndAwaitOffline(code, actor, watcher);
    await patchRoom(code, (room) => {
      for (const seat of room.seats) seat.walletPoints = seat.id === actorId ? 250 : 75;
      room.offlineAbortAt = Date.now() - 50;
    });
    const beforeAbort = await getRoom(code);
    if (!beforeAbort) throw new Error('missing room before abort');
    expect(beforeAbort.engine?.roundResult).toBeNull();

    await triggerAlarm(code);
    const after = await waitForSnapshot(
      code,
      (room) => room.seq > offline.seq && room.phase === 'lobby',
    );
    expect(after.engine).toBeNull();
    expect(after.matchId).toBeNull();
    expect(after.offlineAbortAt).toBeNull();
    expect(after.seats).toHaveLength(2);
    expect(after.seats.find((seat) => seat.id === actorId)?.online).toBe(false);
    expect(after.seats.find((seat) => seat.id === actorId)?.walletPoints).toBe(250);
    expect(after.seats.find((seat) => seat.id !== actorId)?.walletPoints).toBe(75);
    expect(after.walletPenalties).toEqual([]);

    const state = expectState(await waitForClientSeq(watcher, after.seq));
    expect(state.seq).toBe(after.seq);
    expect(state.events).toEqual([]);
    expect(state.view.phase).toBe('lobby');
    expect(state.view.game).toBeNull();
    expect(state.view.offlineWaitInMs).toBeNull();
    expect(state.view.players).toHaveLength(2);
    expect(
      state.view.players.find((player) => player.id === actorId)?.walletPoints,
    ).toBe(250);
  });

  it('clears the wait when the actor reconnects before expiry and play continues', async () => {
    const code = 'JKMNPR';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    if (!started.engine) throw new Error('missing engine');
    const actorId = started.engine.currentPlayerId;
    const actor = actorId === a.playerId ? a : b;
    const watcher = actor === a ? b : a;

    const offline = await closeAndAwaitOffline(code, actor, watcher);
    expect(offline.offlineAbortAt).not.toBeNull();
    const offlineState = expectState(await waitForClientSeq(watcher, offline.seq));
    expectWaitView(offlineState.view);

    if (!actor.token) throw new Error('missing actor token');
    const reconnected = await connect(code);
    reconnected.send({ t: 'join', token: actor.token });
    const joinedMessage = await reconnected.next((m) => m.t === 'joined' || m.t === 'error');
    if (joinedMessage.t === 'error') {
      throw new Error(`reconnect failed: ${joinedMessage.code}`);
    }
    applyJoined(reconnected, expectJoined(joinedMessage));
    expect(reconnected.view.offlineWaitInMs).toBeNull();

    const restored = await waitForSnapshot(
      code,
      (room) =>
        room.seq > offline.seq &&
        room.seats.find((seat) => seat.id === actorId)?.online === true,
    );
    expect(restored.offlineAbortAt).toBeNull();
    expect(restored.phase).toBe('playing');
    const restoredState = expectState(await waitForClientSeq(watcher, restored.seq));
    expect(restoredState.view.offlineWaitInMs).toBeNull();

    const engineBeforeAction = restored.engine;
    if (!engineBeforeAction) throw new Error('missing engine after reconnect');
    const actions = autoPlayActions(engineBeforeAction);
    const action = actions[0];
    if (!action) throw new Error('missing action for reconnected actor');
    reconnected.send({ t: 'action', action });
    const advanced = await waitForSnapshot(
      code,
      (room) => room.seq > restored.seq && room.phase !== 'lobby',
    );
    expect(JSON.stringify(advanced.engine)).not.toBe(JSON.stringify(engineBeforeAction));
    const advancedState = expectState(await waitForClientSeq(reconnected, advanced.seq));
    expect(advancedState.seq).toBe(advanced.seq);
  });

  it('sets a fresh 60s wait when the turn passes to an offline next actor', async () => {
    const code = 'PQRSTU';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);

    await patchRoom(code, (room) => {
      const engine = room.engine;
      if (!engine) throw new Error('missing engine');
      room.phase = 'playing';
      engine.phase = 'playing';
      engine.currentPlayerId = a.playerId;
      engine.dealerId = a.playerId;
      engine.pending = null;
      engine.turn = { hasDrawn: false, drawnCardId: null };
      engine.activeColor = 'red';
      engine.discardPile = [{ id: 'test:red9', kind: 'number', color: 'red', value: 9 }];
      engine.direction = 1;
      const playerA = engine.players.find((player) => player.id === a.playerId);
      const playerB = engine.players.find((player) => player.id === b.playerId);
      if (!playerA || !playerB) throw new Error('missing engine players');
      playerA.hand = [
        { id: 'test:red2', kind: 'number', color: 'red', value: 2 },
        { id: 'test:red3', kind: 'number', color: 'red', value: 3 },
      ];
      playerB.hand = [{ id: 'test:red5', kind: 'number', color: 'red', value: 5 }];
    });

    const offline = await waitForSnapshot(code, (room) => room.offlineAbortAt === null);
    expect(offline.engine?.currentPlayerId).toBe(a.playerId);
    b.close(1000);
    const afterClose = await waitForSnapshot(
      code,
      (room) =>
        room.seq > offline.seq &&
        room.seats.find((seat) => seat.id === b.playerId)?.online === false,
    );
    expect(afterClose.offlineAbortAt).toBeNull();
    await waitForClientSeq(a, afterClose.seq);

    const playedAt = Date.now();
    a.send({
      t: 'action',
      action: { type: 'playCard', cardId: 'test:red2' },
    });
    const afterPlay = await waitForSnapshot(
      code,
      (room) =>
        room.seq > afterClose.seq && room.engine?.currentPlayerId === b.playerId,
    );
    expect(afterPlay.phase).toBe('playing');
    expect(afterPlay.offlineAbortAt).not.toBeNull();
    if (afterPlay.offlineAbortAt === null) throw new Error('missing offlineAbortAt');
    expect(afterPlay.offlineAbortAt).toBeGreaterThanOrEqual(playedAt + OFFLINE_ABORT_MS - 50);
    expect(afterPlay.offlineAbortAt).toBeLessThanOrEqual(Date.now() + OFFLINE_ABORT_MS + 50);
    const state = expectState(await waitForClientSeq(a, afterPlay.seq));
    expectWaitView(state.view);
    await b.closed;
  });

  it('aborts on deadline even when every seat is offline', async () => {
    const code = 'STUVWX';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    if (!started.engine) throw new Error('missing engine');

    a.close(1000);
    b.close(1000);
    await Promise.all([a.closed, b.closed]);
    const offline = await waitForSnapshot(
      code,
      (room) =>
        room.seats.length === 2 &&
        room.seats.every((seat) => !seat.online && seat.activeConnId === null),
    );
    expect(offline.offlineAbortAt).not.toBeNull();
    if (offline.offlineAbortAt === null) throw new Error('missing offlineAbortAt');
    const alarm = await getAlarm(code);
    expect(alarm).not.toBeNull();
    if (alarm === null) throw new Error('missing alarm');
    expect(alarm).toBeLessThanOrEqual(offline.offlineAbortAt + 50);

    await patchRoom(code, (room) => {
      room.offlineAbortAt = Date.now() - 50;
    });
    await triggerAlarm(code);
    const after = await waitForSnapshot(
      code,
      (room) => room.seq > offline.seq && room.phase === 'lobby',
    );
    expect(after.engine).toBeNull();
    expect(after.matchId).toBeNull();
    expect(after.offlineAbortAt).toBeNull();
    expect(after.seats).toHaveLength(2);
    expect(after.seats.every((seat) => !seat.online)).toBe(true);
  });

  it('sets a fresh wait when the current actor becomes stale via heartbeat', async () => {
    const code = 'UVWXYZ';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    if (!started.engine) throw new Error('missing engine');
    const actorId = started.engine.currentPlayerId;
    const watcher = actorId === a.playerId ? b : a;

    await patchRoom(code, (room) => {
      const seat = room.seats.find((candidate) => candidate.id === actorId);
      if (!seat) throw new Error('missing actor seat');
      seat.lastSeenAt = Date.now() - (HEARTBEAT_STALE_MS + 50);
    });
    await triggerAlarm(code);
    const stale = await waitForSnapshot(code, (room) => room.seq > started.seq);
    const actorSeat = stale.seats.find((seat) => seat.id === actorId);
    if (!actorSeat || actorSeat.offlineSince === null) {
      throw new Error('missing stale actor seat');
    }
    expect(actorSeat.online).toBe(false);
    expect(stale.offlineAbortAt).toBe(actorSeat.offlineSince + OFFLINE_ABORT_MS);
    const state = expectState(await waitForClientSeq(watcher, stale.seq));
    expectWaitView(state.view);
    expect(stale.phase).toBe('playing');
    expect(stale.engine?.currentPlayerId).toBe(actorId);

    await triggerAlarm(code);
    const stillPlaying = await getRoom(code);
    if (!stillPlaying) throw new Error('missing room');
    expect(stillPlaying.phase).toBe('playing');
    expect(stillPlaying.seq).toBe(stale.seq);
    expect(stillPlaying.offlineAbortAt).not.toBeNull();
  });

  it('persists the offline wait and abort across Durable Object eviction', async () => {
    const code = 'WXYZ23';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    if (!started.engine) throw new Error('missing engine');
    const actorId = started.engine.currentPlayerId;
    const actor = actorId === a.playerId ? a : b;
    const watcher = actor === a ? b : a;

    const offline = await closeAndAwaitOffline(code, actor, watcher);
    expect(offline.offlineAbortAt).not.toBeNull();
    if (offline.offlineAbortAt === null) throw new Error('missing offlineAbortAt');
    const alarm = await getAlarm(code);
    expect(alarm).not.toBeNull();
    if (alarm === null) throw new Error('missing alarm');
    expect(alarm).toBeLessThanOrEqual(offline.offlineAbortAt + 50);

    await patchRoom(code, (room) => {
      room.offlineAbortAt = Date.now() - 50;
    });
    await evictDurableObject(roomStub(code));
    const persisted = await getRoom(code);
    if (!persisted) throw new Error('missing persisted room');
    expect(persisted.offlineAbortAt).not.toBeNull();
    expect(persisted.seats.every((seat) => seat.walletPoints === 0)).toBe(true);

    await triggerAlarm(code);
    const after = await waitForSnapshot(
      code,
      (room) => room.seq > offline.seq && room.phase === 'lobby',
    );
    expect(after.engine).toBeNull();
    expect(after.matchId).toBeNull();
    expect(after.offlineAbortAt).toBeNull();
    expect(after.seats).toHaveLength(2);
    const state = expectState(await waitForClientSeq(watcher, after.seq));
    expect(state.seq).toBe(after.seq);
    expect(state.view.phase).toBe('lobby');
    expect(state.view.offlineWaitInMs).toBeNull();
  });

  it('clears stale offline deadlines on startGame, startNextRound, and rematch', async () => {
    const code = 'XYZ234';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    await patchRoom(code, (room) => {
      room.offlineAbortAt = Date.now() - 50;
    });
    const started = await startGame(code, a);
    expect(started.offlineAbortAt).toBeNull();
    const startedState = expectState(await waitForClientSeq(b, started.seq));
    expect(startedState.view.offlineWaitInMs).toBeNull();

    const ended = await driveToNonPlaying(code, clientsByPlayerId([a, b]));
    expect(ended.phase).toBe('matchOver');
    await patchRoom(code, (room) => {
      room.offlineAbortAt = Date.now() - 50;
    });
    b.send({ t: 'rematch' });
    const rematch = await waitForSnapshot(
      code,
      (room) => room.seq > ended.seq && room.phase === 'playing',
    );
    expect(rematch.offlineAbortAt).toBeNull();
    const rematchState = expectState(await waitForClientSeq(a, rematch.seq));
    expect(rematchState.view.offlineWaitInMs).toBeNull();

    const roundCode = 'XYZ235';
    const [c, d] = await invitePlayers(roundCode, ['Aya', 'Bilal']);
    if (!c || !d) throw new Error('missing clients');
    c.send({ t: 'updateSettings', patch: { matchMode: 'to500' } });
    const configured = await waitForSnapshot(
      roundCode,
      (room) => room.settings.matchMode === 'to500',
    );
    await waitForClientSeq(c, configured.seq);
    await waitForClientSeq(d, configured.seq);
    await startGame(roundCode, c);
    const roundOver = await driveToNonPlaying(roundCode, clientsByPlayerId([c, d]));
    expect(roundOver.phase).toBe('roundOver');
    await patchRoom(roundCode, (room) => {
      room.offlineAbortAt = Date.now() - 50;
    });
    d.send({ t: 'startNextRound' });
    const nextRound = await waitForSnapshot(
      roundCode,
      (room) => room.seq > roundOver.seq && room.phase === 'playing',
    );
    expect(nextRound.offlineAbortAt).toBeNull();
    const nextState = expectState(await waitForClientSeq(c, nextRound.seq));
    expect(nextState.view.offlineWaitInMs).toBeNull();
  });

  it('normalizes legacy snapshots for offlineAbortAt and walletPoints', () => {
    const { room, seat } = createLobbyRoom({
      code: 'XYZ234',
      name: 'Aya',
      tokenHash: 'hash',
      now: 1_000,
      id: 'seat-a',
    });
    expect(room.offlineAbortAt).toBeNull();
    expect(seat.walletPoints).toBe(0);

    expect(room.walletAwards).toEqual([]);
    Reflect.deleteProperty(room, 'offlineAbortAt');
    Reflect.deleteProperty(room, 'walletAwards');
    Reflect.deleteProperty(seat, 'walletPoints');
    const normalized = normalizeRoomSnapshot(room);
    expect(normalized.offlineAbortAt).toBeNull();
    expect(normalized.walletAwards).toEqual([]);
    expect(normalized.seats[0]?.walletPoints).toBe(0);

    const other = createLobbyRoom({
      code: 'XYZ235',
      name: 'Bilal',
      tokenHash: 'hash',
      now: 1_000,
      id: 'seat-b',
    });
    other.room.offlineAbortAt = 12_345;
    other.seat.walletPoints = 250.9;
    normalizeRoomSnapshot(other.room);
    expect(other.room.offlineAbortAt).toBe(12_345);
    expect(other.room.seats[0]?.walletPoints).toBe(250);

    other.seat.walletPoints = -5;
    normalizeRoomSnapshot(other.room);
    expect(other.room.seats[0]?.walletPoints).toBe(0);

    other.seat.walletPoints = Number.NaN;
    normalizeRoomSnapshot(other.room);
    expect(other.room.seats[0]?.walletPoints).toBe(0);

    other.seat.walletPoints = Number.POSITIVE_INFINITY;
    normalizeRoomSnapshot(other.room);
    expect(other.room.seats[0]?.walletPoints).toBe(0);
  });
});

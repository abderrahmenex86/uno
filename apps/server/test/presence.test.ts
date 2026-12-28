import { describe, expect, it } from 'vitest';
import {
  CLOSE_CODES,
  type ClosedMessage,
  type JoinedMessage,
  type ServerMessage,
  type StateMessage,
} from '@uno/protocol';
import {
  OFFLINE_ABORT_MS,
  HEARTBEAT_STALE_MS,
  HOST_TRANSFER_MS,
} from '../src/timings';
import {
  closeAndAwaitOffline,
  connect,
  createRoom,
  getAlarm,
  getRoom,
  invitePlayers,
  joinRoom,
  patchRoom,
  startGame,
  triggerAlarm,
  waitForClientSeq,
  waitForSnapshot,
  type TestClient,
} from './helpers';

function expectState(message: ServerMessage): StateMessage {
  expect(message.t).toBe('state');
  if (message.t !== 'state') throw new Error(`expected state, got ${message.t}`);
  return message;
}

function expectClosed(message: ServerMessage): ClosedMessage {
  expect(message.t).toBe('closed');
  if (message.t !== 'closed') throw new Error(`expected closed, got ${message.t}`);
  return message;
}

function expectJoined(message: ServerMessage): JoinedMessage {
  expect(message.t).toBe('joined');
  if (message.t !== 'joined') throw new Error(`expected joined, got ${message.t}`);
  return message;
}

async function waitForRoomGone(code: string): Promise<void> {
  const deadline = Date.now() + 2000;
  for (;;) {
    if ((await getRoom(code)) === undefined) return;
    if (Date.now() > deadline) throw new Error(`room ${code} was not deleted`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe('Presence deadlines, alarms, offline wait, host transfer, and expiry', () => {
  it('marks the actor offline on close and schedules the offline-abort alarm', async () => {
    const code = 'ABCDEF';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    if (!started.engine) throw new Error('missing engine');
    const actorId = started.engine.currentPlayerId;
    const actor = actorId === a.playerId ? a : b;
    const watcher = actor === a ? b : a;

    const initial = expectState(await waitForClientSeq(watcher, started.seq));
    expect(initial.view.offlineWaitInMs).toBeNull();

    const closedAt = Date.now();
    actor.close(1000);
    const offline = await waitForSnapshot(code, (room) => {
      const seat = room.seats.find((candidate) => candidate.id === actorId);
      return room.seq > started.seq && seat !== undefined && !seat.online;
    });
    const actorSeat = offline.seats.find((seat) => seat.id === actorId);
    expect(actorSeat?.online).toBe(false);
    expect(typeof actorSeat?.offlineSince).toBe('number');
    if (!actorSeat || actorSeat.offlineSince === null) {
      throw new Error('missing offlineSince on actor seat');
    }
    expect(actorSeat.offlineSince).toBeGreaterThanOrEqual(closedAt - 50);
    expect(actorSeat.offlineSince).toBeLessThanOrEqual(Date.now() + 50);
    expect(offline.offlineAbortAt).not.toBeNull();
    if (offline.offlineAbortAt === null) {
      throw new Error('missing offlineAbortAt');
    }
    expect(offline.offlineAbortAt).toBe(actorSeat.offlineSince + OFFLINE_ABORT_MS);

    const state = expectState(await waitForClientSeq(watcher, offline.seq));
    expect(state.seq).toBe(offline.seq);
    expect(state.view.players.find((player) => player.id === actorId)?.online).toBe(
      false,
    );
    expect(state.view.offlineWaitInMs).not.toBeNull();
    if (state.view.offlineWaitInMs === null) {
      throw new Error('missing offlineWaitInMs');
    }
    expect(state.view.offlineWaitInMs).toBeGreaterThan(0);
    expect(state.view.offlineWaitInMs).toBeLessThanOrEqual(OFFLINE_ABORT_MS);

    const alarm = await getAlarm(code);
    expect(alarm).not.toBeNull();
    if (alarm === null) throw new Error('missing alarm');
    expect(alarm).toBeLessThanOrEqual(offline.offlineAbortAt + 50);
    await actor.closed;
  });

  it('aborts the match to the lobby when the offline wait expires', async () => {
    const code = 'GHJKMN';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    if (!started.engine) throw new Error('missing engine');
    const actorId = started.engine.currentPlayerId;
    const actor = actorId === a.playerId ? a : b;
    const watcher = actor === a ? b : a;

    const offline = await closeAndAwaitOffline(code, actor, watcher);
    expect(offline.offlineAbortAt).not.toBeNull();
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
    expect(after.seats.find((seat) => seat.id === actorId)?.online).toBe(false);
    expect(after.seats.every((seat) => seat.walletPoints === 0)).toBe(true);
    expect(after.walletPenalties).toEqual([]);

    const state = expectState(await waitForClientSeq(watcher, after.seq));
    expect(state.seq).toBe(after.seq);
    expect(state.events).toEqual([]);
    expect(state.view.phase).toBe('lobby');
    expect(state.view.game).toBeNull();
    expect(state.view.players).toHaveLength(2);
    expect(state.view.offlineWaitInMs).toBeNull();
  });

  it('aborts at the deadline even when every seat is offline', async () => {
    const code = 'PQRSTU';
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

    const seqBefore = offline.seq;
    await patchRoom(code, (room) => {
      room.offlineAbortAt = Date.now() - 50;
    });
    await triggerAlarm(code);
    const after = await waitForSnapshot(
      code,
      (room) => room.seq > seqBefore && room.phase === 'lobby',
    );
    expect(after.engine).toBeNull();
    expect(after.matchId).toBeNull();
    expect(after.offlineAbortAt).toBeNull();
    expect(after.seats).toHaveLength(2);
    expect(after.seats.every((seat) => !seat.online)).toBe(true);
    expect(after.walletPenalties).toEqual([]);
  });

  it('does not auto-play or skip multiple consecutive offline actors', async () => {
    const code = 'CDEFGH';
    const clients = await invitePlayers(code, ['Aya', 'Bilal', 'Chloé', 'Dina']);
    const [a] = clients;
    if (!a) throw new Error('missing host');
    const started = await startGame(code, a);
    const engine = started.engine;
    if (!engine) throw new Error('missing engine');
    const actorId = engine.currentPlayerId;
    const actorIndex = engine.players.findIndex((player) => player.id === actorId);
    if (actorIndex < 0) throw new Error('missing actor in engine');
    const nextPlayer =
      engine.players[
        (actorIndex + engine.direction + engine.players.length) % engine.players.length
      ];
    if (!nextPlayer) throw new Error('missing next player');
    const nextId = nextPlayer.id;
    expect(nextId).not.toBe(actorId);

    const actorClient = clients.find((client) => client.playerId === actorId);
    const nextClient = clients.find((client) => client.playerId === nextId);
    const watcher = clients.find(
      (client) => client.playerId !== actorId && client.playerId !== nextId,
    );
    if (!actorClient || !nextClient || !watcher) {
      throw new Error('missing clients');
    }
    actorClient.close(1000);
    nextClient.close(1000);
    await Promise.all([actorClient.closed, nextClient.closed]);

    const offline = await waitForSnapshot(
      code,
      (room) =>
        room.seats.length === 4 &&
        room.seats.find((seat) => seat.id === actorId)?.online === false &&
        room.seats.find((seat) => seat.id === nextId)?.online === false,
    );
    expect(offline.offlineAbortAt).not.toBeNull();
    const engineBefore = JSON.stringify(offline.engine);

    await triggerAlarm(code);
    const beforeDeadline = await getRoom(code);
    if (!beforeDeadline) throw new Error('missing room before deadline');
    expect(JSON.stringify(beforeDeadline.engine)).toBe(engineBefore);
    expect(beforeDeadline.seq).toBe(offline.seq);
    expect(beforeDeadline.engine?.currentPlayerId).toBe(actorId);

    await waitForClientSeq(watcher, offline.seq);
    await patchRoom(code, (room) => {
      room.offlineAbortAt = Date.now() - 50;
    });
    await triggerAlarm(code);
    const after = await waitForSnapshot(
      code,
      (room) => room.seq > offline.seq && room.phase === 'lobby',
    );
    expect(after.engine).toBeNull();
    expect(after.offlineAbortAt).toBeNull();
    expect(after.seats).toHaveLength(4);
    const state = expectState(await waitForClientSeq(watcher, after.seq));
    expect(state.seq).toBe(after.seq);
    expect(state.events).toEqual([]);
    expect(state.view.phase).toBe('lobby');
    expect(state.view.offlineWaitInMs).toBeNull();
    expect(state.view.players).toHaveLength(4);
    expect(state.view.players.filter((player) => !player.online).length).toBeGreaterThanOrEqual(
      2,
    );
  });

  it('does not mutate the game when the current actor is online', async () => {
    const code = 'EFGHJK';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    const engineBefore = JSON.stringify(started.engine);

    await triggerAlarm(code);
    const after = await getRoom(code);
    if (!after) throw new Error('missing room after alarm');
    expect(after.seq).toBe(started.seq);
    expect(JSON.stringify(after.engine)).toBe(engineBefore);
  });

  it('does not auto-play an offline actor final card', async () => {
    const code = 'JKMN23';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    if (!started.engine) throw new Error('missing engine');
    const actorId = started.engine.currentPlayerId;
    const actor = actorId === a.playerId ? a : b;
    const watcher = actor === a ? b : a;

    const offline = await closeAndAwaitOffline(code, actor, watcher);
    expect(offline.offlineAbortAt).not.toBeNull();

    await patchRoom(code, (room) => {
      const currentEngine = room.engine;
      if (!currentEngine) throw new Error('missing engine');
      const player = currentEngine.players.find((candidate) => candidate.id === actorId);
      if (!player) throw new Error('missing actor engine player');
      player.hand = [{ id: 'test:wild', kind: 'wild', color: null, value: null }];
    });
    const before = await getRoom(code);
    if (!before) throw new Error('missing room');
    const engineBefore = JSON.stringify(before.engine);

    await triggerAlarm(code);
    const after = await getRoom(code);
    if (!after) throw new Error('missing room after alarm');
    expect(after.phase).toBe('playing');
    expect(after.seq).toBe(before.seq);
    expect(JSON.stringify(after.engine)).toBe(engineBefore);
    expect(after.engine?.phase).toBe('playing');
    expect(after.engine?.roundResult).toBeNull();
    expect(after.offlineAbortAt).not.toBeNull();
  });

  it('marks a stale heartbeat offline and restores presence on hb', async () => {
    const code = 'WXYZ23';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    if (!started.engine) throw new Error('missing engine');
    const actorId = started.engine.currentPlayerId;
    const actor = actorId === a.playerId ? a : b;
    const watcher = actor === a ? b : a;

    await patchRoom(code, (room) => {
      const seat = room.seats.find((candidate) => candidate.id === actorId);
      if (!seat) throw new Error('missing actor seat');
      seat.lastSeenAt = Date.now() - 1000;
    });
    await triggerAlarm(code);
    const fresh = await getRoom(code);
    if (!fresh) throw new Error('missing room after non-stale alarm');
    expect(fresh.seats.find((seat) => seat.id === actorId)?.online).toBe(true);
    expect(fresh.seq).toBe(started.seq);

    await patchRoom(code, (room) => {
      const seat = room.seats.find((candidate) => candidate.id === actorId);
      if (!seat) throw new Error('missing actor seat');
      seat.lastSeenAt = Date.now() - (HEARTBEAT_STALE_MS + 50);
    });
    await triggerAlarm(code);
    const stale = await waitForSnapshot(code, (room) => room.seq > started.seq);
    const staleSeat = stale.seats.find((seat) => seat.id === actorId);
    expect(staleSeat?.online).toBe(false);
    expect(typeof staleSeat?.offlineSince).toBe('number');
    expect(stale.offlineAbortAt).not.toBeNull();
    if (stale.offlineAbortAt === null || staleSeat?.offlineSince == null) {
      throw new Error('missing offline deadline');
    }
    expect(stale.offlineAbortAt).toBe(staleSeat.offlineSince + OFFLINE_ABORT_MS);
    const offlineState = expectState(await waitForClientSeq(watcher, stale.seq));
    expect(offlineState.seq).toBe(stale.seq);
    expect(
      offlineState.view.players.find((player) => player.id === actorId)?.online,
    ).toBe(false);
    expect(offlineState.view.offlineWaitInMs).not.toBeNull();
    if (offlineState.view.offlineWaitInMs === null) {
      throw new Error('missing offlineWaitInMs');
    }
    expect(offlineState.view.offlineWaitInMs).toBeGreaterThan(0);
    expect(offlineState.view.offlineWaitInMs).toBeLessThanOrEqual(OFFLINE_ABORT_MS);
    expect(actor.ws.readyState).toBe(1);

    actor.send({ t: 'hb' });
    const restored = await waitForSnapshot(
      code,
      (room) => {
        const seat = room.seats.find((candidate) => candidate.id === actorId);
        return (
          room.seq > stale.seq &&
          seat !== undefined &&
          seat.online &&
          seat.offlineSince === null
        );
      },
    );
    expect(restored.seq).toBe(stale.seq + 1);
    expect(restored.offlineAbortAt).toBeNull();
    const onlineState = expectState(await waitForClientSeq(watcher, restored.seq));
    expect(onlineState.seq).toBe(restored.seq);
    expect(
      onlineState.view.players.find((player) => player.id === actorId)?.online,
    ).toBe(true);
    expect(onlineState.view.offlineWaitInMs).toBeNull();
  });

  it('transfers host to the next online seat when the host stays offline', async () => {
    const code = '345678';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');

    const offline = await closeAndAwaitOffline(code, a, b);
    await patchRoom(code, (room) => {
      const seat = room.seats.find((candidate) => candidate.id === a.playerId);
      if (!seat) throw new Error('missing host seat');
      seat.offlineSince = Date.now() - (HOST_TRANSFER_MS + 50);
    });

    await triggerAlarm(code);
    const after = await waitForSnapshot(
      code,
      (room) => room.hostId === b.playerId && room.seq > offline.seq,
    );
    const stateB = expectState(await waitForClientSeq(b, after.seq));
    expect(stateB.seq).toBe(after.seq);
    expect(stateB.view.hostId).toBe(b.playerId);
    expect(stateB.view.you.isHost).toBe(true);
    expect(
      stateB.view.players.find((player) => player.id === a.playerId)?.isHost,
    ).toBe(false);

    if (!a.token) throw new Error('missing host token');
    const a2 = await connect(code);
    a2.send({ t: 'join', token: a.token });
    const joined = expectJoined(await a2.next((m) => m.t === 'joined'));
    expect(joined.view.you.id).toBe(a.playerId);
    expect(joined.view.hostId).toBe(b.playerId);
    expect(joined.view.you.isHost).toBe(false);
    expect((await getRoom(code))?.hostId).toBe(b.playerId);
  });

  it('keeps an offline sole host until another player comes online, then transfers', async () => {
    const code = '9ABCDE';
    const a = await createRoom(code, 'Aya');

    await closeAndAwaitOffline(code, a);
    await patchRoom(code, (room) => {
      const seat = room.seats.find((candidate) => candidate.id === a.playerId);
      if (!seat) throw new Error('missing host seat');
      seat.offlineSince = Date.now() - (HOST_TRANSFER_MS + 50);
    });

    await triggerAlarm(code);
    const alone = await getRoom(code);
    if (!alone) throw new Error('missing room after solo alarm');
    expect(alone.hostId).toBe(a.playerId);

    const b = await joinRoom(code, 'Bilal');
    await triggerAlarm(code);
    const after = await waitForSnapshot(
      code,
      (room) => room.hostId === b.playerId && room.seq > alone.seq,
    );
    const stateB = expectState(await waitForClientSeq(b, after.seq));
    expect(stateB.seq).toBe(after.seq);
    expect(stateB.view.hostId).toBe(b.playerId);
    expect(stateB.view.you.isHost).toBe(true);
  });

  it('grants a fresh offline wait when removing an offline current actor advances to another offline seat', async () => {
    const code = '6789AB';
    const clients = await invitePlayers(code, ['Aya', 'Bilal', 'Chloé', 'Dina']);
    const [host] = clients;
    if (!host) throw new Error('missing host');
    const started = await startGame(code, host);
    const engine = started.engine;
    if (!engine) throw new Error('missing engine');
    const hostId = host.playerId;
    const playerCount = engine.players.length;
    const actorIndex = engine.players.findIndex((player, index) => {
      if (player.id === hostId) return false;
      const next = engine.players[(index + engine.direction + playerCount) % playerCount];
      return next !== undefined && next.id !== hostId;
    });
    if (actorIndex < 0) throw new Error('missing removable offline actor');
    const actor = engine.players[actorIndex];
    const next = engine.players[(actorIndex + engine.direction + playerCount) % playerCount];
    if (!actor || !next) throw new Error('missing actor or next seat');
    const actorClient = clients.find((client) => client.playerId === actor.id);
    const nextClient = clients.find((client) => client.playerId === next.id);
    if (!actorClient || !nextClient) throw new Error('missing clients');

    await patchRoom(code, (room) => {
      if (!room.engine) throw new Error('missing engine');
      room.engine.currentPlayerId = actor.id;
      room.engine.pending = null;
      room.engine.turn = { hasDrawn: false, drawnCardId: null };
      if (room.engine.activeColor === null) {
        room.engine.activeColor = 'red';
      }
    });
    actorClient.close(1000);
    nextClient.close(1000);
    await Promise.all([actorClient.closed, nextClient.closed]);
    const offline = await waitForSnapshot(
      code,
      (room) =>
        room.seats.find((seat) => seat.id === actor.id)?.online === false &&
        room.seats.find((seat) => seat.id === next.id)?.online === false &&
        room.offlineAbortAt !== null,
    );
    await patchRoom(code, (room) => {
      room.offlineAbortAt = Date.now() - 50;
    });

    host.send({ t: 'removePlayer', playerId: actor.id });
    const after = await waitForSnapshot(
      code,
      (room) =>
        room.seq > offline.seq &&
        room.seats.length === 3 &&
        !room.seats.some((seat) => seat.id === actor.id),
    );
    expect(after.phase).toBe('playing');
    expect(after.engine?.currentPlayerId).toBe(next.id);
    const now = Date.now();
    expect(after.offlineAbortAt).not.toBeNull();
    if (after.offlineAbortAt === null) throw new Error('missing offlineAbortAt');
    expect(after.offlineAbortAt).toBeGreaterThan(now + 55_000);
    expect(after.offlineAbortAt).toBeLessThanOrEqual(now + OFFLINE_ABORT_MS);

    const state = expectState(await waitForClientSeq(host, after.seq));
    expect(state.seq).toBe(after.seq);
    expect(state.view.offlineWaitInMs).not.toBeNull();
    if (state.view.offlineWaitInMs === null) {
      throw new Error('missing offlineWaitInMs');
    }
    expect(state.view.offlineWaitInMs).toBeGreaterThan(55_000);
    expect(state.view.offlineWaitInMs).toBeLessThanOrEqual(OFFLINE_ABORT_MS);

    await triggerAlarm(code);
    const stillPlaying = await getRoom(code);
    if (!stillPlaying) throw new Error('missing room after early alarm');
    expect(stillPlaying.phase).toBe('playing');
    expect(stillPlaying.engine?.currentPlayerId).toBe(next.id);
    expect(stillPlaying.seq).toBe(after.seq);

    await patchRoom(code, (room) => {
      room.offlineAbortAt = Date.now() - 50;
    });
    await triggerAlarm(code);
    const aborted = await waitForSnapshot(
      code,
      (room) => room.seq > after.seq && room.phase === 'lobby',
    );
    expect(aborted.engine).toBeNull();
    expect(aborted.offlineAbortAt).toBeNull();
  });

  it('grants a fresh offline wait when a bound online leaver advances the turn to an offline seat', async () => {
    const code = '6789CD';
    const clients = await invitePlayers(code, ['Aya', 'Bilal', 'Chloé']);
    const [host] = clients;
    if (!host) throw new Error('missing host');
    const started = await startGame(code, host);
    const engine = started.engine;
    if (!engine) throw new Error('missing engine');
    const hostId = host.playerId;
    const playerCount = engine.players.length;
    const leaverIndex = engine.players.findIndex((player, index) => {
      if (player.id === hostId) return false;
      const next = engine.players[(index + engine.direction + playerCount) % playerCount];
      return next !== undefined && next.id !== hostId;
    });
    if (leaverIndex < 0) throw new Error('missing leaver');
    const leaver = engine.players[leaverIndex];
    const next = engine.players[(leaverIndex + engine.direction + playerCount) % playerCount];
    if (!leaver || !next) throw new Error('missing leaver or next seat');
    const leaverClient = clients.find((client) => client.playerId === leaver.id);
    const nextClient = clients.find((client) => client.playerId === next.id);
    if (!leaverClient || !nextClient) throw new Error('missing clients');

    await patchRoom(code, (room) => {
      if (!room.engine) throw new Error('missing engine');
      room.engine.currentPlayerId = leaver.id;
      room.engine.pending = null;
      room.engine.turn = { hasDrawn: false, drawnCardId: null };
      if (room.engine.activeColor === null) {
        room.engine.activeColor = 'red';
      }
    });
    nextClient.close(1000);
    await nextClient.closed;
    const offline = await waitForSnapshot(
      code,
      (room) =>
        room.seq > started.seq &&
        room.seats.find((seat) => seat.id === next.id)?.online === false &&
        room.engine?.currentPlayerId === leaver.id,
    );
    await patchRoom(code, (room) => {
      room.offlineAbortAt = Date.now() - 50;
    });

    leaverClient.send({ t: 'leaveRoom' });
    await leaverClient.closed;
    const after = await waitForSnapshot(
      code,
      (room) =>
        room.seq > offline.seq &&
        room.seats.length === 2 &&
        !room.seats.some((seat) => seat.id === leaver.id),
    );
    expect(after.phase).toBe('playing');
    expect(after.engine?.currentPlayerId).toBe(next.id);
    const now = Date.now();
    expect(after.offlineAbortAt).not.toBeNull();
    if (after.offlineAbortAt === null) throw new Error('missing offlineAbortAt');
    expect(after.offlineAbortAt).toBeGreaterThan(now + 55_000);
    expect(after.offlineAbortAt).toBeLessThanOrEqual(now + OFFLINE_ABORT_MS);

    const state = expectState(await waitForClientSeq(host, after.seq));
    expect(state.seq).toBe(after.seq);
    expect(state.view.offlineWaitInMs).not.toBeNull();
    if (state.view.offlineWaitInMs === null) {
      throw new Error('missing offlineWaitInMs');
    }
    expect(state.view.offlineWaitInMs).toBeGreaterThan(55_000);
    expect(state.view.offlineWaitInMs).toBeLessThanOrEqual(OFFLINE_ABORT_MS);

    await triggerAlarm(code);
    const stillPlaying = await getRoom(code);
    if (!stillPlaying) throw new Error('missing room after early alarm');
    expect(stillPlaying.phase).toBe('playing');
    expect(stillPlaying.engine?.currentPlayerId).toBe(next.id);
    expect(stillPlaying.seq).toBe(after.seq);

    await patchRoom(code, (room) => {
      room.offlineAbortAt = Date.now() - 50;
    });
    await triggerAlarm(code);
    const aborted = await waitForSnapshot(
      code,
      (room) => room.seq > after.seq && room.phase === 'lobby',
    );
    expect(aborted.engine).toBeNull();
    expect(aborted.offlineAbortAt).toBeNull();
  });

  it('expires the room via the alarm and closes every socket', async () => {
    const code = '234567';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    await patchRoom(code, (room) => {
      room.expiresAt = Date.now() - 1;
    });

    await triggerAlarm(code);
    for (const client of [a, b]) {
      expect(expectClosed(await client.next((m) => m.t === 'closed'))).toEqual({
        t: 'closed',
        reason: 'expired',
      });
      expect((await client.closed).code).toBe(CLOSE_CODES.expired);
    }
    await waitForRoomGone(code);

    const fresh = await createRoom(code, 'Cara');
    expect(fresh.view.phase).toBe('lobby');
    expect(fresh.view.you.id).toBe(fresh.playerId);
    expect((await getRoom(code))?.seq).toBe(1);
  });

  it('expires the room on a bound message before the alarm fires', async () => {
    const code = '89ABCD';
    const a = await createRoom(code, 'Aya');
    await patchRoom(code, (room) => {
      room.expiresAt = Date.now() - 1;
    });

    a.send({ t: 'sync' });
    expect(expectClosed(await a.next((m) => m.t === 'closed'))).toEqual({
      t: 'closed',
      reason: 'expired',
    });
    expect((await a.closed).code).toBe(CLOSE_CODES.expired);
    await waitForRoomGone(code);

    const fresh = await createRoom(code, 'Cara');
    expect(fresh.view.phase).toBe('lobby');
    expect((await getRoom(code))?.seq).toBe(1);
  });
});

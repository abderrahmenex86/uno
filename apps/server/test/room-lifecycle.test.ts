import { describe, expect, it } from 'vitest';
import { OFFICIAL_RULES } from '@uno/engine';
import {
  CLOSE_CODES,
  type ClientMessage,
  type ClosedMessage,
  type ErrorMessage,
  type JoinedMessage,
  type ServerMessage,
  type StateMessage,
} from '@uno/protocol';
import type { RoomSnapshot } from '../src/room-state';
import {
  connect,
  createRoom,
  getRoom,
  joinRoom,
  patchRoom,
  type TestClient,
} from './helpers';

function expectState(message: ServerMessage): StateMessage {
  expect(message.t).toBe('state');
  if (message.t !== 'state') throw new Error(`expected state, got ${message.t}`);
  return message;
}

function expectError(message: ServerMessage): ErrorMessage {
  expect(message.t).toBe('error');
  if (message.t !== 'error') throw new Error(`expected error, got ${message.t}`);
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

async function settle(ms = 120): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForRoom(
  code: string,
  pred: (room: RoomSnapshot) => boolean,
  timeoutMs = 2000,
): Promise<RoomSnapshot> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const room = await getRoom(code);
    if (room && pred(room)) return room;
    if (Date.now() > deadline) throw new Error(`timed out waiting for room ${code}`);
    await settle(10);
  }
}

async function nextError(client: TestClient): Promise<ErrorMessage> {
  return expectError(await client.next((m) => m.t === 'error'));
}

async function invite(code: string, names: string[]): Promise<TestClient[]> {
  const clients: TestClient[] = [await createRoom(code, names[0] ?? 'Aya')];
  for (let i = 1; i < names.length; i += 1) {
    const client = await joinRoom(code, names[i] ?? `P${i + 1}`);
    for (const existing of clients) {
      const state = expectState(await existing.next((m) => m.t === 'state'));
      expect(state.seq).toBe(i + 1);
    }
    clients.push(client);
  }
  return clients;
}

describe('Lobby lifecycle commands', () => {
  it('lets only the host update settings in the lobby and rejects bad patches', async () => {
    const code = 'ABCDEF';
    const [a, b] = await invite(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');

    b.send({ t: 'updateSettings', patch: { stackDraw2: true } });
    expect((await nextError(b)).code).toBe('not_host');

    a.send({ t: 'updateSettings', patch: { stackDraw2: true, matchMode: 'to500' } });
    const stateA = expectState(await a.next((m) => m.t === 'state'));
    const stateB = expectState(await b.next((m) => m.t === 'state'));
    const expectedSettings = { ...OFFICIAL_RULES, stackDraw2: true, matchMode: 'to500' as const };
    for (const state of [stateA, stateB]) {
      expect(state.seq).toBe(3);
      expect(state.view.settings).toEqual(expectedSettings);
      expect(state.events).toEqual([]);
    }

    const snapshot = await getRoom(code);
    expect(snapshot?.seq).toBe(3);
    expect(snapshot?.settings).toEqual(expectedSettings);

    const stateCountBefore = a.messages.filter((m) => m.t === 'state').length;
    b.sendRaw('{"t":"updateSettings","patch":{"bogus":true}}');
    expect((await nextError(b)).code).toBe('bad_message');
    expect((await getRoom(code))?.seq).toBe(3);
    expect((await getRoom(code))?.settings).toEqual(expectedSettings);
    await settle();
    expect(a.messages.filter((m) => m.t === 'state')).toHaveLength(stateCountBefore);
  });

  it('lets the host remove a lobby player and closes their socket', async () => {
    const code = 'GHJKMN';
    const [a, b, c] = await invite(code, ['Aya', 'Bilal', 'Chloé']);
    if (!a || !b || !c) throw new Error('missing clients');

    b.send({ t: 'removePlayer', playerId: c.playerId });
    expect((await nextError(b)).code).toBe('not_host');
    expect((await getRoom(code))?.seq).toBe(3);

    a.send({ t: 'removePlayer', playerId: 'zz' });
    expect((await nextError(a)).code).toBe('unknown_player');
    expect((await getRoom(code))?.seq).toBe(3);

    a.send({ t: 'removePlayer', playerId: a.playerId });
    expect((await nextError(a)).code).toBe('illegal_action');
    expect((await getRoom(code))?.seq).toBe(3);

    a.send({ t: 'removePlayer', playerId: c.playerId });
    const closed = expectClosed(await c.next((m) => m.t === 'closed'));
    expect(closed).toEqual({ t: 'closed', reason: 'removed' });
    const closedEvent = await c.closed;
    expect(closedEvent.code).toBe(CLOSE_CODES.removed);

    const stateA = expectState(await a.next((m) => m.t === 'state'));
    const stateB = expectState(await b.next((m) => m.t === 'state'));
    for (const state of [stateA, stateB]) {
      expect(state.seq).toBe(4);
      expect(state.view.players.map((p) => p.id)).toEqual([a.playerId, b.playerId]);
      expect(state.events).toEqual([]);
    }

    const snapshot = await getRoom(code);
    expect(snapshot?.seq).toBe(4);
    expect(snapshot?.seats.map((seat) => seat.id)).toEqual([a.playerId, b.playerId]);
  });

  it('transfers the host to the next online seat when the host leaves the lobby', async () => {
    const code = 'PQRSTU';
    const [a, b, c] = await invite(code, ['Aya', 'Bilal', 'Chloé']);
    if (!a || !b || !c) throw new Error('missing clients');

    await patchRoom(code, (room) => {
      const seatB = room.seats.find((seat) => seat.id === b.playerId);
      if (!seatB) throw new Error('seat B missing');
      seatB.online = false;
    });

    a.send({ t: 'leaveRoom' });
    expect(expectClosed(await a.next((m) => m.t === 'closed'))).toEqual({
      t: 'closed',
      reason: 'left',
    });
    expect((await a.closed).code).toBe(CLOSE_CODES.left);

    const stateB = expectState(await b.next((m) => m.t === 'state'));
    const stateC = expectState(await c.next((m) => m.t === 'state'));
    for (const state of [stateB, stateC]) {
      expect(state.seq).toBe(4);
      expect(state.view.hostId).toBe(c.playerId);
      expect(state.view.players.map((p) => p.id)).toEqual([b.playerId, c.playerId]);
    }
    expect(stateC.view.you.isHost).toBe(true);
    expect(stateC.view.players.some((p) => p.id === a.playerId)).toBe(false);

    const snapshot = await getRoom(code);
    expect(snapshot?.hostId).toBe(c.playerId);
    expect(snapshot?.seats.map((seat) => seat.id)).toEqual([b.playerId, c.playerId]);
  });

  it('keeps the host when a non-host leaves the lobby', async () => {
    const code = 'WXYZ23';
    const [a, b, c] = await invite(code, ['Aya', 'Bilal', 'Chloé']);
    if (!a || !b || !c) throw new Error('missing clients');

    b.send({ t: 'leaveRoom' });
    expect(expectClosed(await b.next((m) => m.t === 'closed'))).toEqual({
      t: 'closed',
      reason: 'left',
    });
    expect((await b.closed).code).toBe(CLOSE_CODES.left);

    const stateA = expectState(await a.next((m) => m.t === 'state'));
    const stateC = expectState(await c.next((m) => m.t === 'state'));
    for (const state of [stateA, stateC]) {
      expect(state.seq).toBe(4);
      expect(state.view.hostId).toBe(a.playerId);
      expect(state.view.players.map((p) => p.id)).toEqual([a.playerId, c.playerId]);
    }

    const snapshot = await getRoom(code);
    expect(snapshot?.hostId).toBe(a.playerId);
    expect(snapshot?.seats.map((seat) => seat.id)).toEqual([a.playerId, c.playerId]);
  });

  it('deletes the room when the last seat leaves', async () => {
    const code = '345678';
    const a = await createRoom(code, 'Aya');
    expect(await getRoom(code)).toBeDefined();

    a.send({ t: 'leaveRoom' });
    expect(expectClosed(await a.next((m) => m.t === 'closed'))).toEqual({
      t: 'closed',
      reason: 'left',
    });
    expect((await a.closed).code).toBe(CLOSE_CODES.left);
    expect(await getRoom(code)).toBeUndefined();

    const fresh = await createRoom(code, 'New');
    expect(fresh.view.hostId).toBe(fresh.playerId);
    expect((await getRoom(code))?.seats.map((seat) => seat.name)).toEqual(['New']);
  });

  it('closes every socket and deletes the room on closeRoom', async () => {
    const code = '9ABCDE';
    const [a, b] = await invite(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');

    b.send({ t: 'closeRoom' });
    expect((await nextError(b)).code).toBe('not_host');
    expect(await getRoom(code)).toBeDefined();

    a.send({ t: 'closeRoom' });
    const closedA = expectClosed(await a.next((m) => m.t === 'closed'));
    const closedB = expectClosed(await b.next((m) => m.t === 'closed'));
    expect(closedA).toEqual({ t: 'closed', reason: 'host_closed' });
    expect(closedB).toEqual({ t: 'closed', reason: 'host_closed' });
    expect((await a.closed).code).toBe(CLOSE_CODES.hostClosed);
    expect((await b.closed).code).toBe(CLOSE_CODES.hostClosed);
    expect(await getRoom(code)).toBeUndefined();

    const fresh = await createRoom(code, 'New');
    expect(fresh.view.hostId).toBe(fresh.playerId);
  });

  it('marks a seat offline on socket close and restores it on token reconnect', async () => {
    const code = '234567';
    const [a, b] = await invite(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');

    b.close(1000);
    const offlineState = expectState(await a.next((m) => m.t === 'state'));
    expect(offlineState.seq).toBe(3);
    expect(
      offlineState.view.players.find((player) => player.id === b.playerId)?.online,
    ).toBe(false);
    expect((await b.closed).code).toBe(1000);

    const offlineSnapshot = await getRoom(code);
    expect(offlineSnapshot?.seq).toBe(3);
    const offlineSeat = offlineSnapshot?.seats.find((seat) => seat.id === b.playerId);
    expect(offlineSeat?.online).toBe(false);
    expect(offlineSeat?.activeConnId).toBeNull();
    expect(typeof offlineSeat?.offlineSince).toBe('number');

    if (!b.token) throw new Error('missing B token');
    const b2 = await connect(code);
    b2.send({ t: 'join', token: b.token });
    const joined = expectJoined(await b2.next((m) => m.t === 'joined'));
    expect('token' in joined).toBe(false);
    expect(joined.view.you.id).toBe(b.playerId);
    expect(
      joined.view.players.find((player) => player.id === b.playerId)?.online,
    ).toBe(true);

    const onlineState = expectState(await a.next((m) => m.t === 'state'));
    expect(onlineState.seq).toBe(4);
    expect(
      onlineState.view.players.find((player) => player.id === b.playerId)?.online,
    ).toBe(true);

    const onlineSnapshot = await getRoom(code);
    expect(onlineSnapshot?.seq).toBe(4);
    const onlineSeat = onlineSnapshot?.seats.find((seat) => seat.id === b.playerId);
    expect(onlineSeat?.online).toBe(true);
    expect(onlineSeat?.offlineSince).toBeNull();
    expect(onlineSeat?.activeConnId).not.toBeNull();
  });

  it('ignores the stale close after a socket is replaced', async () => {
    const code = '89ABCD';
    const [a, b] = await invite(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    if (!b.token) throw new Error('missing B token');

    const before = await getRoom(code);
    const oldConnId = before?.seats.find((seat) => seat.id === b.playerId)?.activeConnId;
    expect(oldConnId).toBeTruthy();

    const b2 = await connect(code);
    b2.send({ t: 'join', token: b.token });
    const joined = expectJoined(await b2.next((m) => m.t === 'joined'));
    expect(joined.view.you.id).toBe(b.playerId);
    expect(joined.seq).toBe(2);
    const afterJoin = await getRoom(code);
    const newConnId = afterJoin?.seats.find(
      (seat) => seat.id === b.playerId,
    )?.activeConnId;
    expect(newConnId).toBeTruthy();
    expect(newConnId).not.toBe(oldConnId);

    expect(expectClosed(await b.next((m) => m.t === 'closed'))).toEqual({
      t: 'closed',
      reason: 'replaced',
    });
    expect((await b.closed).code).toBe(CLOSE_CODES.replaced);

    await settle();
    const after = await getRoom(code);
    expect(after?.seq).toBe(2);
    const seat = after?.seats.find((candidate) => candidate.id === b.playerId);
    expect(seat?.online).toBe(true);
    expect(seat?.activeConnId).toBe(newConnId);
    expect(seat?.offlineSince).toBeNull();
    expect(a.messages.filter((m) => m.t === 'state')).toHaveLength(1);
  });

  it('refreshes timestamps on hb silently and answers sync with a private state frame', async () => {
    const code = 'CDEFGH';
    const a = await createRoom(code, 'Aya');
    const before = await getRoom(code);
    if (!before) throw new Error('missing room');
    const beforeSeat = before.seats[0];
    if (!beforeSeat) throw new Error('missing seat');

    await settle(15);
    a.send({ t: 'hb' });
    const afterHb = await waitForRoom(
      code,
      (room) => (room.seats[0]?.lastSeenAt ?? 0) > beforeSeat.lastSeenAt,
    );
    const hbSeat = afterHb.seats[0];
    expect(afterHb.seq).toBe(before.seq);
    expect(afterHb.expiresAt).toBeGreaterThan(before.expiresAt);
    expect(hbSeat?.lastSeenAt).toBeGreaterThan(beforeSeat.lastSeenAt);
    await settle();
    expect(a.messages.filter((m) => m.t === 'state')).toHaveLength(0);
    expect(a.messages).toHaveLength(1);

    a.send({ t: 'sync' });
    const state = expectState(await a.next((m) => m.t === 'state'));
    expect(state.seq).toBe(afterHb.seq);
    expect(state.view.you.id).toBe(a.playerId);
    expect(state.events).toEqual([]);
    expect((await getRoom(code))?.seq).toBe(afterHb.seq);
  });

  it('restores an offline sender on hb and broadcasts the presence change', async () => {
    const code = 'JKMN23';
    const [a, b] = await invite(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');

    await patchRoom(code, (room) => {
      const seat = room.seats.find((candidate) => candidate.id === a.playerId);
      if (!seat) throw new Error('seat A missing');
      seat.online = false;
      seat.offlineSince = Date.now();
    });

    a.send({ t: 'hb' });
    const stateA = expectState(await a.next((m) => m.t === 'state'));
    const stateB = expectState(await b.next((m) => m.t === 'state'));
    for (const state of [stateA, stateB]) {
      expect(state.seq).toBe(3);
      expect(state.events).toEqual([]);
      expect(
        state.view.players.find((player) => player.id === a.playerId)?.online,
      ).toBe(true);
    }

    const snapshot = await getRoom(code);
    expect(snapshot?.seq).toBe(3);
    const seatA = snapshot?.seats.find((seat) => seat.id === a.playerId);
    expect(seatA?.online).toBe(true);
    expect(seatA?.offlineSince).toBeNull();
  });

  it('restores presence on sync and broadcasts to everyone instead of a private frame', async () => {
    const code = 'Z23456';
    const [a, b] = await invite(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');

    await patchRoom(code, (room) => {
      const seat = room.seats.find((candidate) => candidate.id === b.playerId);
      if (!seat) throw new Error('seat B missing');
      seat.online = false;
      seat.offlineSince = Date.now();
    });

    b.send({ t: 'sync' });
    const stateA = expectState(await a.next((m) => m.t === 'state'));
    const stateB = expectState(await b.next((m) => m.t === 'state'));
    for (const state of [stateA, stateB]) {
      expect(state.seq).toBe(3);
      expect(
        state.view.players.find((player) => player.id === b.playerId)?.online,
      ).toBe(true);
    }
    expect(stateB.view.you.id).toBe(b.playerId);

    const snapshot = await getRoom(code);
    expect(snapshot?.seq).toBe(3);
    const seatB = snapshot?.seats.find((seat) => seat.id === b.playerId);
    expect(seatB?.online).toBe(true);
    expect(seatB?.offlineSince).toBeNull();
  });

  it('still persists presence restore and broadcasts others when a command fails', async () => {
    const code = 'TUVWXY';
    const [a, b] = await invite(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');

    await patchRoom(code, (room) => {
      const seat = room.seats.find((candidate) => candidate.id === b.playerId);
      if (!seat) throw new Error('seat B missing');
      seat.online = false;
      seat.offlineSince = Date.now();
    });

    const failed: ClientMessage = { t: 'updateSettings', patch: { stackDraw2: true } };
    b.send(failed);
    expect((await nextError(b)).code).toBe('not_host');

    const stateA = expectState(await a.next((m) => m.t === 'state'));
    expect(stateA.seq).toBe(3);
    expect(stateA.view.settings).toEqual(OFFICIAL_RULES);
    expect(
      stateA.view.players.find((player) => player.id === b.playerId)?.online,
    ).toBe(true);

    const snapshot = await getRoom(code);
    expect(snapshot?.seq).toBe(3);
    expect(snapshot?.settings).toEqual(OFFICIAL_RULES);
    const seatB = snapshot?.seats.find((seat) => seat.id === b.playerId);
    expect(seatB?.online).toBe(true);
    expect(seatB?.offlineSince).toBeNull();
    await settle();
    expect(b.messages.filter((m) => m.t === 'state')).toHaveLength(0);
  });

  it('rejects lobby-only commands outside the lobby with wrong_phase', async () => {
    const code = 'PQRS78';
    const [a, b] = await invite(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');

    await patchRoom(code, (room) => {
      room.phase = 'playing';
    });

    a.send({ t: 'updateSettings', patch: { stackDraw2: true } });
    expect((await nextError(a)).code).toBe('wrong_phase');
    a.send({ t: 'removePlayer', playerId: b.playerId });
    expect((await nextError(a)).code).toBe('wrong_phase');
    a.send({ t: 'leaveRoom' });
    expect((await nextError(a)).code).toBe('wrong_phase');

    const snapshot = await getRoom(code);
    expect(snapshot?.seq).toBe(2);
    expect(snapshot?.phase).toBe('playing');
    expect(snapshot?.seats).toHaveLength(2);
    expect(snapshot?.settings).toEqual(OFFICIAL_RULES);
  });
});

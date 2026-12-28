import { describe, expect, it } from 'vitest';
import { evictDurableObject, runInDurableObject } from 'cloudflare:test';
import type { ErrorMessage, ServerMessage, StateMessage } from '@uno/protocol';
import { ROOM_KEY } from '../src/room-state';
import {
  connect,
  createRoom,
  getRoom,
  invitePlayers,
  roomStub,
  startGame,
  waitForClientSeq,
  waitForSnapshot,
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

async function nextError(client: TestClient): Promise<ErrorMessage> {
  return expectError(await client.next((m) => m.t === 'error'));
}

async function settle(ms = 40): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Wallet balance reporting', () => {
  it('broadcasts a bound seat wallet balance in lobby and while playing', async () => {
    const code = 'ABCDEF';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const lobbyBefore = await getRoom(code);
    if (!lobbyBefore) throw new Error('missing lobby room');

    a.send({ t: 'wallet', points: 250 });
    const lobbyAfter = await waitForSnapshot(
      code,
      (room) => room.seq === lobbyBefore.seq + 1,
    );
    expect(lobbyAfter.seats.find((seat) => seat.id === a.playerId)?.walletPoints).toBe(
      250,
    );
    expect(lobbyAfter.seats.find((seat) => seat.id === b.playerId)?.walletPoints).toBe(0);
    const lobbyStateA = expectState(await waitForClientSeq(a, lobbyAfter.seq));
    const lobbyStateB = expectState(await waitForClientSeq(b, lobbyAfter.seq));
    for (const state of [lobbyStateA, lobbyStateB]) {
      expect(state.seq).toBe(lobbyAfter.seq);
      expect(state.events).toEqual([]);
      expect(
        state.view.players.find((player) => player.id === a.playerId)?.walletPoints,
      ).toBe(250);
      expect(
        state.view.players.find((player) => player.id === b.playerId)?.walletPoints,
      ).toBe(0);
    }

    const started = await startGame(code, a);
    expect(started.phase).toBe('playing');
    b.send({ t: 'wallet', points: 125 });
    const playingAfter = await waitForSnapshot(
      code,
      (room) => room.seq === started.seq + 1,
    );
    expect(
      playingAfter.seats.find((seat) => seat.id === a.playerId)?.walletPoints,
    ).toBe(250);
    expect(
      playingAfter.seats.find((seat) => seat.id === b.playerId)?.walletPoints,
    ).toBe(125);
    const playingStateA = expectState(await waitForClientSeq(a, playingAfter.seq));
    const playingStateB = expectState(await waitForClientSeq(b, playingAfter.seq));
    for (const state of [playingStateA, playingStateB]) {
      expect(state.seq).toBe(playingAfter.seq);
      expect(state.events).toEqual([]);
      expect(
        state.view.players.find((player) => player.id === a.playerId)?.walletPoints,
      ).toBe(250);
      expect(
        state.view.players.find((player) => player.id === b.playerId)?.walletPoints,
      ).toBe(125);
    }
  });

  it('does not bump seq or broadcast when the reported balance is unchanged', async () => {
    const code = 'GHJKMN';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const before = await getRoom(code);
    if (!before) throw new Error('missing room');

    a.send({ t: 'wallet', points: 250 });
    const afterChange = await waitForSnapshot(
      code,
      (room) => room.seq === before.seq + 1,
    );
    await waitForClientSeq(b, afterChange.seq);
    const bStateCount = b.messages.filter((message) => message.t === 'state').length;

    a.send({ t: 'wallet', points: 250 });
    await settle();
    const afterSame = await getRoom(code);
    if (!afterSame) throw new Error('missing room after same balance');
    expect(afterSame.seq).toBe(afterChange.seq);
    expect(afterSame.seats.find((seat) => seat.id === a.playerId)?.walletPoints).toBe(
      250,
    );
    expect(b.messages.filter((message) => message.t === 'state')).toHaveLength(
      bStateCount,
    );

    a.send({ t: 'wallet', points: 300 });
    const afterSecondChange = await waitForSnapshot(
      code,
      (room) => room.seq === afterChange.seq + 1,
    );
    expect(
      afterSecondChange.seats.find((seat) => seat.id === a.playerId)?.walletPoints,
    ).toBe(300);
    const stateB = expectState(
      await waitForClientSeq(b, afterSecondChange.seq),
    );
    expect(
      stateB.view.players.find((player) => player.id === a.playerId)?.walletPoints,
    ).toBe(300);
  });

  it('persists reported balances across Durable Object eviction', async () => {
    const code = 'JKMNPR';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const before = await getRoom(code);
    if (!before) throw new Error('missing room');

    a.send({ t: 'wallet', points: 250 });
    const afterReport = await waitForSnapshot(
      code,
      (room) => room.seq === before.seq + 1,
    );
    await waitForClientSeq(b, afterReport.seq);
    await evictDurableObject(roomStub(code));

    const persisted = await getRoom(code);
    if (!persisted) throw new Error('missing persisted room');
    expect(persisted.seats.find((seat) => seat.id === a.playerId)?.walletPoints).toBe(
      250,
    );

    b.send({ t: 'sync' });
    const stateB = expectState(
      await b.next((m) => m.t === 'state' && m.seq === persisted.seq),
    );
    expect(
      stateB.view.players.find((player) => player.id === a.playerId)?.walletPoints,
    ).toBe(250);

    b.send({ t: 'wallet', points: 425 });
    const afterSecond = await waitForSnapshot(
      code,
      (room) => room.seq === persisted.seq + 1,
    );
    expect(
      afterSecond.seats.find((seat) => seat.id === b.playerId)?.walletPoints,
    ).toBe(425);
  });

  it('rejects invalid wallet frames without mutating state and keeps the socket usable', async () => {
    const code = 'PQRSTU';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const before = await getRoom(code);
    if (!before) throw new Error('missing room');

    for (const raw of [
      '{"t":"wallet","points":-1}',
      '{"t":"wallet","points":1.5}',
      '{"t":"wallet","points":250,"extra":1}',
      '{"t":"wallet","points":"250"}',
      '{"t":"wallet"}',
    ]) {
      a.sendRaw(raw);
      expect((await nextError(a)).code).toBe('bad_message');
    }

    const after = await getRoom(code);
    expect(after?.seq).toBe(before.seq);
    expect(after?.seats.find((seat) => seat.id === a.playerId)?.walletPoints).toBe(0);
    expect(after?.seats.find((seat) => seat.id === b.playerId)?.walletPoints).toBe(0);

    a.send({ t: 'sync' });
    const state = expectState(
      await a.next((m) => m.t === 'state' && m.seq === before.seq),
    );
    expect(state.view.players.find((player) => player.id === a.playerId)?.walletPoints).toBe(
      0,
    );
  });

  it('rejects wallet reports from unbound sockets', async () => {
    const code = 'STUVWX';
    const host = await createRoom(code, 'Aya');
    const before = await getRoom(code);
    if (!before) throw new Error('missing room');
    const unbound = await connect(code);
    unbound.send({ t: 'wallet', points: 250 });
    expect((await nextError(unbound)).code).toBe('not_joined');
    const after = await getRoom(code);
    expect(after?.seq).toBe(before.seq);
    expect(after?.seats.find((seat) => seat.id === host.playerId)?.walletPoints).toBe(0);
  });

  it('serves legacy stored snapshots with zero wallet points and no offline wait', async () => {
    const code = 'UVWXYZ';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');

    await runInDurableObject(roomStub(code), async (_instance, state) => {
      const raw = await state.storage.get<Record<string, unknown>>(ROOM_KEY);
      if (!raw) throw new Error('room missing');
      delete raw.offlineAbortAt;
      delete raw.walletAwards;
      const seats = raw.seats;
      if (!Array.isArray(seats)) throw new Error('seats missing');
      for (const candidate of seats) {
        if (candidate !== null && typeof candidate === 'object') {
          delete (candidate as Record<string, unknown>).walletPoints;
        }
      }
      await state.storage.put(ROOM_KEY, raw);
    });
    await evictDurableObject(roomStub(code));

    b.send({ t: 'sync' });
    const stateB = expectState(await b.next((m) => m.t === 'state'));
    expect(stateB.view.offlineWaitInMs).toBeNull();
    expect(stateB.view.walletAwards).toEqual([]);
    for (const player of stateB.view.players) {
      expect(player.walletPoints).toBe(0);
    }

    const normalized = await getRoom(code);
    expect(normalized?.offlineAbortAt).toBeNull();
    expect(normalized?.walletAwards).toEqual([]);
    expect(normalized?.seats.every((seat) => seat.walletPoints === 0)).toBe(true);
  });
});

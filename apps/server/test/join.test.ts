import { describe, expect, it } from 'vitest';
import { OFFICIAL_RULES } from '@uno/engine';
import type {
  ErrorMessage,
  JoinedMessage,
  ServerMessage,
  StateMessage,
} from '@uno/protocol';
import { ROOM_TTL_MS } from '../src/timings';
import {
  connect,
  createRoom,
  getRoom,
  joinRoom,
  patchRoom,
  type TestClient,
} from './helpers';

function expectJoined(message: ServerMessage): JoinedMessage {
  expect(message.t).toBe('joined');
  if (message.t !== 'joined') throw new Error(`expected joined, got ${message.t}`);
  return message;
}

function expectState(message: ServerMessage): StateMessage {
  expect(message.t).toBe('state');
  if (message.t !== 'state') throw new Error(`expected state, got ${message.t}`);
  return message;
}

async function nextError(client: TestClient): Promise<ErrorMessage> {
  const message = await client.next((m) => m.t === 'error');
  expect(message.t).toBe('error');
  if (message.t !== 'error') throw new Error(`expected error, got ${message.t}`);
  return message;
}

describe('RoomDO create and join', () => {
  it('creates a lobby room as host with a one-time token', async () => {
    const code = 'ABCDEF';
    const client = await connect(code);
    client.send({ t: 'join', create: true, name: 'Aya' });
    const joined = expectJoined(await client.next((m) => m.t === 'joined'));
    const playerId = joined.view.you.id;

    expect(joined.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(joined.seq).toBe(1);
    expect(joined.view).toEqual({
      code: 'ABCDEF',
      phase: 'lobby',
      hostId: playerId,
      settings: OFFICIAL_RULES,
      players: [
        {
          id: playerId,
          name: 'Aya',
          isHost: true,
          online: true,
          cardCount: 0,
          score: 0,
          nextRoundExtraCards: 0,
          walletPoints: 0,
          specialBoost: false,
          permanentSpecialBoost: false,
        },
      ],
      you: { id: playerId, name: 'Aya', isHost: true },
      game: null,
      offlineWaitInMs: null,
      pendingItems: [],
      walletPenalties: [],
      walletAwards: [],
    });

    const snapshot = await getRoom(code);
    expect(snapshot).toBeDefined();
    if (!snapshot) return;
    expect(snapshot.seats).toHaveLength(1);
    const seat = snapshot.seats[0];
    expect(seat).toBeDefined();
    if (!seat) return;
    expect(seat.nextRoundExtraCards).toBe(0);
    expect(seat.walletPoints).toBe(0);
    expect(seat.specialBoost).toBe(false);
    expect(seat.permanentSpecialBoost).toBe(false);
    expect(snapshot.offlineAbortAt).toBeNull();
    expect(snapshot.pendingItems).toEqual([]);
    expect(snapshot.walletPenalties).toEqual([]);
    expect(snapshot.walletAwards).toEqual([]);
    expect(seat.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(snapshot)).not.toContain(joined.token);
    expect(seat.activeConnId).not.toBeNull();
    expect(seat.online).toBe(true);
    expect(snapshot.expiresAt - snapshot.createdAt).toBe(ROOM_TTL_MS);
    expect(snapshot.seq).toBe(1);
    expect(snapshot.hostId).toBe(playerId);
    expect(snapshot.engine).toBeNull();
    expect(snapshot.phase).toBe('lobby');
  });

  it('lets a second player join and updates the host without leaking tokens', async () => {
    const code = 'FGHJKM';
    const aya = await createRoom(code, 'Aya');
    const yacine = await joinRoom(code, 'Yacine');

    expect(yacine.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(yacine.token).not.toBe(aya.token);
    expect(yacine.playerId).not.toBe(aya.playerId);
    expect(yacine.view.players).toHaveLength(2);
    expect(yacine.view.players.find((p) => p.id === aya.playerId)).toMatchObject({
      name: 'Aya',
      isHost: true,
      online: true,
    });
    expect(yacine.view.players.find((p) => p.id === yacine.playerId)).toMatchObject({
      name: 'Yacine',
      isHost: false,
      online: true,
    });

    const state = expectState(await aya.next((m) => m.t === 'state'));
    expect(state.seq).toBe(2);
    expect(state.events).toEqual([]);
    expect(state.view.you.id).toBe(aya.playerId);
    expect(state.view.players.map((p) => p.id)).toEqual([aya.playerId, yacine.playerId]);
    expect(state.view.players.find((p) => p.id === yacine.playerId)).toMatchObject({
      name: 'Yacine',
      isHost: false,
      online: true,
      cardCount: 0,
      score: 0,
    });
    expect(aya.rawFrames.some((frame) => frame.includes(yacine.token ?? '__none__'))).toBe(false);
  });

  it('rejects creating a room on an existing code', async () => {
    const code = 'JKMNPR';
    await createRoom(code, 'Aya');
    const second = await connect(code);
    second.send({ t: 'join', create: true, name: 'B' });
    const error = await nextError(second);
    expect(error.code).toBe('room_exists');
    const snapshot = await getRoom(code);
    expect(snapshot?.seats).toHaveLength(1);
    expect(snapshot?.seats[0]?.name).toBe('Aya');
  });

  it('rejects invalid create names without storing a room', async () => {
    const code = 'NPQRST';
    for (const name of ['', '   ', 'x'.repeat(17)]) {
      const client = await connect(code);
      client.send({ t: 'join', create: true, name });
      const error = await nextError(client);
      expect(error.code).toBe('invalid_name');
      expect(await getRoom(code)).toBeUndefined();
      client.close();
    }
  });

  it('normalizes display names on create', async () => {
    const client = await createRoom('UVWXYZ', '  Aya   B ');
    expect(client.view.you.name).toBe('Aya B');
    expect(client.view.players[0]?.name).toBe('Aya B');
  });

  it('returns join errors for missing rooms and bad tokens', async () => {
    const fresh = await connect('234567');
    fresh.send({ t: 'join', name: 'Aya' });
    expect((await nextError(fresh)).code).toBe('room_not_found');

    const freshToken = await connect('234567');
    freshToken.send({ t: 'join', token: 'some-token' });
    expect((await nextError(freshToken)).code).toBe('room_not_found');

    const code = '6789AB';
    const host = await createRoom(code, 'Aya');
    const bad = await connect(code);
    bad.send({ t: 'join', token: 'not-a-real-token' });
    expect((await nextError(bad)).code).toBe('bad_token');

    await patchRoom(code, (room) => {
      room.phase = 'playing';
    });
    const late = await connect(code);
    late.send({ t: 'join', name: 'Late' });
    expect((await nextError(late)).code).toBe('game_in_progress');

    if (!host.token) throw new Error('host token missing');
    const rejoin = await connect(code);
    rejoin.send({ t: 'join', token: host.token });
    const joined = expectJoined(await rejoin.next((m) => m.t === 'joined'));
    expect(joined.view.you.id).toBe(host.playerId);
    expect(joined.view.phase).toBe('playing');
  });

  it('rejects a fifth tokenless join with room_full', async () => {
    const code = 'CDEFGH';
    await createRoom(code, 'P1');
    await joinRoom(code, 'P2');
    await joinRoom(code, 'P3');
    await joinRoom(code, 'P4');

    const fifth = await connect(code);
    fifth.send({ t: 'join', name: 'P5' });
    expect((await nextError(fifth)).code).toBe('room_full');
    expect((await getRoom(code))?.seats).toHaveLength(4);
  });

  it('rejects non-join messages from an unbound socket', async () => {
    const client = await connect('DEFGHJ');
    client.send({ t: 'hb' });
    expect((await nextError(client)).code).toBe('not_joined');
    client.send({ t: 'sync' });
    expect((await nextError(client)).code).toBe('not_joined');
    client.send({ t: 'startGame' });
    expect((await nextError(client)).code).toBe('not_joined');
  });

  it('rejects bad frames without mutating state and keeps the socket usable', async () => {
    const code = 'HJKMNP';
    await createRoom(code, 'Aya');
    const before = await getRoom(code);
    const fresh = await connect(code);

    fresh.sendRaw('not json');
    expect((await nextError(fresh)).code).toBe('bad_message');
    fresh.sendRaw('{"t":"bogus"}');
    expect((await nextError(fresh)).code).toBe('bad_message');
    fresh.sendRaw('{"t":"join","name":"A","extra":1}');
    expect((await nextError(fresh)).code).toBe('bad_message');
    fresh.sendRaw('x'.repeat(20_000));
    expect((await nextError(fresh)).code).toBe('bad_message');

    expect(await getRoom(code)).toEqual(before);

    fresh.send({ t: 'join', name: 'Zed' });
    const joined = expectJoined(await fresh.next((m) => m.t === 'joined'));
    expect(joined.view.you.name).toBe('Zed');
    expect(joined.seq).toBe(2);

    const unused = 'QRSTUV';
    const orphan = await connect(unused);
    orphan.sendRaw('not json');
    expect((await nextError(orphan)).code).toBe('bad_message');
    orphan.sendRaw('{"t":"join","name":"A","extra":1}');
    expect((await nextError(orphan)).code).toBe('bad_message');
    expect(await getRoom(unused)).toBeUndefined();
  });

  it('allows rejoining with a token in the lobby without issuing a new one', async () => {
    const code = 'STUVWX';
    const host = await createRoom(code, 'Aya');
    await joinRoom(code, 'Yacine');
    host.close();
    await host.closed;
    if (!host.token) throw new Error('host token missing');

    const rejoin = await connect(code);
    rejoin.send({ t: 'join', token: host.token });
    const joined = expectJoined(await rejoin.next((m) => m.t === 'joined'));
    expect('token' in joined).toBe(false);
    expect(joined.token).toBeUndefined();
    expect(joined.view.you.id).toBe(host.playerId);
    expect(joined.view.you.name).toBe('Aya');
    expect(joined.view.you.isHost).toBe(true);
    expect(joined.view.hostId).toBe(host.playerId);
    expect(joined.view.players).toHaveLength(2);
    expect((await getRoom(code))?.seats).toHaveLength(2);
  });

  it('replaces an open socket for the same seat', async () => {
    const code = 'WXYZ34';
    const aya = await createRoom(code, 'Aya');
    if (!aya.token) throw new Error('host token missing');
    const before = await getRoom(code);
    const oldConnId = before?.seats[0]?.activeConnId;
    expect(oldConnId).toBeTruthy();

    const replacement = await connect(code);
    replacement.send({ t: 'join', token: aya.token });
    const joined = expectJoined(await replacement.next((m) => m.t === 'joined'));
    expect(joined.view.you.id).toBe(aya.playerId);
    expect(joined.seq).toBe(1);

    const closedMessage = await aya.next((m) => m.t === 'closed');
    expect(closedMessage).toEqual({ t: 'closed', reason: 'replaced' });
    const closeEvent = await aya.closed;
    expect(closeEvent.code).toBe(4001);

    const after = await getRoom(code);
    expect(after?.seats).toHaveLength(1);
    expect(after?.seats[0]?.online).toBe(true);
    expect(after?.seats[0]?.activeConnId).not.toBeNull();
    expect(after?.seats[0]?.activeConnId).not.toBe(oldConnId);

    replacement.send({ t: 'startNextRound' });
    const error = await nextError(replacement);
    expect(error.code).toBe('wrong_phase');
  });

  it('rejects duplicate join and unsupported bound messages without mutating room state', async () => {
    const code = 'BCDEFG';
    const aya = await createRoom(code, 'Aya');
    const before = await getRoom(code);

    aya.send({ t: 'join', name: 'Other' });
    expect((await nextError(aya)).code).toBe('already_joined');
    aya.send({ t: 'startNextRound' });
    const error = await nextError(aya);
    expect(error.code).toBe('wrong_phase');

    const after = await getRoom(code);
    expect(after?.seq).toBe(before?.seq);
    expect(after?.phase).toBe(before?.phase);
    expect(after?.hostId).toBe(before?.hostId);
    expect(after?.settings).toEqual(before?.settings);
    expect(after?.seats.map((seat) => seat.id)).toEqual(
      before?.seats.map((seat) => seat.id),
    );
  });

  it('prevents two concurrent creates on the same code', async () => {
    const code = 'YZ2345';
    const a = await connect(code);
    const b = await connect(code);
    a.send({ t: 'join', create: true, name: 'A' });
    b.send({ t: 'join', create: true, name: 'B' });

    const results = await Promise.all([
      a.next((m) => m.t === 'joined' || m.t === 'error'),
      b.next((m) => m.t === 'joined' || m.t === 'error'),
    ]);
    const joinedMessages = results.filter((m): m is JoinedMessage => m.t === 'joined');
    const errorMessages = results.filter((m): m is ErrorMessage => m.t === 'error');
    expect(joinedMessages).toHaveLength(1);
    expect(errorMessages).toHaveLength(1);
    expect(errorMessages[0]?.code).toBe('room_exists');
    expect(joinedMessages[0]?.seq).toBe(1);

    const winnerId = joinedMessages[0]?.view.you.id;
    const snapshot = await getRoom(code);
    expect(snapshot?.seats).toHaveLength(1);
    expect(snapshot?.hostId).toBe(winnerId);
    expect(snapshot?.seats[0]?.id).toBe(winnerId);
  });

  it('allows only one concurrent join for the last seat', async () => {
    const code = '56789A';
    await createRoom(code, 'P1');
    await joinRoom(code, 'P2');
    await joinRoom(code, 'P3');

    const c = await connect(code);
    const d = await connect(code);
    c.send({ t: 'join', name: 'P4a' });
    d.send({ t: 'join', name: 'P4b' });

    const results = await Promise.all([
      c.next((m) => m.t === 'joined' || m.t === 'error'),
      d.next((m) => m.t === 'joined' || m.t === 'error'),
    ]);
    const joinedMessages = results.filter((m): m is JoinedMessage => m.t === 'joined');
    const errorMessages = results.filter((m): m is ErrorMessage => m.t === 'error');
    expect(joinedMessages).toHaveLength(1);
    expect(errorMessages).toHaveLength(1);
    expect(errorMessages[0]?.code).toBe('room_full');

    const snapshot = await getRoom(code);
    expect(snapshot?.seats).toHaveLength(4);
    const ids = snapshot?.seats.map((seat) => seat.id) ?? [];
    const hashes = snapshot?.seats.map((seat) => seat.tokenHash) ?? [];
    expect(new Set(ids).size).toBe(4);
    expect(new Set(hashes).size).toBe(4);
  });

  it('treats an expired room as nonexistent on join', async () => {
    const code = 'EFGHJK';
    const host = await createRoom(code, 'Aya');
    if (!host.token) throw new Error('host token missing');
    await patchRoom(code, (room) => {
      room.expiresAt = Date.now() - 1;
    });

    const rejoin = await connect(code);
    rejoin.send({ t: 'join', token: host.token });
    expect((await nextError(rejoin)).code).toBe('room_not_found');
    expect(await getRoom(code)).toBeUndefined();

    const created = await createRoom(code, 'New');
    expect(created.view.hostId).toBe(created.playerId);
    expect((await getRoom(code))?.seq).toBe(1);
  });
});

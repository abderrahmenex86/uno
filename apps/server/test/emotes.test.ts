import { describe, expect, it } from 'vitest';
import { EMOTE_COOLDOWN_MS } from '@uno/protocol';
import type {
  EmoteId,
  EmoteMessage,
  ErrorMessage,
  ServerMessage,
  StateMessage,
} from '@uno/protocol';
import type { RoomSnapshot } from '../src/room-state';
import {
  clientsByPlayerId,
  connect,
  driveToNonPlaying,
  getRoom,
  invitePlayers,
  patchRoom,
  startGame,
  waitForClientSeq,
  waitForSnapshot,
  type TestClient,
} from './helpers';

function expectEmote(message: ServerMessage): EmoteMessage {
  expect(message.t).toBe('emote');
  if (message.t !== 'emote') throw new Error(`expected emote, got ${message.t}`);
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

async function nextEmote(
  client: TestClient,
  playerId: string,
  emoteId: EmoteId,
): Promise<EmoteMessage> {
  return expectEmote(
    await client.next(
      (m) => m.t === 'emote' && m.playerId === playerId && m.emoteId === emoteId,
    ),
  );
}

async function requireRoom(code: string): Promise<RoomSnapshot> {
  const room = await getRoom(code);
  if (!room) throw new Error(`room ${code} missing`);
  return room;
}

function settle(ms = 60): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stateCount(client: TestClient): number {
  return client.messages.filter((message) => message.t === 'state').length;
}

function emoteCount(client: TestClient): number {
  return client.messages.filter((message) => message.t === 'emote').length;
}

// Emotes still persist the routine activity touch (lastActivityAt/expiresAt and
// the sender's lastSeenAt), so compare snapshots with only those timestamps
// normalized away.
function stableSnapshot(room: RoomSnapshot): RoomSnapshot {
  return {
    ...room,
    lastActivityAt: 0,
    expiresAt: 0,
    seats: room.seats.map((seat) => ({ ...seat, lastSeenAt: 0 })),
  };
}

async function awaitEmoteEverywhere(
  clients: readonly TestClient[],
  playerId: string,
  emoteId: EmoteId,
): Promise<void> {
  for (const client of clients) {
    const message = await nextEmote(client, playerId, emoteId);
    expect(message).toEqual({ t: 'emote', playerId, emoteId });
  }
}

async function settleLobby(code: string, clients: readonly TestClient[]): Promise<void> {
  const room = await requireRoom(code);
  for (const client of clients) {
    await waitForClientSeq(client, room.seq);
  }
  await settle(30);
}

describe('Room emotes', () => {
  it('broadcasts lobby emotes to active bound sockets including the sender and excludes stale/unbound sockets', async () => {
    const code = 'E2LOBB';
    const [a, b, c] = await invitePlayers(code, ['Aya', 'Bilal', 'Chloé']);
    if (!a || !b || !c) throw new Error('missing clients');
    await settleLobby(code, [a, b, c]);
    const unbound = await connect(code);

    await patchRoom(code, (room) => {
      const seat = room.seats.find((candidate) => candidate.id === b.playerId);
      if (!seat) throw new Error('missing Bilal seat');
      seat.activeConnId = 'stale-connection';
    });
    const before = await requireRoom(code);
    const beforeKeys = Object.keys(before).sort();
    const beforeStateCounts = [a, b, c, unbound].map(stateCount);

    a.send({ t: 'emote', emoteId: 'laugh' });

    await awaitEmoteEverywhere([a, c], a.playerId, 'laugh');
    await settle();
    expect(emoteCount(a)).toBe(1);
    expect(emoteCount(c)).toBe(1);
    expect(emoteCount(b)).toBe(0);
    expect(emoteCount(unbound)).toBe(0);
    expect([a, b, c, unbound].map(stateCount)).toEqual(beforeStateCounts);

    const after = await requireRoom(code);
    expect(Object.keys(after).sort()).toEqual(beforeKeys);
    expect(stableSnapshot(after)).toEqual(stableSnapshot(before));
    expect(after.seq).toBe(before.seq);

    const previousView = [...a.messages]
      .reverse()
      .find(
        (message): message is StateMessage =>
          message.t === 'state' && message.seq === before.seq,
      );
    expect(previousView).toBeDefined();
    a.send({ t: 'sync' });
    const sync = await a.next((m) => m.t === 'state' && m.seq === before.seq);
    if (sync.t !== 'state') throw new Error('expected sync state');
    expect(sync.view).toEqual(previousView?.view);

    unbound.close(1000);
  });

  it('broadcasts emotes while playing without bumping seq or broadcasting state', async () => {
    const code = 'E2PLAY';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    for (const client of [a, b]) {
      await waitForClientSeq(client, started.seq);
    }
    await settle(30);

    const before = await requireRoom(code);
    const beforeKeys = Object.keys(before).sort();
    const beforeStateCounts = [a, b].map(stateCount);

    b.send({ t: 'emote', emoteId: 'clap' });

    await awaitEmoteEverywhere([a, b], b.playerId, 'clap');
    await settle();
    const after = await requireRoom(code);
    expect(after.seq).toBe(before.seq);
    expect(stableSnapshot(after)).toEqual(stableSnapshot(before));
    expect(Object.keys(after).sort()).toEqual(beforeKeys);
    expect([a, b].map(stateCount)).toEqual(beforeStateCounts);
    expect([a, b].map(emoteCount)).toEqual([1, 1]);
  });

  it('broadcasts emotes during roundOver', async () => {
    const code = 'E2ROUN';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const lobby = await requireRoom(code);
    a.send({ t: 'updateSettings', patch: { matchMode: 'to500' } });
    await waitForSnapshot(code, (room) => room.seq === lobby.seq + 1);
    await startGame(code, a);
    const roundOver = await driveToNonPlaying(code, clientsByPlayerId([a, b]));
    expect(roundOver.phase).toBe('roundOver');
    for (const client of [a, b]) {
      await waitForClientSeq(client, roundOver.seq);
    }
    await settle(30);

    const before = await requireRoom(code);
    const beforeStateCounts = [a, b].map(stateCount);

    a.send({ t: 'emote', emoteId: 'gg' });

    await awaitEmoteEverywhere([a, b], a.playerId, 'gg');
    await settle();
    const after = await requireRoom(code);
    expect(after.phase).toBe('roundOver');
    expect(after.seq).toBe(before.seq);
    expect(stableSnapshot(after)).toEqual(stableSnapshot(before));
    expect([a, b].map(stateCount)).toEqual(beforeStateCounts);
  });

  it('broadcasts emotes during matchOver', async () => {
    const code = 'E2MATC';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    await startGame(code, a);
    const matchOver = await driveToNonPlaying(code, clientsByPlayerId([a, b]));
    expect(matchOver.phase).toBe('matchOver');
    for (const client of [a, b]) {
      await waitForClientSeq(client, matchOver.seq);
    }
    await settle(30);

    const before = await requireRoom(code);
    const beforeStateCounts = [a, b].map(stateCount);

    b.send({ t: 'emote', emoteId: 'oops' });

    await awaitEmoteEverywhere([a, b], b.playerId, 'oops');
    await settle();
    const after = await requireRoom(code);
    expect(after.phase).toBe('matchOver');
    expect(after.seq).toBe(before.seq);
    expect(stableSnapshot(after)).toEqual(stableSnapshot(before));
    expect([a, b].map(stateCount)).toEqual(beforeStateCounts);
  });

  it('rejects an immediate repeat emote during cooldown without broadcast or state change, then allows it after 2s', async () => {
    const code = 'E2COOL';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    await settleLobby(code, [a, b]);

    a.send({ t: 'emote', emoteId: 'laugh' });
    await awaitEmoteEverywhere([a, b], a.playerId, 'laugh');
    await settle();
    const afterFirst = await requireRoom(code);
    const stableAfterFirst = stableSnapshot(afterFirst);
    const stateCountsAfterFirst = [a, b].map(stateCount);
    const emoteCountsAfterFirst = [a, b].map(emoteCount);

    a.send({ t: 'emote', emoteId: 'clap' });
    const error = await nextError(a);
    expect(error).toEqual({
      t: 'error',
      code: 'illegal_action',
      message: 'Wait a moment before sending another emote',
    });

    await settle();
    const duringCooldown = await requireRoom(code);
    expect(duringCooldown.seq).toBe(afterFirst.seq);
    expect(stableSnapshot(duringCooldown)).toEqual(stableAfterFirst);
    expect([a, b].map(stateCount)).toEqual(stateCountsAfterFirst);
    expect([a, b].map(emoteCount)).toEqual(emoteCountsAfterFirst);
    expect(b.messages.some((message) => message.t === 'error')).toBe(false);

    b.send({ t: 'emote', emoteId: 'cool' });
    await awaitEmoteEverywhere([a, b], b.playerId, 'cool');

    await new Promise((resolve) => setTimeout(resolve, EMOTE_COOLDOWN_MS + 50));

    a.send({ t: 'emote', emoteId: 'gg' });
    await awaitEmoteEverywhere([a, b], a.playerId, 'gg');
  });

  it('broadcasts prelude state changes with a seq bump before an accepted emote', async () => {
    const code = 'E2PREA';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    await settleLobby(code, [a, b]);
    const before = await requireRoom(code);

    await patchRoom(code, (room) => {
      const seat = room.seats.find((candidate) => candidate.id === b.playerId);
      if (!seat) throw new Error('missing Bilal seat');
      seat.online = false;
      seat.offlineSince = Date.now();
    });

    b.send({ t: 'emote', emoteId: 'laugh' });

    const stateA = await waitForClientSeq(a, before.seq + 1);
    const stateB = await waitForClientSeq(b, before.seq + 1);
    for (const state of [stateA, stateB]) {
      expect(state.t).toBe('state');
      if (state.t !== 'state') throw new Error('expected state');
      expect(state.seq).toBe(before.seq + 1);
      expect(
        state.view.players.find((player) => player.id === b.playerId)?.online,
      ).toBe(true);
    }
    await awaitEmoteEverywhere([a, b], b.playerId, 'laugh');
    await settle();
    const after = await requireRoom(code);
    expect(after.seq).toBe(before.seq + 1);
    const seatB = after.seats.find((seat) => seat.id === b.playerId);
    expect(seatB?.online).toBe(true);
    expect(seatB?.offlineSince).toBeNull();
  });

  it('broadcasts prelude state changes with a seq bump before a cooldown rejection', async () => {
    const code = 'E2PRER';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    await settleLobby(code, [a, b]);

    b.send({ t: 'emote', emoteId: 'laugh' });
    await awaitEmoteEverywhere([a, b], b.playerId, 'laugh');
    await settle();
    const before = await requireRoom(code);
    const beforeEmoteCounts = [a, b].map(emoteCount);

    await patchRoom(code, (room) => {
      const seat = room.seats.find((candidate) => candidate.id === b.playerId);
      if (!seat) throw new Error('missing Bilal seat');
      seat.online = false;
      seat.offlineSince = Date.now();
    });

    b.send({ t: 'emote', emoteId: 'clap' });
    const error = await nextError(b);
    expect(error).toEqual({
      t: 'error',
      code: 'illegal_action',
      message: 'Wait a moment before sending another emote',
    });

    const stateA = await waitForClientSeq(a, before.seq + 1);
    expect(stateA.t).toBe('state');
    if (stateA.t !== 'state') throw new Error('expected state');
    expect(stateA.seq).toBe(before.seq + 1);
    expect(
      stateA.view.players.find((player) => player.id === b.playerId)?.online,
    ).toBe(true);

    await settle();
    const after = await requireRoom(code);
    expect(after.seq).toBe(before.seq + 1);
    expect(after.seats.find((seat) => seat.id === b.playerId)?.online).toBe(true);
    expect([a, b].map(emoteCount)).toEqual(beforeEmoteCounts);
  });

  it('rejects unknown emote ids at protocol parse before the handler and does not consume cooldown', async () => {
    const code = 'E2PRSE';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    await settleLobby(code, [a, b]);
    const before = await requireRoom(code);
    const beforeStateCounts = [a, b].map(stateCount);

    a.sendRaw(JSON.stringify({ t: 'emote', emoteId: 'wave' }));
    const error = await nextError(a);
    expect(error.code).toBe('bad_message');

    await settle();
    const after = await requireRoom(code);
    expect(after.seq).toBe(before.seq);
    expect(stableSnapshot(after)).toEqual(stableSnapshot(before));
    expect([a, b].map(stateCount)).toEqual(beforeStateCounts);
    expect([a, b].map(emoteCount)).toEqual([0, 0]);
    expect(b.messages.some((message) => message.t === 'error')).toBe(false);

    a.send({ t: 'emote', emoteId: 'laugh' });
    await awaitEmoteEverywhere([a, b], a.playerId, 'laugh');
  });

  it('rejects emotes from an unbound socket without broadcast or state change', async () => {
    const code = 'E2UNBD';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    await settleLobby(code, [a, b]);
    const unbound = await connect(code);
    const before = await requireRoom(code);
    const beforeStateCounts = [a, b].map(stateCount);

    unbound.send({ t: 'emote', emoteId: 'cool' });
    const error = await nextError(unbound);
    expect(error.code).toBe('not_joined');

    await settle();
    const after = await requireRoom(code);
    expect(after.seq).toBe(before.seq);
    expect(stableSnapshot(after)).toEqual(stableSnapshot(before));
    expect([a, b].map(stateCount)).toEqual(beforeStateCounts);
    expect([a, b].map(emoteCount)).toEqual([0, 0]);
    unbound.close(1000);
  });
});

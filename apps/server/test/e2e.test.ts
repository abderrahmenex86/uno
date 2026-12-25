import { describe, expect, it } from 'vitest';
import { autoPlayActions } from '@uno/engine';
import {
  MAX_FRAME_BYTES,
  type ErrorMessage,
  type JoinedMessage,
  type ServerMessage,
  type StateMessage,
} from '@uno/protocol';
import {
  applyJoined,
  clientsByPlayerId,
  closeAndAwaitOffline,
  connectWorker,
  createRoom,
  driveToNonPlaying,
  getRoom,
  invitePlayers,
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

function expectJoined(message: ServerMessage): JoinedMessage {
  expect(message.t).toBe('joined');
  if (message.t !== 'joined') throw new Error(`expected joined, got ${message.t}`);
  return message;
}

async function nextError(client: TestClient): Promise<ErrorMessage> {
  return expectError(await client.next((m) => m.t === 'error'));
}

describe('Worker end-to-end and hardening', () => {
  it('drives a game end-to-end through the Worker WebSocket route', async () => {
    const code = 'ABCDEF';
    const a = await connectWorker(code);
    a.send({ t: 'join', create: true, name: 'Aya' });
    const joinedA = expectJoined(await a.next((m) => m.t === 'joined'));
    applyJoined(a, joinedA);
    expect(joinedA.view.code).toBe(code);
    expect(joinedA.view.you.name).toBe('Aya');
    expect(joinedA.view.you.isHost).toBe(true);
    expect(joinedA.view.hostId).toBe(a.playerId);
    expect(joinedA.token).toBeTruthy();

    const b = await connectWorker(code);
    b.send({ t: 'join', name: 'Yacine' });
    const joinedB = expectJoined(await b.next((m) => m.t === 'joined'));
    applyJoined(b, joinedB);
    expect(joinedB.view.code).toBe(code);
    expect(joinedB.view.you.name).toBe('Yacine');
    expect(joinedB.view.you.isHost).toBe(false);
    expect(joinedB.view.hostId).toBe(a.playerId);
    expect(joinedB.view.players.map((player) => player.name)).toEqual(['Aya', 'Yacine']);

    const lobbyStateA = expectState(await waitForClientSeq(a, joinedB.seq));
    expect(lobbyStateA.view.code).toBe(code);
    expect(lobbyStateA.view.you.name).toBe('Aya');
    expect(lobbyStateA.view.you.isHost).toBe(true);
    expect(lobbyStateA.view.players.map((player) => player.name)).toEqual(['Aya', 'Yacine']);

    a.send({ t: 'startGame' });
    const started = await waitForSnapshot(
      code,
      (room) => room.phase === 'playing' && room.seq > joinedB.seq,
    );
    const engine = started.engine;
    if (!engine) throw new Error('missing engine after startGame');
    for (const [client, state] of [
      [a, expectState(await waitForClientSeq(a, started.seq))],
      [b, expectState(await waitForClientSeq(b, started.seq))],
    ] as const) {
      expect(state.seq).toBe(started.seq);
      expect(state.view.phase).toBe('playing');
      const game = state.view.game;
      expect(game).not.toBeNull();
      if (!game) throw new Error('missing game view');
      expect(game.phase).toBe('playing');
      expect(game.you.id).toBe(client.playerId);
    }

    const actions = autoPlayActions(engine);
    expect(actions.length).toBeGreaterThan(0);
    const action = actions[0];
    if (!action) throw new Error('missing auto-play action');
    const actor =
      engine.currentPlayerId === a.playerId
        ? a
        : engine.currentPlayerId === b.playerId
          ? b
          : null;
    if (!actor) throw new Error('missing actor client');
    actor.send({ t: 'action', action });

    const advanced = await waitForSnapshot(code, (room) => room.seq > started.seq);
    expect(advanced.seq).toBe(started.seq + 1);
    expect(JSON.stringify(advanced.engine)).not.toBe(JSON.stringify(engine));
    for (const client of [a, b]) {
      const state = expectState(await waitForClientSeq(client, advanced.seq));
      expect(state.seq).toBe(advanced.seq);
      expect(state.view.phase).toBe('playing');
      expect(state.view.game).not.toBeNull();
    }

    a.close(1000);
    b.close(1000);
    await Promise.all([a.closed, b.closed]);
  });

  it('rejects a second join from a bound socket without mutating the room', async () => {
    const code = 'GHJKMN';
    const a = await createRoom(code, 'Aya');
    const before = await getRoom(code);
    a.send({ t: 'join', name: 'Other' });
    expect((await nextError(a)).code).toBe('already_joined');
    expect(await getRoom(code)).toEqual(before);
  });

  it('rejects a malformed action payload from the current actor without mutating the engine', async () => {
    const code = 'PQRSTU';
    const [a, b] = await invitePlayers(code, ['Aya', 'Yacine']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    if (!started.engine) throw new Error('missing engine');
    const actorId = started.engine.currentPlayerId;
    const actor = actorId === a.playerId ? a : b;
    const engineBefore = JSON.stringify(started.engine);

    actor.sendRaw('{"t":"action","action":{"type":"drawCard","extra":1}}');
    expect((await nextError(actor)).code).toBe('bad_message');
    const after = await getRoom(code);
    expect(after?.seq).toBe(started.seq);
    expect(JSON.stringify(after?.engine)).toBe(engineBefore);
  });

  it('rejects an oversized frame and keeps the socket usable', async () => {
    const code = 'VWXYZ2';
    const a = await createRoom(code, 'Aya');
    const before = await getRoom(code);
    if (!before) throw new Error('missing room snapshot');

    a.sendRaw('x'.repeat(MAX_FRAME_BYTES + 1));
    expect((await nextError(a)).code).toBe('bad_message');
    expect(await getRoom(code)).toEqual(before);

    a.send({ t: 'sync' });
    const state = expectState(await a.next((m) => m.t === 'state'));
    expect(state.seq).toBe(before.seq);
    expect(state.view.code).toBe(code);
    expect(state.view.you.name).toBe('Aya');
  });

  it('rejects closeRoom from a non-host without closing the room', async () => {
    const code = '345678';
    const [a, b] = await invitePlayers(code, ['Aya', 'Yacine']);
    if (!a || !b) throw new Error('missing clients');
    const before = await getRoom(code);
    if (!before) throw new Error('missing room snapshot');

    b.send({ t: 'closeRoom' });
    expect((await nextError(b)).code).toBe('not_host');
    const after = await getRoom(code);
    expect(after?.seq).toBe(before.seq);
    expect(after?.phase).toBe(before.phase);
    expect(after?.hostId).toBe(before.hostId);
    expect(after?.settings).toEqual(before.settings);
    expect(after?.engine).toEqual(before.engine);
    expect(after?.seats.map((seat) => seat.id)).toEqual(
      before.seats.map((seat) => seat.id),
    );
    expect(after?.seats.every((seat) => seat.online)).toBe(true);

    a.send({ t: 'sync' });
    const state = expectState(
      await a.next((m) => m.t === 'state' && m.seq === before.seq),
    );
    expect(state.view.hostId).toBe(a.playerId);
    expect(state.view.players).toHaveLength(2);
  });

  it('rejects host removal of an unseated player and of the host themself', async () => {
    const code = '9ABCDE';
    const [a, b] = await invitePlayers(code, ['Aya', 'Yacine']);
    if (!a || !b) throw new Error('missing clients');

    a.send({ t: 'removePlayer', playerId: b.playerId });
    expect(await b.next((m) => m.t === 'closed')).toEqual({
      t: 'closed',
      reason: 'removed',
    });
    const afterRemove = await waitForSnapshot(code, (room) => room.seats.length === 1);
    expect(afterRemove.seats.map((seat) => seat.id)).toEqual([a.playerId]);

    a.send({ t: 'removePlayer', playerId: b.playerId });
    expect((await nextError(a)).code).toBe('unknown_player');
    a.send({ t: 'removePlayer', playerId: a.playerId });
    expect((await nextError(a)).code).toBe('illegal_action');

    const after = await getRoom(code);
    expect(after?.seq).toBe(afterRemove.seq);
    expect(after?.seats.map((seat) => seat.id)).toEqual([a.playerId]);
    expect(after?.hostId).toBe(a.playerId);
    expect(after?.phase).toBe('lobby');
  });

  it('refuses a rematch when only one seat remains at matchOver', async () => {
    const code = 'FGHJKM';
    const [a, b] = await invitePlayers(code, ['Aya', 'Yacine']);
    if (!a || !b) throw new Error('missing clients');
    await startGame(code, a);
    const ended = await driveToNonPlaying(code, clientsByPlayerId([a, b]));
    expect(ended.phase).toBe('matchOver');
    expect(ended.engine?.phase).toBe('matchOver');

    const offline = await closeAndAwaitOffline(code, b, a);
    expect(offline.phase).toBe('matchOver');
    a.send({ t: 'removePlayer', playerId: b.playerId });
    const afterRemove = await waitForSnapshot(
      code,
      (room) => room.seats.length === 1 && room.phase === 'matchOver',
    );
    expect(afterRemove.seats.map((seat) => seat.id)).toEqual([a.playerId]);
    const engineAfterRemove = afterRemove.engine;
    if (!engineAfterRemove) throw new Error('missing engine after removal');
    expect(engineAfterRemove.phase).toBe('matchOver');
    expect(engineAfterRemove.players.map((player) => player.id)).toEqual([a.playerId]);
    const engineBefore = JSON.stringify(engineAfterRemove);
    const seqBefore = afterRemove.seq;

    a.send({ t: 'rematch' });
    expect((await nextError(a)).code).toBe('not_enough_players');
    const after = await getRoom(code);
    expect(after?.phase).toBe('matchOver');
    expect(after?.seats.map((seat) => seat.id)).toEqual([a.playerId]);
    expect(after?.seq).toBe(seqBefore);
    expect(JSON.stringify(after?.engine)).toBe(engineBefore);
    expect(after?.engine?.phase).toBe('matchOver');
  });

  it('answers sync during roundOver with the roundResult view', async () => {
    const code = 'NPRSTU';
    const [a, b] = await invitePlayers(code, ['Aya', 'Yacine']);
    if (!a || !b) throw new Error('missing clients');
    a.send({ t: 'updateSettings', patch: { matchMode: 'to500' } });
    const configured = await waitForSnapshot(
      code,
      (room) => room.settings.matchMode === 'to500',
    );
    await waitForClientSeq(a, configured.seq);
    await waitForClientSeq(b, configured.seq);
    await startGame(code, a);

    const roundOver = await driveToNonPlaying(code, clientsByPlayerId([a, b]));
    expect(roundOver.phase).toBe('roundOver');
    const roundOverEngine = roundOver.engine;
    if (!roundOverEngine) throw new Error('missing engine at roundOver');
    expect(roundOverEngine.roundResult).not.toBeNull();

    b.send({ t: 'sync' });
    const state = expectState(
      await b.next(
        (m) => m.t === 'state' && m.seq === roundOver.seq && m.events.length === 0,
      ),
    );
    expect(state.seq).toBe(roundOver.seq);
    expect(state.view.phase).toBe('roundOver');
    const game = state.view.game;
    expect(game).not.toBeNull();
    if (!game) throw new Error('missing game view at roundOver');
    expect(game.phase).toBe('roundOver');
    expect(game.roundResult).not.toBeNull();
    expect(game.roundResult?.round).toBe(roundOverEngine.roundResult?.round);
  });
});

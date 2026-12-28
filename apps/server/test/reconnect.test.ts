import { describe, expect, it } from 'vitest';
import { evictDurableObject } from 'cloudflare:test';
import { autoPlayActions } from '@uno/engine';
import {
  CLOSE_CODES,
  type ClosedMessage,
  type ErrorMessage,
  type JoinedMessage,
  type ServerMessage,
  type StateMessage,
} from '@uno/protocol';
import {
  clientsByPlayerId,
  closeAndAwaitOffline,
  connect,
  getRoom,
  invitePlayers,
  joinRoom,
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

async function nextError(client: TestClient): Promise<ErrorMessage> {
  return expectError(await client.next((m) => m.t === 'error'));
}

async function settle(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Reconnect, replacement, and hibernation', () => {
  it('lets a player reconnect with a token mid-game and restores their seat', async () => {
    const code = '234567';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    await startGame(code, a);

    const offline = await closeAndAwaitOffline(code, b, a);
    const offlineState = expectState(await waitForClientSeq(a, offline.seq));
    expect(
      offlineState.view.players.find((player) => player.id === b.playerId)?.online,
    ).toBe(false);
    const engineBefore = offline.engine;
    if (!engineBefore) throw new Error('missing engine');
    const bHandBefore = engineBefore.players.find((player) => player.id === b.playerId)?.hand;
    if (!bHandBefore) throw new Error('missing B hand');
    const bWasActor = engineBefore.currentPlayerId === b.playerId;
    if (bWasActor) {
      expect(offline.offlineAbortAt).not.toBeNull();
      expect(offlineState.view.offlineWaitInMs).not.toBeNull();
    } else {
      expect(offline.offlineAbortAt).toBeNull();
      expect(offlineState.view.offlineWaitInMs).toBeNull();
    }

    if (!b.token) throw new Error('missing B token');
    const b2 = await connect(code);
    b2.send({ t: 'join', token: b.token });
    const joined = expectJoined(await b2.next((m) => m.t === 'joined'));
    expect('token' in joined).toBe(false);
    expect(joined.view.you.id).toBe(b.playerId);
    expect(joined.view.offlineWaitInMs).toBeNull();
    expect(
      joined.view.players.find((player) => player.id === b.playerId)?.online,
    ).toBe(true);
    const game = joined.view.game;
    expect(game).not.toBeNull();
    if (!game) throw new Error('missing game view');
    expect(game.you.id).toBe(b.playerId);
    expect(game.you.hand.map((card) => card.id)).toEqual(
      bHandBefore.map((card) => card.id),
    );

    const online = await waitForSnapshot(code, (room) => {
      const seat = room.seats.find((candidate) => candidate.id === b.playerId);
      return room.seq > offline.seq && seat?.online === true;
    });
    expect(online.seq).toBe(offline.seq + 1);
    expect(online.offlineAbortAt).toBeNull();
    expect(joined.seq).toBe(online.seq);
    const stateA = expectState(await waitForClientSeq(a, online.seq));
    expect(stateA.view.offlineWaitInMs).toBeNull();
    expect(
      stateA.view.players.find((player) => player.id === b.playerId)?.online,
    ).toBe(true);
    const seatB = online.seats.find((candidate) => candidate.id === b.playerId);
    expect(seatB?.online).toBe(true);
    expect(seatB?.offlineSince).toBeNull();
    expect(seatB?.activeConnId).not.toBeNull();

    const onlineEngine = online.engine;
    if (!onlineEngine) throw new Error('missing engine after reconnect');
    expect(onlineEngine.players.find((player) => player.id === b.playerId)?.hand.map((c) => c.id)).toEqual(
      bHandBefore.map((card) => card.id),
    );

    if (bWasActor) {
      const actions = autoPlayActions(onlineEngine);
      expect(actions.length).toBeGreaterThan(0);
      const action = actions[0];
      if (!action) throw new Error('missing action');
      b2.send({ t: 'action', action });
      const advanced = await waitForSnapshot(code, (room) => room.seq > online.seq);
      const stateB = expectState(await waitForClientSeq(b2, advanced.seq));
      expect(stateB.seq).toBe(advanced.seq);
    } else {
      b2.send({ t: 'sync' });
      const stateB = expectState(await b2.next((m) => m.t === 'state'));
      expect(stateB.view.you.id).toBe(b.playerId);
    }
  });

  it('replaces an existing socket mid-game without marking the seat offline', async () => {
    const code = 'EFGHJK';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    const oldConnId = started.seats.find((seat) => seat.id === b.playerId)?.activeConnId;
    expect(oldConnId).toBeTruthy();
    if (!started.engine) throw new Error('missing engine');
    const bHandBefore = started.engine.players.find((player) => player.id === b.playerId)?.hand;
    if (!bHandBefore) throw new Error('missing B hand');
    if (!b.token) throw new Error('missing B token');

    const b2 = await connect(code);
    b2.send({ t: 'join', token: b.token });
    const joined = expectJoined(await b2.next((m) => m.t === 'joined'));
    expect('token' in joined).toBe(false);
    expect(joined.seq).toBe(started.seq);
    expect(joined.view.you.id).toBe(b.playerId);
    const joinedGame = joined.view.game;
    expect(joinedGame).not.toBeNull();
    if (!joinedGame) throw new Error('missing game view');
    expect(joinedGame.you.hand.map((card) => card.id)).toEqual(
      bHandBefore.map((card) => card.id),
    );

    expect(expectClosed(await b.next((m) => m.t === 'closed'))).toEqual({
      t: 'closed',
      reason: 'replaced',
    });
    expect((await b.closed).code).toBe(CLOSE_CODES.replaced);

    b2.send({ t: 'sync' });
    const syncState = expectState(await b2.next((m) => m.t === 'state'));
    expect(syncState.view.you.id).toBe(b.playerId);
    await settle(50);

    const after = await waitForSnapshot(code, (room) => {
      const seat = room.seats.find((candidate) => candidate.id === b.playerId);
      return (
        seat !== undefined &&
        seat.online === true &&
        seat.offlineSince === null &&
        seat.activeConnId !== null &&
        seat.activeConnId !== oldConnId
      );
    });
    expect(after.seq).toBe(started.seq);
    const newConnId = after.seats.find((seat) => seat.id === b.playerId)?.activeConnId;
    expect(newConnId).toBeTruthy();
    expect(newConnId).not.toBe(oldConnId);

    for (const message of a.messages) {
      if (message.t !== 'state') continue;
      const seatView = message.view.players.find((player) => player.id === b.playerId);
      if (seatView) expect(seatView.online).toBe(true);
    }
  });

  it('survives Durable Object eviction mid-game with hibernated sockets', async () => {
    const code = '89ABCD';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    if (!started.engine) throw new Error('missing engine');
    const actorId = started.engine.currentPlayerId;
    const actor = actorId === a.playerId ? a : b;
    const actions = autoPlayActions(started.engine);
    expect(actions.length).toBeGreaterThan(0);
    const action = actions[0];
    if (!action) throw new Error('missing action');

    await evictDurableObject(roomStub(code));

    actor.send({ t: 'action', action });
    const afterFirst = await waitForSnapshot(code, (room) => room.seq === started.seq + 1);
    const stateA = expectState(await waitForClientSeq(a, afterFirst.seq));
    const stateB = expectState(await waitForClientSeq(b, afterFirst.seq));
    expect(stateA.seq).toBe(afterFirst.seq);
    expect(stateB.seq).toBe(afterFirst.seq);
    expect(JSON.stringify(afterFirst.engine)).not.toBe(JSON.stringify(started.engine));

    let currentSeq = afterFirst.seq;
    const secondEngine = afterFirst.engine;
    if (secondEngine?.phase === 'playing') {
      const nextActions = autoPlayActions(secondEngine);
      const nextActorId = secondEngine.currentPlayerId;
      expect([a.playerId, b.playerId]).toContain(nextActorId);
      const nextActor = nextActorId === a.playerId ? a : b;
      const nextAction = nextActions[0];
      if (nextAction) {
        nextActor.send({ t: 'action', action: nextAction });
        const afterSecond = await waitForSnapshot(
          code,
          (room) => room.seq === afterFirst.seq + 1,
        );
        await waitForClientSeq(a, afterSecond.seq);
        await waitForClientSeq(b, afterSecond.seq);
        currentSeq = afterSecond.seq;
      }
    }

    const persisted = await getRoom(code);
    expect(persisted?.seq).toBe(currentSeq);
    b.send({ t: 'sync' });
    const syncState = expectState(
      await b.next((m) => m.t === 'state' && m.seq === currentSeq),
    );
    expect(syncState.seq).toBe(currentSeq);
  });

  it('invalidates a removed seat token and allows a fresh tokenless join in the lobby', async () => {
    const code = 'CDEFGH';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    await startGame(code, a);

    const offline = await closeAndAwaitOffline(code, b, a);
    expect(offline.phase).toBe('playing');
    a.send({ t: 'removePlayer', playerId: b.playerId });
    const after = await waitForSnapshot(
      code,
      (room) =>
        room.phase === 'lobby' &&
        room.engine === null &&
        room.seats.length === 1 &&
        room.seats[0]?.id === a.playerId,
    );
    const stateA = expectState(await waitForClientSeq(a, after.seq));
    expect(stateA.view.phase).toBe('lobby');

    if (!b.token) throw new Error('missing B token');
    const stale = await connect(code);
    stale.send({ t: 'join', token: b.token });
    expect((await nextError(stale)).code).toBe('bad_token');

    const fresh = await joinRoom(code, 'Bilal');
    expect(fresh.playerId).not.toBe(b.playerId);
    expect(fresh.token).toBeDefined();
    expect(fresh.token).not.toBe(b.token);
    expect(fresh.view.phase).toBe('lobby');
    expect(fresh.view.you.id).toBe(fresh.playerId);

    const withFresh = await waitForSnapshot(
      code,
      (room) =>
        room.seats.length === 2 && room.seats.some((seat) => seat.id === fresh.playerId),
    );
    expect(withFresh.seats.some((seat) => seat.id === b.playerId)).toBe(false);
    const stateFresh = expectState(await waitForClientSeq(a, withFresh.seq));
    expect(stateFresh.view.players.map((player) => player.id)).toEqual([
      a.playerId,
      fresh.playerId,
    ]);
  });
});

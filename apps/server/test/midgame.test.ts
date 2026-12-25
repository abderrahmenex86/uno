import { describe, expect, it } from 'vitest';
import {
  CLOSE_CODES,
  type ClosedMessage,
  type ErrorMessage,
  type ServerMessage,
  type StateMessage,
} from '@uno/protocol';
import {
  clientsByPlayerId,
  closeAndAwaitOffline,
  connect,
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

function expectClosed(message: ServerMessage): ClosedMessage {
  expect(message.t).toBe('closed');
  if (message.t !== 'closed') throw new Error(`expected closed, got ${message.t}`);
  return message;
}

async function nextError(client: TestClient): Promise<ErrorMessage> {
  return expectError(await client.next((m) => m.t === 'error'));
}

describe('Mid-game leave and remove', () => {
  it('lets a non-current player leave a 3P game and continues play with the remaining seats', async () => {
    const code = 'ABCDEF';
    const clients = await invitePlayers(code, ['Aya', 'Bilal', 'Chloé']);
    const [a, b, c] = clients;
    if (!a || !b || !c) throw new Error('missing clients');
    const started = await startGame(code, a);
    if (!started.engine) throw new Error('missing engine');
    const actorId = started.engine.currentPlayerId;
    const leaver = clients.find((client) => client.playerId !== actorId);
    if (!leaver) throw new Error('missing non-current leaver');
    const remaining = clients.filter((client) => client !== leaver);

    leaver.send({ t: 'leaveRoom' });
    expect(expectClosed(await leaver.next((m) => m.t === 'closed'))).toEqual({
      t: 'closed',
      reason: 'left',
    });
    expect((await leaver.closed).code).toBe(CLOSE_CODES.left);

    const afterLeave = await waitForSnapshot(
      code,
      (room) =>
        room.phase === 'playing' &&
        room.seats.length === 2 &&
        !room.seats.some((seat) => seat.id === leaver.playerId),
    );
    const remainingIds = remaining.map((client) => client.playerId).sort();
    expect(afterLeave.engine).not.toBeNull();
    expect((afterLeave.engine?.players ?? []).map((player) => player.id).sort()).toEqual(
      remainingIds,
    );
    expect(afterLeave.engine?.players.some((player) => player.id === leaver.playerId)).toBe(
      false,
    );

    for (const client of remaining) {
      const state = expectState(await waitForClientSeq(client, afterLeave.seq));
      expect(state.seq).toBe(afterLeave.seq);
      expect(state.view.phase).toBe('playing');
      expect(state.view.players.map((player) => player.id).sort()).toEqual(remainingIds);
      expect(
        state.events.some(
          (event) => event.type === 'playerRemoved' && event.playerId === leaver.playerId,
        ),
      ).toBe(true);
    }

    if (!leaver.token) throw new Error('missing leaver token');
    const stale = await connect(code);
    stale.send({ t: 'join', token: leaver.token });
    expect((await nextError(stale)).code).toBe('bad_token');

    const ended = await driveToNonPlaying(code, clientsByPlayerId(remaining));
    expect(ended.phase).toBe('matchOver');
  });

  it('transfers the host to the next online seat when the host leaves mid-game', async () => {
    const code = 'GHJKMN';
    const [a, b, c] = await invitePlayers(code, ['Aya', 'Bilal', 'Chloé']);
    if (!a || !b || !c) throw new Error('missing clients');
    await startGame(code, a);

    a.send({ t: 'leaveRoom' });
    expect(expectClosed(await a.next((m) => m.t === 'closed'))).toEqual({
      t: 'closed',
      reason: 'left',
    });
    expect((await a.closed).code).toBe(CLOSE_CODES.left);

    const after = await waitForSnapshot(
      code,
      (room) =>
        room.phase === 'playing' &&
        room.seats.length === 2 &&
        !room.seats.some((seat) => seat.id === a.playerId),
    );
    // B is the next online seat clockwise from A.
    expect(after.hostId).toBe(b.playerId);
    for (const client of [b, c]) {
      const state = expectState(await waitForClientSeq(client, after.seq));
      expect(state.seq).toBe(after.seq);
      expect(state.view.phase).toBe('playing');
      expect(state.view.hostId).toBe(after.hostId);
      expect(state.view.players.map((player) => player.id).sort()).toEqual(
        [b.playerId, c.playerId].sort(),
      );
      expect(state.view.you.isHost).toBe(client === b);
    }
    const snapshot = await getRoom(code);
    expect(snapshot?.hostId).toBe(after.hostId);
  });

  it('aborts a 2P game back to the lobby when a player leaves', async () => {
    const code = 'PQRSTU';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    await startGame(code, a);

    b.send({ t: 'leaveRoom' });
    expect(expectClosed(await b.next((m) => m.t === 'closed'))).toEqual({
      t: 'closed',
      reason: 'left',
    });
    expect((await b.closed).code).toBe(CLOSE_CODES.left);

    const after = await waitForSnapshot(
      code,
      (room) =>
        room.phase === 'lobby' &&
        room.engine === null &&
        room.seats.length === 1 &&
        room.seats[0]?.id === a.playerId,
    );
    const stateA = expectState(await waitForClientSeq(a, after.seq));
    expect(stateA.seq).toBe(after.seq);
    expect(stateA.view.phase).toBe('lobby');
    expect(stateA.view.game).toBeNull();
    expect(stateA.view.players.map((player) => player.id)).toEqual([a.playerId]);
    expect(stateA.view.hostId).toBe(a.playerId);
    expect(
      stateA.events.some(
        (event) => event.type === 'playerRemoved' && event.playerId === b.playerId,
      ),
    ).toBe(true);
    expect(stateA.events.some((event) => event.type === 'roundAborted')).toBe(true);
    expect(after.engine).toBeNull();
    expect(after.phase).toBe('lobby');
    expect(after.hostId).toBe(a.playerId);

    a.send({ t: 'startGame' });
    expect((await nextError(a)).code).toBe('not_enough_players');
  });

  it('lets the host remove an offline player mid-game', async () => {
    const code = 'WXYZ23';
    const [a, b, c] = await invitePlayers(code, ['Aya', 'Bilal', 'Chloé']);
    if (!a || !b || !c) throw new Error('missing clients');
    await startGame(code, a);

    const offline = await closeAndAwaitOffline(code, b, a);
    expect(offline.seats.find((seat) => seat.id === b.playerId)?.online).toBe(false);

    a.send({ t: 'removePlayer', playerId: b.playerId });
    const after = await waitForSnapshot(
      code,
      (room) =>
        room.seats.length === 2 && !room.seats.some((seat) => seat.id === b.playerId),
    );
    expect(after.seq).toBe(offline.seq + 1);
    expect(after.phase).toBe('playing');
    expect(after.engine).not.toBeNull();
    const remainingIds = [a.playerId, c.playerId].sort();
    expect((after.engine?.players ?? []).map((player) => player.id).sort()).toEqual(
      remainingIds,
    );
    expect(after.engine?.players.some((player) => player.id === b.playerId)).toBe(false);
    expect(remainingIds).toContain(after.engine?.currentPlayerId);

    for (const client of [a, c]) {
      const state = expectState(await waitForClientSeq(client, after.seq));
      expect(state.seq).toBe(after.seq);
      expect(state.view.phase).toBe('playing');
      expect(state.view.players.map((player) => player.id).sort()).toEqual(remainingIds);
      expect(
        state.events.some(
          (event) => event.type === 'playerRemoved' && event.playerId === b.playerId,
        ),
      ).toBe(true);
    }

    if (!b.token) throw new Error('missing B token');
    const stale = await connect(code);
    stale.send({ t: 'join', token: b.token });
    expect((await nextError(stale)).code).toBe('bad_token');
  });

  it('rejects mid-game removal of an online player and validates removal errors', async () => {
    const code = 'EFGHJK';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    const engineBefore = JSON.stringify(started.engine);

    b.send({ t: 'removePlayer', playerId: a.playerId });
    expect((await nextError(b)).code).toBe('not_host');
    a.send({ t: 'removePlayer', playerId: 'missing-id' });
    expect((await nextError(a)).code).toBe('unknown_player');
    a.send({ t: 'removePlayer', playerId: a.playerId });
    expect((await nextError(a)).code).toBe('illegal_action');
    a.send({ t: 'removePlayer', playerId: b.playerId });
    expect((await nextError(a)).code).toBe('player_online');

    const after = await getRoom(code);
    expect(after?.seq).toBe(started.seq);
    expect(after?.seats.map((seat) => seat.id)).toEqual([a.playerId, b.playerId]);
    expect(JSON.stringify(after?.engine)).toBe(engineBefore);
  });

  it('aborts to the lobby when the host removes the last other player in 2P', async () => {
    const code = '345678';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    await startGame(code, a);

    const offline = await closeAndAwaitOffline(code, b, a);
    a.send({ t: 'removePlayer', playerId: b.playerId });
    const after = await waitForSnapshot(
      code,
      (room) => room.phase === 'lobby' && room.engine === null && room.seats.length === 1,
    );
    expect(after.seq).toBe(offline.seq + 1);
    expect(after.seats[0]?.id).toBe(a.playerId);
    expect(after.hostId).toBe(a.playerId);

    const stateA = expectState(await waitForClientSeq(a, after.seq));
    expect(stateA.seq).toBe(after.seq);
    expect(stateA.view.phase).toBe('lobby');
    expect(stateA.view.game).toBeNull();
    expect(stateA.view.players.map((player) => player.id)).toEqual([a.playerId]);
    expect(stateA.view.hostId).toBe(a.playerId);
    expect(
      stateA.events.some(
        (event) => event.type === 'playerRemoved' && event.playerId === b.playerId,
      ),
    ).toBe(true);
    expect(stateA.events.some((event) => event.type === 'roundAborted')).toBe(true);
  });

  it('removes an offline player in roundOver and lets the next round start', async () => {
    const code = '9ABCDE';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    a.send({ t: 'updateSettings', patch: { matchMode: 'to500' } });
    await waitForSnapshot(code, (room) => room.settings.matchMode === 'to500');
    await startGame(code, a);

    const roundOver = await driveToNonPlaying(code, clientsByPlayerId([a, b]));
    expect(roundOver.phase).toBe('roundOver');
    if (!roundOver.engine) throw new Error('missing engine');
    const bWasDealer = roundOver.engine.dealerId === b.playerId;

    const offline = await closeAndAwaitOffline(code, b, a);
    expect(offline.phase).toBe('roundOver');

    a.send({ t: 'removePlayer', playerId: b.playerId });
    const after = await waitForSnapshot(
      code,
      (room) => room.seats.length === 1 && !room.seats.some((seat) => seat.id === b.playerId),
    );
    expect(after.seq).toBe(offline.seq + 1);
    expect(after.phase).toBe('roundOver');
    expect(after.engine).not.toBeNull();
    expect((after.engine?.players ?? []).map((player) => player.id)).toEqual([a.playerId]);
    if (bWasDealer) {
      expect(after.engine?.dealerId).toBe(a.playerId);
    }
    const result = after.engine?.roundResult;
    expect(result).not.toBeNull();
    if (!result) throw new Error('missing roundResult');
    expect(Object.keys(result.scores)).toEqual([a.playerId]);
    expect(Object.keys(result.hands)).toEqual([a.playerId]);

    const stateA = expectState(await waitForClientSeq(a, after.seq));
    expect(stateA.seq).toBe(after.seq);
    expect(stateA.view.phase).toBe('roundOver');
    expect(stateA.view.players.map((player) => player.id)).toEqual([a.playerId]);
    expect(
      stateA.events.some(
        (event) => event.type === 'playerRemoved' && event.playerId === b.playerId,
      ),
    ).toBe(true);
    const game = stateA.view.game;
    expect(game).not.toBeNull();
    if (!game) throw new Error('missing game view');
    expect(game.roundResult).not.toBeNull();
    if (!game.roundResult) throw new Error('missing roundResult view');
    expect(Object.keys(game.roundResult.scores)).toEqual([a.playerId]);
    expect(Object.keys(game.roundResult.hands)).toEqual([a.playerId]);

    const previousRound = after.engine?.round ?? 0;
    a.send({ t: 'startNextRound' });
    const next = await waitForSnapshot(
      code,
      (room) => room.phase === 'playing' && room.seq > after.seq,
    );
    expect(next.engine?.round).toBe(previousRound + 1);
    const nextState = expectState(await waitForClientSeq(a, next.seq));
    expect(nextState.seq).toBe(next.seq);
    expect(nextState.view.phase).toBe('playing');
  });
});

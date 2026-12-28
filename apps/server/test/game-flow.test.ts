import { describe, expect, it } from 'vitest';
import { autoPlayActions } from '@uno/engine';
import type { ErrorMessage, ServerMessage, StateMessage } from '@uno/protocol';
import {
  createRoom,
  driveRoundWithPrivacyChecks,
  driveToNonPlaying,
  getRoom,
  joinRoom,
  waitForClientSeq,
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

describe('Game flow', () => {
  it('starts a game for the host and rejects invalid start and action commands', async () => {
    const code = 'ABCDEF';
    const a = await createRoom(code, 'Aya');
    const b = await joinRoom(code, 'Bilal');
    await waitForClientSeq(a, 2);

    b.send({ t: 'startGame' });
    expect((await nextError(b)).code).toBe('not_host');

    a.send({ t: 'startGame' });
    const stateA = expectState(await waitForClientSeq(a, 3));
    const stateB = expectState(await waitForClientSeq(b, 3));
    for (const [client, state] of [
      [a, stateA],
      [b, stateB],
    ] as const) {
      expect(state.seq).toBe(3);
      expect(state.view.phase).toBe('playing');
      expect(state.events).toEqual([]);
      const game = state.view.game;
      expect(game).not.toBeNull();
      if (!game) throw new Error('missing game view');
      const me = game.players.find((player) => player.id === client.playerId);
      expect(me).toBeDefined();
      expect(game.you.hand.length).toBe(me?.cardCount);
      for (const player of game.players) {
        expect(player.cardCount).toBeGreaterThanOrEqual(7);
      }
      const totalCards = game.players.reduce((sum, player) => sum + player.cardCount, 0);
      expect([14, 16]).toContain(totalCards);
      expect(game.topCard).not.toBeNull();
      if (game.pending?.kind === 'chooseColor') {
        expect(game.activeColor).toBeNull();
        expect(game.you.playableCardIds).toEqual([]);
      } else {
        expect(game.activeColor).not.toBeNull();
      }
    }

    a.send({ t: 'startGame' });
    expect((await nextError(a)).code).toBe('wrong_phase');

    const snapshot = await getRoom(code);
    expect(snapshot?.engine).not.toBeNull();
    if (!snapshot?.engine) throw new Error('missing engine');
    const actorId = snapshot.engine.currentPlayerId;
    const actor = actorId === a.playerId ? a : b;
    const nonCurrent = actorId === a.playerId ? b : a;
    const sampleActions = autoPlayActions(snapshot.engine);
    expect(sampleActions.length).toBeGreaterThan(0);
    const sampleAction = sampleActions[0];
    if (!sampleAction) throw new Error('missing sample action');

    const seqBeforeIllegal = snapshot.seq;
    const engineBeforeIllegal = JSON.stringify(snapshot.engine);
    nonCurrent.send({ t: 'action', action: sampleAction });
    expect((await nextError(nonCurrent)).code).toBe('illegal_action');
    const afterNonCurrent = await getRoom(code);
    expect(afterNonCurrent?.seq).toBe(seqBeforeIllegal);
    expect(JSON.stringify(afterNonCurrent?.engine)).toBe(engineBeforeIllegal);

    actor.sendRaw('{"t":"action","action":{"type":"fly"}}');
    expect((await nextError(actor)).code).toBe('bad_message');
    expect((await getRoom(code))?.seq).toBe(seqBeforeIllegal);

    actor.send({ t: 'action', action: { type: 'playCard', cardId: 'not-in-hand' } });
    expect((await nextError(actor)).code).toBe('illegal_action');
    const afterBadCard = await getRoom(code);
    expect(afterBadCard?.seq).toBe(seqBeforeIllegal);
    expect(JSON.stringify(afterBadCard?.engine)).toBe(engineBeforeIllegal);
  });

  it('rejects action in the lobby and startGame with too few players', async () => {
    const code = 'HJKMNP';
    const host = await createRoom(code, 'Aya');
    host.send({ t: 'startGame' });
    expect((await nextError(host)).code).toBe('not_enough_players');
    host.send({ t: 'action', action: { type: 'drawCard' } });
    expect((await nextError(host)).code).toBe('wrong_phase');
    expect((await getRoom(code))?.seq).toBe(1);
  });

  it('plays a single-round match with redacted event broadcasts', async () => {
    const code = 'GHJKMN';
    const a = await createRoom(code, 'Aya');
    const b = await joinRoom(code, 'Bilal');
    await waitForClientSeq(a, 2);
    a.send({ t: 'startGame' });
    await waitForClientSeq(a, 3);
    await waitForClientSeq(b, 3);

    const map = new Map<string, TestClient>([
      [a.playerId, a],
      [b.playerId, b],
    ]);
    const end = await driveRoundWithPrivacyChecks(code, map);
    expect(end.phase).toBe('matchOver');
    expect(end.engine?.phase).toBe('matchOver');
    const result = end.engine?.roundResult;
    expect(result).not.toBeNull();
    if (!result) throw new Error('missing roundResult');
    expect(result.matchWinnerId).toBeDefined();
    const winnerId = result.matchWinnerId;
    if (!winnerId) throw new Error('missing matchWinnerId');
    expect(end.engine?.players.some((player) => player.id === winnerId)).toBe(true);
    const scoresSum = Object.values(result.scores).reduce((sum, score) => sum + score, 0);
    expect(scoresSum).toBe(result.roundPoints);
    expect(result.scores[winnerId]).toBe(result.roundPoints);

    for (const client of [a, b]) {
      const latest = [...client.messages]
        .reverse()
        .find(
          (message): message is StateMessage =>
            message.t === 'state' && message.seq === end.seq,
        );
      expect(latest).toBeDefined();
      if (!latest) continue;
      expect(latest.view.phase).toBe('matchOver');
      const game = latest.view.game;
      expect(game).not.toBeNull();
      if (!game) continue;
      expect(game.roundResult).not.toBeNull();
      if (!game.roundResult) continue;
      expect(Object.keys(game.roundResult.hands).sort()).toEqual(
        [a.playerId, b.playerId].sort(),
      );
      expect(game.roundResult.scores).toEqual(result.scores);
      for (const player of latest.view.players) {
        expect(player.score).toBe(game.roundResult.scores[player.id]);
      }
    }

    const eventTypes = new Set<string>();
    for (const client of [a, b]) {
      for (const message of client.messages) {
        if (message.t !== 'state') continue;
        for (const event of message.events) {
          eventTypes.add(event.type);
          if (event.type === 'cardsDrawn' && event.playerId !== client.playerId) {
            expect('cards' in event).toBe(false);
          }
          if (
            event.type === 'challengeResolved' &&
            event.challengerId !== client.playerId
          ) {
            expect('revealedHand' in event).toBe(false);
          }
        }
      }
    }
    expect(eventTypes.has('cardPlayed')).toBe(true);
    expect(eventTypes.has('turnChanged')).toBe(true);
    expect(eventTypes.has('roundEnded')).toBe(true);
  });

  it('lets a non-host start a rematch after the match ends', async () => {
    const code = 'PQRSTU';
    const a = await createRoom(code, 'Aya');
    const b = await joinRoom(code, 'Bilal');
    await waitForClientSeq(a, 2);
    a.send({ t: 'startGame' });
    await waitForClientSeq(a, 3);
    await waitForClientSeq(b, 3);

    const map = new Map<string, TestClient>([
      [a.playerId, a],
      [b.playerId, b],
    ]);
    const ended = await driveToNonPlaying(code, map);
    expect(ended.phase).toBe('matchOver');
    const nextSeq = ended.seq + 1;

    b.send({ t: 'rematch' });
    const stateA = expectState(await waitForClientSeq(a, nextSeq));
    const stateB = expectState(await waitForClientSeq(b, nextSeq));
    for (const state of [stateA, stateB]) {
      expect(state.seq).toBe(nextSeq);
      expect(state.view.phase).toBe('playing');
      expect(state.events).toEqual([]);
      const game = state.view.game;
      expect(game).not.toBeNull();
      if (!game) continue;
      expect(game.round).toBe(1);
      for (const player of game.players) {
        expect(player.score).toBe(0);
        expect(player.cardCount).toBeGreaterThanOrEqual(7);
      }
      const totalCards = game.players.reduce((sum, player) => sum + player.cardCount, 0);
      expect([14, 16]).toContain(totalCards);
    }

    const snapshot = await getRoom(code);
    expect(snapshot?.engine?.round).toBe(1);
    for (const player of snapshot?.engine?.players ?? []) {
      expect(player.score).toBe(0);
    }
  });

  it('runs a to500 match through rounds, next round, and back to lobby', async () => {
    const code = 'WXYZ23';
    const a = await createRoom(code, 'Aya');
    const b = await joinRoom(code, 'Bilal');
    await waitForClientSeq(a, 2);

    a.send({ t: 'updateSettings', patch: { matchMode: 'to500' } });
    const settingsA = expectState(await waitForClientSeq(a, 3));
    const settingsB = expectState(await waitForClientSeq(b, 3));
    expect(settingsA.view.settings.matchMode).toBe('to500');
    expect(settingsB.view.settings.matchMode).toBe('to500');

    a.send({ t: 'startGame' });
    await waitForClientSeq(a, 4);
    await waitForClientSeq(b, 4);

    const map = new Map<string, TestClient>([
      [a.playerId, a],
      [b.playerId, b],
    ]);
    let s = await driveToNonPlaying(code, map);
    let roundsPlayed = 1;
    while (s.phase === 'roundOver') {
      if (roundsPlayed >= 30) {
        throw new Error('to500 match did not end within 30 rounds');
      }
      expect(s.engine?.roundResult?.matchWinnerId).toBeUndefined();
      for (const client of [a, b]) {
        const message = expectState(await waitForClientSeq(client, s.seq));
        const roundResult = message.view.game?.roundResult;
        expect(roundResult).not.toBeNull();
        if (!roundResult) continue;
        const scoreSum = Object.values(roundResult.scores).reduce(
          (sum, score) => sum + score,
          0,
        );
        expect(scoreSum).toBeGreaterThan(0);
      }

      const prevScores = s.engine?.players.reduce((sum, player) => sum + player.score, 0);
      const prevRound = s.engine?.round;
      const prevDealer = s.engine?.dealerId;
      const prevSeq = s.seq;
      if (prevScores === undefined || prevRound === undefined || prevDealer === undefined) {
        throw new Error('missing engine data before startNextRound');
      }

      b.send({ t: 'startNextRound' });
      const nextA = expectState(await waitForClientSeq(a, prevSeq + 1));
      const nextB = expectState(await waitForClientSeq(b, prevSeq + 1));
      for (const state of [nextA, nextB]) {
        expect(state.seq).toBe(prevSeq + 1);
        expect(state.view.phase).toBe('playing');
        expect(state.events).toEqual([]);
        const game = state.view.game;
        expect(game).not.toBeNull();
        if (!game) continue;
        expect(game.round).toBe(prevRound + 1);
        const cumulative = game.players.reduce((sum, player) => sum + player.score, 0);
        expect(cumulative).toBe(prevScores);
        expect(game.dealerId).not.toBe(prevDealer);
      }

      s = await driveToNonPlaying(code, map);
      roundsPlayed += 1;
    }

    expect(s.phase).toBe('matchOver');
    expect(s.engine?.phase).toBe('matchOver');
    const matchResult = s.engine?.roundResult;
    expect(matchResult?.matchWinnerId).toBeDefined();
    const matchWinnerId = matchResult?.matchWinnerId;
    if (!matchWinnerId) throw new Error('missing to500 matchWinnerId');
    const winner = s.engine?.players.find((player) => player.id === matchWinnerId);
    expect(winner).toBeDefined();
    expect(winner?.score).toBeGreaterThanOrEqual(500);

    const seqBeforeLobby = s.seq;
    b.send({ t: 'backToLobby' });
    const lobbyA = expectState(await waitForClientSeq(a, seqBeforeLobby + 1));
    const lobbyB = expectState(await waitForClientSeq(b, seqBeforeLobby + 1));
    for (const state of [lobbyA, lobbyB]) {
      expect(state.seq).toBe(seqBeforeLobby + 1);
      expect(state.view.phase).toBe('lobby');
      expect(state.view.game).toBeNull();
      expect(state.events).toEqual([]);
      expect(state.view.players).toHaveLength(2);
      for (const player of state.view.players) {
        expect(player.cardCount).toBe(0);
        expect(player.score).toBe(0);
      }
      expect(state.view.settings.matchMode).toBe('to500');
    }
    const lobbySnapshot = await getRoom(code);
    expect(lobbySnapshot?.engine).toBeNull();
    expect(lobbySnapshot?.phase).toBe('lobby');

    b.send({ t: 'startNextRound' });
    expect((await nextError(b)).code).toBe('wrong_phase');
    b.send({ t: 'rematch' });
    expect((await nextError(b)).code).toBe('wrong_phase');
  });

  it('rejects round and lobby commands in the wrong phase', async () => {
    const code = 'STUVWX';
    const a = await createRoom(code, 'Aya');
    const b = await joinRoom(code, 'Bilal');
    await waitForClientSeq(a, 2);

    b.send({ t: 'backToLobby' });
    expect((await nextError(b)).code).toBe('wrong_phase');
    expect((await getRoom(code))?.seq).toBe(2);

    a.send({ t: 'updateSettings', patch: { matchMode: 'to500' } });
    await waitForClientSeq(a, 3);
    await waitForClientSeq(b, 3);
    a.send({ t: 'startGame' });
    await waitForClientSeq(a, 4);
    await waitForClientSeq(b, 4);

    b.send({ t: 'startNextRound' });
    expect((await nextError(b)).code).toBe('wrong_phase');
    a.send({ t: 'backToLobby' });
    expect((await nextError(a)).code).toBe('wrong_phase');
    b.send({ t: 'backToLobby' });
    expect((await nextError(b)).code).toBe('wrong_phase');

    const map = new Map<string, TestClient>([
      [a.playerId, a],
      [b.playerId, b],
    ]);
    const roundOver = await driveToNonPlaying(code, map);
    expect(roundOver.phase).toBe('roundOver');
    const seqBeforeRematch = roundOver.seq;
    b.send({ t: 'rematch' });
    expect((await nextError(b)).code).toBe('wrong_phase');
    expect((await getRoom(code))?.seq).toBe(seqBeforeRematch);
  });

  it('allows a non-host to return to the lobby from roundOver and keeps settings', async () => {
    const code = 'BCDEFG';
    const a = await createRoom(code, 'Aya');
    const b = await joinRoom(code, 'Bilal');
    await waitForClientSeq(a, 2);
    a.send({ t: 'updateSettings', patch: { matchMode: 'to500', stackDraw2: true } });
    const configured = expectState(await waitForClientSeq(a, 3));
    await waitForClientSeq(b, 3);
    a.send({ t: 'startGame' });
    await waitForClientSeq(a, 4);
    await waitForClientSeq(b, 4);

    const roundOver = await driveToNonPlaying(
      code,
      new Map<string, TestClient>([
        [a.playerId, a],
        [b.playerId, b],
      ]),
    );
    expect(roundOver.phase).toBe('roundOver');
    expect(roundOver.engine?.roundResult).not.toBeNull();

    b.send({ t: 'backToLobby' });
    const lobbyA = expectState(await waitForClientSeq(a, roundOver.seq + 1));
    const lobbyB = expectState(await waitForClientSeq(b, roundOver.seq + 1));
    for (const state of [lobbyA, lobbyB]) {
      expect(state.seq).toBe(roundOver.seq + 1);
      expect(state.view.phase).toBe('lobby');
      expect(state.view.game).toBeNull();
      expect(state.events).toEqual([]);
      expect(state.view.players).toHaveLength(2);
      expect(state.view.settings).toEqual(configured.view.settings);
    }
    const lobbySnapshot = await getRoom(code);
    expect(lobbySnapshot?.engine).toBeNull();
    expect(lobbySnapshot?.matchId).toBeNull();
    expect(lobbySnapshot?.offlineAbortAt).toBeNull();
    expect(lobbySnapshot?.phase).toBe('lobby');

    a.send({ t: 'startGame' });
    const restarted = expectState(await waitForClientSeq(a, roundOver.seq + 2));
    expect(restarted.view.phase).toBe('playing');
    expect(restarted.view.settings.stackDraw2).toBe(true);
  });

  it('still allows the host to return to the lobby from matchOver', async () => {
    const code = 'CDEFGH';
    const a = await createRoom(code, 'Aya');
    const b = await joinRoom(code, 'Bilal');
    await waitForClientSeq(a, 2);
    a.send({ t: 'startGame' });
    await waitForClientSeq(a, 3);
    await waitForClientSeq(b, 3);
    const ended = await driveToNonPlaying(
      code,
      new Map<string, TestClient>([
        [a.playerId, a],
        [b.playerId, b],
      ]),
    );
    expect(ended.phase).toBe('matchOver');

    a.send({ t: 'backToLobby' });
    const lobbyA = expectState(await waitForClientSeq(a, ended.seq + 1));
    expect(lobbyA.view.phase).toBe('lobby');
    expect(lobbyA.view.hostId).toBe(a.playerId);
    expect(lobbyA.view.game).toBeNull();
  });
});

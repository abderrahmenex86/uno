import { describe, expect, it } from 'vitest';
import type { StateMessage } from '@uno/protocol';
import {
  frameForSeq,
  getRoom,
  invitePlayers,
  patchRoom,
  startGame,
  waitForClientSeq,
  waitForSnapshot,
  type TestClient,
} from './helpers';

function stateAt(client: TestClient, seq: number): StateMessage {
  const message = client.messages.find(
    (candidate): candidate is StateMessage =>
      candidate.t === 'state' && candidate.seq === seq,
  );
  if (!message) throw new Error(`missing state for seq ${seq}`);
  return message;
}

describe('WebSocket challenge contract', () => {
  it('broadcasts the public challenge outcome and reveals the hand only to the challenger', async () => {
    const code = 'TVWXYZ';
    const [a, b, c] = await invitePlayers(code, ['Aya', 'Bilal', 'Chloé']);
    if (!a || !b || !c) throw new Error('missing clients');
    await startGame(code, a);

    await patchRoom(code, (room) => {
      const engine = room.engine;
      if (!engine) throw new Error('missing engine');
      room.phase = 'playing';
      engine.phase = 'playing';
      engine.currentPlayerId = a.playerId;
      engine.pending = null;
      engine.turn = { hasDrawn: false, drawnCardId: null };
      engine.activeColor = 'red';
      engine.discardPile = [
        { id: 'test:red9', kind: 'number', color: 'red', value: 9 },
      ];
      engine.direction = 1;
      const actor = engine.players.find((player) => player.id === a.playerId);
      if (!actor) throw new Error('missing actor');
      actor.hand = [
        { id: 'test:wild4', kind: 'wild4', color: null, value: null },
        { id: 'test:red2', kind: 'number', color: 'red', value: 2 },
      ];
    });

    const beforePlay = await getRoom(code);
    if (!beforePlay) throw new Error('missing room');
    a.send({
      t: 'action',
      action: { type: 'playCard', cardId: 'test:wild4', chosenColor: 'blue' },
    });
    const afterPlay = await waitForSnapshot(
      code,
      (room) => room.seq > beforePlay.seq && room.engine?.pending !== null,
    );
    expect(afterPlay.seq).toBe(beforePlay.seq + 1);

    const pendingParticipants = [
      { client: a, youAreResponder: false },
      { client: b, youAreResponder: true },
      { client: c, youAreResponder: false },
    ];
    for (const { client, youAreResponder } of pendingParticipants) {
      await waitForClientSeq(client, afterPlay.seq);
      const state = stateAt(client, afterPlay.seq);
      const game = state.view.game;
      expect(game).not.toBeNull();
      if (!game) throw new Error('missing game view');
      expect(game.pending).toEqual({
        kind: 'penalty',
        responderId: b.playerId,
        count: 4,
        topKind: 'wild4',
        challengeable: true,
        youAreResponder,
      });
      const frame = frameForSeq(client, afterPlay.seq);
      expect(frame).not.toContain('guilty');
      expect(frame).not.toContain('sourceId');
    }

    const beforeChallenge = await getRoom(code);
    if (!beforeChallenge) throw new Error('missing room');
    b.send({ t: 'action', action: { type: 'challengeWild4' } });
    const afterChallenge = await waitForSnapshot(
      code,
      (room) => room.seq > beforeChallenge.seq && room.engine?.pending === null,
    );
    expect(afterChallenge.seq).toBe(beforeChallenge.seq + 1);

    for (const client of [a, b, c]) {
      await waitForClientSeq(client, afterChallenge.seq);
      const message = stateAt(client, afterChallenge.seq);
      const resolved = message.events.find(
        (event) => event.type === 'challengeResolved',
      );
      expect(resolved).toBeDefined();
      if (!resolved || resolved.type !== 'challengeResolved') {
        throw new Error('missing challengeResolved event');
      }
      expect(resolved.challengerId).toBe(b.playerId);
      expect(resolved.sourceId).toBe(a.playerId);
      expect(resolved.guilty).toBe(true);
      expect(resolved.drawn).toBe(4);
      if (client === b) {
        expect(resolved.revealedHand).toEqual([
          { id: 'test:red2', kind: 'number', color: 'red', value: 2 },
        ]);
      } else {
        expect('revealedHand' in resolved).toBe(false);
      }
    }

    const engine = afterChallenge.engine;
    expect(engine).not.toBeNull();
    if (!engine) throw new Error('missing engine');
    expect(engine.phase).toBe('playing');
    expect(engine.activeColor).toBe('blue');
    expect(engine.currentPlayerId).toBe(b.playerId);
    const source = engine.players.find((player) => player.id === a.playerId);
    expect(source?.hand.length).toBe(5);
  });
});

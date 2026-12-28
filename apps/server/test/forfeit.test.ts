import { describe, expect, it } from 'vitest';
import { evictDurableObject } from 'cloudflare:test';
import { cardPoints, createDeck, type Card, type GameState } from '@uno/engine';
import {
  CLOSE_CODES,
  FORFEIT_BONUS_POINTS,
  type ClosedMessage,
  type ErrorMessage,
  type JoinedMessage,
  type ServerMessage,
  type StateMessage,
} from '@uno/protocol';
import {
  createLobbyRoom,
  normalizeRoomSnapshot,
  type RoomSnapshot,
} from '../src/room-state';
import { OFFLINE_ABORT_MS } from '../src/timings';
import {
  applyJoined,
  clientsByPlayerId,
  connect,
  driveToNonPlaying,
  getRoom,
  invitePlayers,
  patchRoom,
  roomStub,
  startGame,
  waitForClientSeq,
  waitForSnapshot,
  type TestClient,
} from './helpers';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DECK = createDeck();
const DECK_BY_ID = new Map(DECK.map((card) => [card.id, card]));

function cardOf(id: string): Card {
  const card = DECK_BY_ID.get(id);
  if (!card) throw new Error(`unknown card ${id}`);
  return { ...card };
}

function heavyHand(): Card[] {
  return [
    cardOf('wild:1'),
    cardOf('wild4:1'),
    cardOf('red:draw2:a'),
    cardOf('blue:skip:a'),
    cardOf('yellow:number:9:a'),
  ];
}

const HEAVY_POINTS = heavyHand().reduce((sum, card) => sum + cardPoints(card), 0);
const AWARD_POINTS = HEAVY_POINTS + FORFEIT_BONUS_POINTS;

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

async function requireRoom(code: string): Promise<RoomSnapshot> {
  const room = await getRoom(code);
  if (!room) throw new Error(`room ${code} missing`);
  return room;
}

async function statesFor(
  clients: readonly TestClient[],
  seq: number,
): Promise<StateMessage[]> {
  const states: StateMessage[] = [];
  for (const client of clients) {
    const message = await waitForClientSeq(client, seq);
    if (message.t !== 'state') {
      throw new Error(`expected state at seq ${seq}, got ${message.t}`);
    }
    states.push(message);
  }
  return states;
}

async function settle(ms = 30): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

interface DeterministicGameInput {
  hands: Record<string, Card[]>;
  currentPlayerId: string;
  discardTop: Card;
  direction?: 1 | -1;
  scores?: Record<string, number>;
}

function installGame(room: RoomSnapshot, input: DeterministicGameInput): void {
  const engine = room.engine;
  if (!engine) throw new Error('missing engine');
  const usedIds = new Set<string>();
  for (const hand of Object.values(input.hands)) {
    for (const card of hand) {
      if (usedIds.has(card.id)) throw new Error(`duplicate card ${card.id}`);
      usedIds.add(card.id);
    }
  }
  if (usedIds.has(input.discardTop.id)) {
    throw new Error(`discard duplicates hand card ${input.discardTop.id}`);
  }
  usedIds.add(input.discardTop.id);
  for (const player of engine.players) {
    const hand = input.hands[player.id];
    if (!hand) throw new Error(`missing hand for ${player.id}`);
    player.hand = hand.map((entry) => ({ ...entry }));
    player.score = input.scores?.[player.id] ?? 0;
  }
  engine.phase = 'playing';
  engine.currentPlayerId = input.currentPlayerId;
  engine.dealerId = engine.players[0]?.id ?? input.currentPlayerId;
  engine.direction = input.direction ?? 1;
  engine.turn = { hasDrawn: false, drawnCardId: null };
  engine.pending = null;
  engine.unoWindow = null;
  engine.armedUno = false;
  engine.jumpInOpen = false;
  engine.lastActorId = null;
  engine.roundResult = null;
  engine.discardPile = [{ ...input.discardTop }];
  engine.activeColor = input.discardTop.color ?? 'red';
  engine.drawPile = DECK.filter((card) => !usedIds.has(card.id)).map((card) => ({
    ...card,
  }));
  room.phase = 'playing';
}

function assertDeckConserved(engine: GameState | null): void {
  if (!engine) throw new Error('missing engine');
  const all = [
    ...engine.drawPile,
    ...engine.discardPile,
    ...engine.players.flatMap((player) => player.hand),
  ];
  expect(all).toHaveLength(DECK.length);
  expect(new Set(all.map((card) => card.id)).size).toBe(DECK.length);
  expect(all.every((card) => DECK_BY_ID.has(card.id))).toBe(true);
}

describe('Forfeit outcomes and wallet awards', () => {
  it('ends a 2P match with hand points + 100 for the winner and no wallet awards', async () => {
    const code = 'F23456';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    const heavy = heavyHand();
    expect(heavy.reduce((sum, card) => sum + cardPoints(card), 0)).toBe(149);
    expect(AWARD_POINTS).toBe(249);

    await patchRoom(code, (room) => {
      installGame(room, {
        hands: {
          [a.playerId]: [cardOf('red:number:1:a'), cardOf('blue:number:2:a')],
          [b.playerId]: heavy,
        },
        currentPlayerId: a.playerId,
        discardTop: cardOf('red:number:5:a'),
        scores: { [a.playerId]: 30, [b.playerId]: 15 },
      });
      for (const seat of room.seats) {
        seat.walletPoints = seat.id === a.playerId ? 200 : 75;
      }
      room.walletPenalties = [{ id: 'pen-1', playerId: b.playerId, points: -100 }];
      room.offlineAbortAt = Date.now() + 5_000;
    });
    const before = await requireRoom(code);
    expect(before.walletAwards).toEqual([]);

    b.send({ t: 'forfeit' });
    const after = await waitForSnapshot(code, (room) => room.seq > before.seq);
    expect(after.seq).toBe(before.seq + 1);
    expect(after.phase).toBe('matchOver');
    expect(after.matchId).toBe(started.matchId);
    expect(after.offlineAbortAt).toBeNull();
    expect(after.walletAwards).toEqual([]);
    expect(after.walletPenalties).toEqual([
      { id: 'pen-1', playerId: b.playerId, points: -100 },
    ]);
    expect(after.seats.map((seat) => seat.id)).toEqual([a.playerId, b.playerId]);
    for (const seat of after.seats) {
      expect(seat.online).toBe(true);
      expect(seat.activeConnId).not.toBeNull();
    }
    expect(after.seats.find((seat) => seat.id === a.playerId)?.walletPoints).toBe(200);
    expect(after.seats.find((seat) => seat.id === b.playerId)?.walletPoints).toBe(75);

    const engine = after.engine;
    if (!engine) throw new Error('missing engine');
    expect(engine.phase).toBe('matchOver');
    expect(engine.currentPlayerId).toBe(a.playerId);
    expect(engine.players.find((player) => player.id === a.playerId)?.score).toBe(
      30 + AWARD_POINTS,
    );
    expect(engine.players.find((player) => player.id === b.playerId)?.score).toBe(15);
    const result = engine.roundResult;
    if (!result) throw new Error('missing roundResult');
    expect(result.round).toBe(1);
    expect(result.winnerId).toBe(a.playerId);
    expect(result.matchWinnerId).toBe(a.playerId);
    expect(result.roundPoints).toBe(AWARD_POINTS);
    expect(result.scores).toEqual({
      [a.playerId]: 30 + AWARD_POINTS,
      [b.playerId]: 15,
    });
    expect(result.hands[a.playerId]).toEqual([]);
    expect(result.hands[b.playerId]?.map((card) => card.id)).toEqual(
      heavy.map((card) => card.id),
    );
    assertDeckConserved(engine);

    const states = await statesFor([a, b], after.seq);
    for (const [index, state] of states.entries()) {
      const client = index === 0 ? a : b;
      expect(state.seq).toBe(after.seq);
      expect(state.view.phase).toBe('matchOver');
      expect(state.view.offlineWaitInMs).toBeNull();
      expect(state.view.walletAwards).toEqual([]);
      expect(state.view.matchId).toBe(started.matchId);
      expect(state.view.game?.phase).toBe('matchOver');
      expect(state.view.players.find((player) => player.id === a.playerId)?.score).toBe(
        30 + AWARD_POINTS,
      );
      expect(state.view.players.find((player) => player.id === b.playerId)?.score).toBe(
        15,
      );
      expect(state.view.you.id).toBe(client.playerId);
      const ended = state.events.find((event) => event.type === 'roundEnded');
      expect(ended).toBeDefined();
      if (ended && ended.type === 'roundEnded') {
        expect(ended.result.winnerId).toBe(a.playerId);
        expect(ended.result.roundPoints).toBe(AWARD_POINTS);
        expect(ended.result.hands[b.playerId]?.map((card) => card.id)).toEqual(
          heavy.map((card) => card.id),
        );
      }
      expect(client.messages.some((message) => message.t === 'closed')).toBe(false);
    }
  });

  it('rejects forfeit outside playing and from unbound sockets without mutating state', async () => {
    const code = 'F34567';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const lobby = await requireRoom(code);

    const unbound = await connect(code);
    unbound.send({ t: 'forfeit' });
    expect((await nextError(unbound)).code).toBe('not_joined');

    a.send({ t: 'forfeit' });
    const lobbyError = await nextError(a);
    expect(lobbyError.code).toBe('wrong_phase');
    expect(lobbyError.message).toBe('Forfeit is only allowed while playing');
    const lobbyAfter = await requireRoom(code);
    expect(lobbyAfter.seq).toBe(lobby.seq);
    expect(lobbyAfter.phase).toBe('lobby');
    expect(lobbyAfter.engine).toBeNull();
    expect(lobbyAfter.walletAwards).toEqual([]);
    unbound.close(1000);

    await startGame(code, a);
    const beforeEnd = await requireRoom(code);
    b.send({ t: 'forfeit' });
    const ended = await waitForSnapshot(
      code,
      (room) => room.seq > beforeEnd.seq && room.phase === 'matchOver',
    );
    const seqAtEnd = ended.seq;
    a.send({ t: 'forfeit' });
    const matchOverError = await nextError(a);
    expect(matchOverError.code).toBe('wrong_phase');
    expect(matchOverError.message).toBe('Forfeit is only allowed while playing');
    const after = await requireRoom(code);
    expect(after.seq).toBe(seqAtEnd);
    expect(after.phase).toBe('matchOver');
    expect(after.walletAwards).toEqual([]);
  });

  it('removes a 3P forfeiter, continues play, and awards every remaining seat', async () => {
    const code = 'F45678';
    const [a, b, c] = await invitePlayers(code, ['Aya', 'Bilal', 'Chloé']);
    if (!a || !b || !c) throw new Error('missing clients');
    const started = await startGame(code, a);
    const matchId = started.matchId;

    c.close(1000);
    await c.closed;
    await waitForSnapshot(
      code,
      (room) =>
        room.phase === 'playing' &&
        room.seats.find((seat) => seat.id === c.playerId)?.online === false,
    );

    const heavy = heavyHand();
    const penalty = { id: 'pen-1', playerId: a.playerId, points: -100 };
    const keptPending = {
      id: 'pending-keep',
      itemId: 'truth' as const,
      buyerId: a.playerId,
      targetId: c.playerId,
      prompt: 'Keep me',
    };
    await patchRoom(code, (room) => {
      installGame(room, {
        hands: {
          [a.playerId]: [cardOf('red:number:1:a')],
          [b.playerId]: heavy,
          [c.playerId]: [cardOf('red:number:2:a')],
        },
        currentPlayerId: c.playerId,
        discardTop: cardOf('red:number:5:a'),
        scores: { [a.playerId]: 10, [b.playerId]: 20, [c.playerId]: 30 },
      });
      for (const seat of room.seats) {
        seat.walletPoints =
          seat.id === a.playerId ? 200 : seat.id === b.playerId ? 75 : 40;
      }
      room.walletPenalties = [penalty];
      room.pendingItems = [
        {
          id: 'pending-buyer',
          itemId: 'truth',
          buyerId: b.playerId,
          targetId: a.playerId,
          prompt: 'Buyer forfeits',
        },
        {
          id: 'pending-target',
          itemId: 'dare',
          buyerId: a.playerId,
          targetId: b.playerId,
          prompt: 'Target forfeits',
        },
        keptPending,
      ];
      room.offlineAbortAt = Date.now() + 5_000;
    });
    const before = await requireRoom(code);
    const sentAt = Date.now();

    b.send({ t: 'forfeit' });
    expect(expectClosed(await b.next((m) => m.t === 'closed'))).toEqual({
      t: 'closed',
      reason: 'forfeited',
    });
    const closeEvent = await b.closed;
    expect(closeEvent.code).toBe(CLOSE_CODES.forfeited);
    expect(closeEvent.reason).toBe('forfeited');

    const after = await waitForSnapshot(code, (room) => room.seq > before.seq);
    expect(after.seq).toBe(before.seq + 1);
    expect(after.phase).toBe('playing');
    expect(after.matchId).toBe(matchId);
    expect(after.hostId).toBe(a.playerId);
    expect(after.seats.map((seat) => seat.id)).toEqual([a.playerId, c.playerId]);
    expect(after.seats.find((seat) => seat.id === a.playerId)?.walletPoints).toBe(200);
    expect(after.seats.find((seat) => seat.id === c.playerId)?.walletPoints).toBe(40);
    expect(after.walletPenalties).toEqual([penalty]);
    expect(after.pendingItems).toEqual([keptPending]);

    const awards = after.walletAwards;
    expect(awards).toHaveLength(2);
    expect(awards.map((award) => award.playerId)).toEqual([a.playerId, c.playerId]);
    for (const award of awards) {
      expect(award.id).toMatch(UUID_RE);
      expect(award.points).toBe(AWARD_POINTS);
    }
    expect(new Set(awards.map((award) => award.id)).size).toBe(2);

    expect(after.offlineAbortAt).not.toBeNull();
    if (after.offlineAbortAt === null) throw new Error('missing offlineAbortAt');
    expect(after.offlineAbortAt).toBeGreaterThanOrEqual(
      sentAt + OFFLINE_ABORT_MS - 100,
    );
    expect(after.offlineAbortAt).toBeLessThanOrEqual(Date.now() + OFFLINE_ABORT_MS + 100);

    const engine = after.engine;
    if (!engine) throw new Error('missing engine');
    expect(engine.phase).toBe('playing');
    expect(engine.players.map((player) => player.id)).toEqual([a.playerId, c.playerId]);
    expect(engine.currentPlayerId).toBe(c.playerId);
    expect(engine.players.find((player) => player.id === a.playerId)?.score).toBe(10);
    expect(engine.players.find((player) => player.id === c.playerId)?.score).toBe(30);
    expect(engine.roundResult).toBeNull();
    assertDeckConserved(engine);

    const stateA = expectState(await waitForClientSeq(a, after.seq));
    expect(stateA.seq).toBe(after.seq);
    expect(stateA.view.phase).toBe('playing');
    expect(stateA.view.hostId).toBe(a.playerId);
    expect(stateA.view.players.map((player) => player.id)).toEqual([
      a.playerId,
      c.playerId,
    ]);
    expect(stateA.view.game?.players.map((player) => player.id)).toEqual([
      a.playerId,
      c.playerId,
    ]);
    expect(stateA.view.walletAwards).toEqual(awards);
    expect(stateA.view.walletPenalties).toEqual([penalty]);
    expect(stateA.view.pendingItems).toEqual([keptPending]);
    expect(stateA.view.offlineWaitInMs).not.toBeNull();
    if (stateA.view.offlineWaitInMs !== null) {
      expect(stateA.view.offlineWaitInMs).toBeGreaterThan(0);
      expect(stateA.view.offlineWaitInMs).toBeLessThanOrEqual(OFFLINE_ABORT_MS);
    }
    expect(
      stateA.events.some(
        (event) => event.type === 'playerRemoved' && event.playerId === b.playerId,
      ),
    ).toBe(true);
    expect(b.messages.some((m) => m.t === 'state' && m.seq === after.seq)).toBe(false);

    try {
      b.send({ t: 'forfeit' });
    } catch {
      // The removed seat's socket is already closed.
    }
    await settle();
    const afterLate = await requireRoom(code);
    expect(afterLate.seq).toBe(after.seq);
    expect(afterLate.walletAwards).toEqual(awards);
  });

  it('removes a 4P host forfeiter, transfers host to the next online seat, and awards all remaining', async () => {
    const code = 'F56789';
    const [a, b, c, d] = await invitePlayers(code, ['Aya', 'Bilal', 'Chloé', 'Dina']);
    if (!a || !b || !c || !d) throw new Error('missing clients');
    const started = await startGame(code, a);
    const matchId = started.matchId;

    b.close(1000);
    await b.closed;
    await waitForSnapshot(
      code,
      (room) =>
        room.phase === 'playing' &&
        room.seats.find((seat) => seat.id === b.playerId)?.online === false,
    );

    const heavy = heavyHand();
    const keptPending = {
      id: 'pending-keep',
      itemId: 'dare' as const,
      buyerId: c.playerId,
      targetId: d.playerId,
      prompt: 'Keep',
    };
    await patchRoom(code, (room) => {
      installGame(room, {
        hands: {
          [a.playerId]: heavy,
          [b.playerId]: [cardOf('red:number:6:a')],
          [c.playerId]: [cardOf('red:number:7:a')],
          [d.playerId]: [cardOf('red:number:8:a')],
        },
        currentPlayerId: a.playerId,
        discardTop: cardOf('red:number:5:a'),
        scores: {
          [a.playerId]: 10,
          [b.playerId]: 20,
          [c.playerId]: 30,
          [d.playerId]: 40,
        },
      });
      for (const seat of room.seats) {
        seat.walletPoints =
          seat.id === b.playerId ? 5 : seat.id === c.playerId ? 10 : 15;
      }
      room.walletPenalties = [];
      room.pendingItems = [
        {
          id: 'pending-drop',
          itemId: 'truth',
          buyerId: a.playerId,
          targetId: d.playerId,
          prompt: 'From host',
        },
        keptPending,
      ];
    });
    const before = await requireRoom(code);
    const sentAt = Date.now();

    a.send({ t: 'forfeit' });
    expect(expectClosed(await a.next((m) => m.t === 'closed'))).toEqual({
      t: 'closed',
      reason: 'forfeited',
    });
    const closeEvent = await a.closed;
    expect(closeEvent.code).toBe(CLOSE_CODES.forfeited);

    const after = await waitForSnapshot(code, (room) => room.seq > before.seq);
    expect(after.seq).toBe(before.seq + 1);
    expect(after.phase).toBe('playing');
    expect(after.matchId).toBe(matchId);
    expect(after.seats.map((seat) => seat.id)).toEqual([
      b.playerId,
      c.playerId,
      d.playerId,
    ]);
    expect(after.hostId).toBe(c.playerId);
    expect(after.pendingItems).toEqual([keptPending]);
    expect(after.walletPenalties).toEqual([]);
    for (const seat of after.seats) {
      const expected =
        seat.id === b.playerId ? 5 : seat.id === c.playerId ? 10 : 15;
      expect(seat.walletPoints).toBe(expected);
    }

    const awards = after.walletAwards;
    expect(awards).toHaveLength(3);
    expect(awards.map((award) => award.playerId)).toEqual([
      b.playerId,
      c.playerId,
      d.playerId,
    ]);
    for (const award of awards) {
      expect(award.id).toMatch(UUID_RE);
      expect(award.points).toBe(AWARD_POINTS);
    }
    expect(new Set(awards.map((award) => award.id)).size).toBe(3);

    expect(after.offlineAbortAt).not.toBeNull();
    if (after.offlineAbortAt === null) throw new Error('missing offlineAbortAt');
    expect(after.offlineAbortAt).toBeGreaterThanOrEqual(
      sentAt + OFFLINE_ABORT_MS - 100,
    );
    expect(after.offlineAbortAt).toBeLessThanOrEqual(Date.now() + OFFLINE_ABORT_MS + 100);

    const engine = after.engine;
    if (!engine) throw new Error('missing engine');
    expect(engine.phase).toBe('playing');
    expect(engine.players.map((player) => player.id)).toEqual([
      b.playerId,
      c.playerId,
      d.playerId,
    ]);
    expect(engine.currentPlayerId).toBe(b.playerId);
    expect(engine.players.find((player) => player.id === c.playerId)?.score).toBe(30);
    expect(engine.players.find((player) => player.id === d.playerId)?.score).toBe(40);
    assertDeckConserved(engine);

    const states = await statesFor([c, d], after.seq);
    for (const [index, state] of states.entries()) {
      const client = index === 0 ? c : d;
      expect(state.seq).toBe(after.seq);
      expect(state.view.phase).toBe('playing');
      expect(state.view.hostId).toBe(c.playerId);
      expect(state.view.you.isHost).toBe(client === c);
      expect(state.view.players.map((player) => player.id)).toEqual([
        b.playerId,
        c.playerId,
        d.playerId,
      ]);
      expect(state.view.walletAwards).toEqual(awards);
      expect(state.view.pendingItems).toEqual([keptPending]);
      expect(state.view.offlineWaitInMs).not.toBeNull();
      if (state.view.offlineWaitInMs !== null) {
        expect(state.view.offlineWaitInMs).toBeGreaterThan(0);
        expect(state.view.offlineWaitInMs).toBeLessThanOrEqual(OFFLINE_ABORT_MS);
      }
      expect(
        state.events.some(
          (event) => event.type === 'playerRemoved' && event.playerId === a.playerId,
        ),
      ).toBe(true);
      expect(
        state.events.some(
          (event) =>
            event.type === 'turnChanged' && event.currentPlayerId === b.playerId,
        ),
      ).toBe(true);
    }
    expect(a.messages.some((m) => m.t === 'state' && m.seq === after.seq)).toBe(false);
  });

  it('persists walletAwards across eviction and retains them across lobby and rematch', async () => {
    const code = 'F6789A';
    const [a, b, c] = await invitePlayers(code, ['Aya', 'Bilal', 'Chloé']);
    if (!a || !b || !c) throw new Error('missing clients');
    await startGame(code, a);
    const heavy = heavyHand();

    await patchRoom(code, (room) => {
      installGame(room, {
        hands: {
          [a.playerId]: [cardOf('red:number:1:a')],
          [b.playerId]: heavy,
          [c.playerId]: [cardOf('red:number:2:a')],
        },
        currentPlayerId: a.playerId,
        discardTop: cardOf('red:number:5:a'),
      });
      room.pendingItems = [];
    });
    const before = await requireRoom(code);

    b.send({ t: 'forfeit' });
    await b.closed;
    const after = await waitForSnapshot(code, (room) => room.seq > before.seq);
    const awards = after.walletAwards;
    expect(awards).toHaveLength(2);
    expect(awards.map((award) => award.playerId)).toEqual([a.playerId, c.playerId]);
    for (const award of awards) expect(award.points).toBe(AWARD_POINTS);
    const stateA = expectState(await waitForClientSeq(a, after.seq));
    expect(stateA.view.walletAwards).toEqual(awards);

    c.close(1000);
    await c.closed;
    await waitForSnapshot(
      code,
      (room) => room.seats.find((seat) => seat.id === c.playerId)?.online === false,
    );
    await evictDurableObject(roomStub(code));
    const persisted = await requireRoom(code);
    expect(persisted.walletAwards).toEqual(awards);

    if (!c.token) throw new Error('missing c token');
    const c2 = await connect(code);
    c2.send({ t: 'join', token: c.token });
    const joinedMessage = await c2.next(
      (m) => m.t === 'joined' || m.t === 'error',
    );
    if (joinedMessage.t === 'error') {
      throw new Error(`reconnect failed: ${joinedMessage.code}`);
    }
    applyJoined(c2, expectJoined(joinedMessage));
    expect(c2.view.phase).toBe('playing');
    expect(c2.view.walletAwards).toEqual(awards);

    const ended = await driveToNonPlaying(code, clientsByPlayerId([a, c2]));
    expect(ended.phase).toBe('matchOver');
    expect(ended.walletAwards).toEqual(awards);
    const endStates = await statesFor([a, c2], ended.seq);
    for (const state of endStates) {
      expect(state.view.phase).toBe('matchOver');
      expect(state.view.walletAwards).toEqual(awards);
    }

    c2.send({ t: 'backToLobby' });
    const lobby = await waitForSnapshot(
      code,
      (room) => room.seq > ended.seq && room.phase === 'lobby',
    );
    expect(lobby.walletAwards).toEqual(awards);
    const lobbyStates = await statesFor([a, c2], lobby.seq);
    for (const state of lobbyStates) {
      expect(state.view.phase).toBe('lobby');
      expect(state.view.walletAwards).toEqual(awards);
    }

    const restarted = await startGame(code, a);
    expect(restarted.walletAwards).toEqual(awards);
    const restartStates = await statesFor([a, c2], restarted.seq);
    for (const state of restartStates) {
      expect(state.view.phase).toBe('playing');
      expect(state.view.walletAwards).toEqual(awards);
    }

    await patchRoom(code, (room) => {
      installGame(room, {
        hands: {
          [a.playerId]: [cardOf('red:number:1:a')],
          [c.playerId]: [cardOf('red:number:2:a')],
        },
        currentPlayerId: a.playerId,
        discardTop: cardOf('red:number:5:a'),
      });
    });
    const secondEnd = await driveToNonPlaying(code, clientsByPlayerId([a, c2]));
    expect(secondEnd.phase).toBe('matchOver');
    expect(secondEnd.walletAwards).toEqual(awards);

    c2.send({ t: 'rematch' });
    const rematch = await waitForSnapshot(
      code,
      (room) => room.seq > secondEnd.seq && room.phase === 'playing',
    );
    expect(rematch.walletAwards).toEqual(awards);
    const rematchStates = await statesFor([a, c2], rematch.seq);
    for (const state of rematchStates) {
      expect(state.view.phase).toBe('playing');
      expect(state.view.walletAwards).toEqual(awards);
    }
  });

  it('defaults walletAwards on legacy snapshots and preserves stored awards', () => {
    const { room } = createLobbyRoom({
      code: 'F789AB',
      name: 'Aya',
      tokenHash: 'hash',
      now: 1_000,
      id: 'seat-a',
    });
    expect(room.walletAwards).toEqual([]);

    Reflect.deleteProperty(room, 'walletAwards');
    const normalized = normalizeRoomSnapshot(room);
    expect(normalized.walletAwards).toEqual([]);

    normalized.walletAwards.push({ id: 'award-1', playerId: 'seat-a', points: 249 });
    const again = normalizeRoomSnapshot(normalized);
    expect(again.walletAwards).toEqual([
      { id: 'award-1', playerId: 'seat-a', points: 249 },
    ]);
  });
});

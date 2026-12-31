import { describe, expect, it } from 'vitest';
import { evictDurableObject, runInDurableObject } from 'cloudflare:test';
import { autoPlayActions } from '@uno/engine';
import type {
  ErrorMessage,
  JoinedMessage,
  PendingItemInfo,
  RoomPlayerInfo,
  RoomView,
  SeerMessage,
  ServerMessage,
  SocialItemId,
  StateMessage,
  WalletAwardInfo,
  WalletPenaltyInfo,
} from '@uno/protocol';
import {
  createLobbyRoom,
  normalizeRoomSnapshot,
  ROOM_KEY,
  type RoomSnapshot,
} from '../src/room-state';
import {
  applyJoined,
  clientsByPlayerId,
  connect,
  driveToNonPlaying,
  getRoom,
  invitePlayers,
  joinRoom,
  patchRoom,
  roomStub,
  startGame,
  waitForClientSeq,
  waitForSnapshot,
  type TestClient,
} from './helpers';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

function playerOf(view: RoomView, playerId: string): RoomPlayerInfo {
  const player = view.players.find((candidate) => candidate.id === playerId);
  if (!player) throw new Error(`missing player ${playerId} in view`);
  return player;
}

function seatOf(room: RoomSnapshot, playerId: string) {
  const seat = room.seats.find((candidate) => candidate.id === playerId);
  if (!seat) throw new Error(`missing seat ${playerId}`);
  return seat;
}

function onlyPending(snapshot: RoomSnapshot): PendingItemInfo {
  if (!Array.isArray(snapshot.pendingItems) || snapshot.pendingItems.length !== 1) {
    throw new Error(
      `expected exactly one pending item, got ${JSON.stringify(snapshot.pendingItems)}`,
    );
  }
  const pending = snapshot.pendingItems[0];
  if (!pending) throw new Error('missing pending item');
  return pending;
}

function structuralSnapshot(room: RoomSnapshot): {
  seq: number;
  phase: RoomSnapshot['phase'];
  hostId: string;
  matchId: RoomSnapshot['matchId'];
  settings: RoomSnapshot['settings'];
  seatIds: string[];
  nextRoundExtraCards: number[];
  specialBoost: boolean[];
  permanentSpecialBoost: boolean[];
  pendingItems: PendingItemInfo[];
  walletPenalties: WalletPenaltyInfo[];
  walletAwards: WalletAwardInfo[];
  engine: RoomSnapshot['engine'];
} {
  return {
    seq: room.seq,
    phase: room.phase,
    hostId: room.hostId,
    matchId: room.matchId,
    settings: room.settings,
    seatIds: room.seats.map((seat) => seat.id),
    nextRoundExtraCards: room.seats.map((seat) => seat.nextRoundExtraCards),
    specialBoost: room.seats.map((seat) => seat.specialBoost),
    permanentSpecialBoost: room.seats.map((seat) => seat.permanentSpecialBoost),
    pendingItems: room.pendingItems,
    walletPenalties: room.walletPenalties,
    walletAwards: room.walletAwards,
    engine: room.engine,
  };
}

async function settle(ms = 50): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function createRoomWithBoost(
  code: string,
  name: string,
  permanentSpecialBoost?: boolean,
): Promise<{ client: TestClient; joined: JoinedMessage }> {
  const client = await connect(code);
  client.send({
    t: 'join',
    create: true,
    name,
    ...(permanentSpecialBoost === undefined ? {} : { permanentSpecialBoost }),
  });
  const message = await client.next((m) => m.t === 'joined' || m.t === 'error');
  if (message.t === 'error') {
    throw new Error(`createRoomWithBoost failed: ${message.code} ${message.message}`);
  }
  if (message.t !== 'joined') throw new Error('createRoomWithBoost: expected joined');
  applyJoined(client, message);
  return { client, joined: message };
}

async function joinRoomWithBoost(
  code: string,
  name: string,
  permanentSpecialBoost?: boolean,
): Promise<{ client: TestClient; joined: JoinedMessage }> {
  const client = await connect(code);
  client.send({
    t: 'join',
    name,
    ...(permanentSpecialBoost === undefined ? {} : { permanentSpecialBoost }),
  });
  const message = await client.next((m) => m.t === 'joined' || m.t === 'error');
  if (message.t === 'error') {
    throw new Error(`joinRoomWithBoost failed: ${message.code} ${message.message}`);
  }
  if (message.t !== 'joined') throw new Error('joinRoomWithBoost: expected joined');
  applyJoined(client, message);
  return { client, joined: message };
}

function specialCardCount(room: RoomSnapshot): number {
  if (!room.engine) throw new Error('missing engine');
  const cards = [
    ...room.engine.players.flatMap((player) => player.hand),
    ...room.engine.drawPile,
    ...room.engine.discardPile,
  ];
  return cards.filter((card) => card.kind !== 'number').length;
}

async function useItem(
  code: string,
  buyer: TestClient,
  itemId: SocialItemId,
  targetId: string,
  prompt: string,
): Promise<RoomSnapshot> {
  const before = await requireRoom(code);
  buyer.send({ t: 'useItem', itemId, targetId, prompt });
  return await waitForSnapshot(code, (room) => room.seq === before.seq + 1);
}

async function respondItem(
  code: string,
  buyer: TestClient,
  pendingItemId: string,
  done: boolean,
): Promise<RoomSnapshot> {
  const before = await requireRoom(code);
  buyer.send({ t: 'respondItem', pendingItemId, done });
  return await waitForSnapshot(code, (room) => room.seq === before.seq + 1);
}

// The engine applies the flipped initial card's rule: a draw2 gives two cards
// to the first player (the seat after the dealer, here Bilal).
function startingDraw2Bonus(room: RoomSnapshot): number {
  if (!room.engine) throw new Error('missing engine');
  return room.engine.discardPile.at(-1)?.kind === 'draw2' ? 2 : 0;
}

function expect108Conserved(room: RoomSnapshot): void {
  if (!room.engine) throw new Error('missing engine');
  const ids = [
    ...room.engine.players.flatMap((player) => player.hand.map((card) => card.id)),
    ...room.engine.drawPile.map((card) => card.id),
    ...room.engine.discardPile.map((card) => card.id),
  ];
  expect(ids).toHaveLength(108);
  expect(new Set(ids).size).toBe(108);
}

describe('Lobby items', () => {
  it('broadcasts a lobby item with a trimmed prompt to every player without engine events', async () => {
    const code = 'A23456';
    const [a, b, c] = await invitePlayers(code, ['Aya', 'Bilal', 'Chloé']);
    if (!a || !b || !c) throw new Error('missing clients');
    const before = await requireRoom(code);
    expect(before.pendingItems).toEqual([]);
    expect(before.walletPenalties).toEqual([]);

    a.send({ t: 'useItem', itemId: 'dare', targetId: b.playerId, prompt: '  Sing a song  ' });
    const after = await waitForSnapshot(code, (room) => room.seq === before.seq + 1);
    const pending = onlyPending(after);
    expect(pending.id).toMatch(UUID_RE);
    expect(pending.itemId).toBe('dare');
    expect(pending.buyerId).toBe(a.playerId);
    expect(pending.targetId).toBe(b.playerId);
    expect(pending.prompt).toBe('Sing a song');
    expect(Object.keys(pending).sort()).toEqual([
      'buyerId',
      'id',
      'itemId',
      'prompt',
      'targetId',
    ]);
    expect(after.engine).toBeNull();
    expect(after.phase).toBe('lobby');
    expect(after.walletPenalties).toEqual([]);

    const states = await statesFor([a, b, c], after.seq);
    for (const state of states) {
      expect(state.seq).toBe(after.seq);
      expect(state.events).toEqual([]);
      expect(state.view.phase).toBe('lobby');
      expect(state.view.pendingItems).toHaveLength(1);
      expect(state.view.pendingItems).toEqual([pending]);
      expect(state.view.walletPenalties).toEqual([]);
      expect(state.view.players.every((player) => player.nextRoundExtraCards === 0)).toBe(
        true,
      );
      expect(state.view.game).toBeNull();
    }
    const [stateA, stateB, stateC] = states;
    if (!stateA || !stateB || !stateC) throw new Error('missing states');
    expect(stateA.view.you.id).toBe(a.playerId);
    expect(stateB.view.you.id).toBe(b.playerId);
    expect(stateC.view.you.id).toBe(c.playerId);
  });

  it('rejects item messages outside the lobby without mutating room state', async () => {
    const code = 'B23456';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    await statesFor([a, b], started.seq);
    const before = await requireRoom(code);

    a.send({ t: 'useItem', itemId: 'truth', targetId: b.playerId, prompt: 'Tell me' });
    const useError = await nextError(a);
    expect(useError.code).toBe('wrong_phase');
    expect(useError.message).toBe('Items can only be used in the lobby');

    b.send({ t: 'respondItem', pendingItemId: 'missing', done: true });
    const respondError = await nextError(b);
    expect(respondError.code).toBe('wrong_phase');
    expect(respondError.message).toBe('Items can only be responded to in the lobby');

    const after = await requireRoom(code);
    expect(structuralSnapshot(after)).toEqual(structuralSnapshot(before));
    expect(after.pendingItems).toEqual([]);
    expect(after.phase).toBe('playing');
  });

  it('rejects invalid or self-targeted item commands in the lobby without mutation', async () => {
    const code = 'C23456';
    const [a, b, c] = await invitePlayers(code, ['Aya', 'Bilal', 'Chloé']);
    if (!a || !b || !c) throw new Error('missing clients');
    const before = await requireRoom(code);
    const stateCounts = [a, b, c].map(
      (client) => client.messages.filter((message) => message.t === 'state').length,
    );

    a.send({ t: 'useItem', itemId: 'truth', targetId: 'not-a-seat', prompt: 'Question?' });
    const unknownTarget = await nextError(a);
    expect(unknownTarget.code).toBe('unknown_player');
    expect(unknownTarget.message).toBe('That player is not in the room');

    a.send({ t: 'useItem', itemId: 'truth', targetId: a.playerId, prompt: 'Question?' });
    const selfTarget = await nextError(a);
    expect(selfTarget.code).toBe('illegal_action');
    expect(selfTarget.message).toBe('Choose another player');

    a.sendRaw(
      JSON.stringify({ t: 'useItem', itemId: 'truth', targetId: b.playerId, prompt: '   ' }),
    );
    expect((await nextError(a)).code).toBe('bad_message');

    a.sendRaw(
      JSON.stringify({
        t: 'useItem',
        itemId: 'truth',
        targetId: b.playerId,
        prompt: 'x'.repeat(281),
      }),
    );
    expect((await nextError(a)).code).toBe('bad_message');

    a.sendRaw(
      JSON.stringify({
        t: 'useItem',
        itemId: 'bomb',
        targetId: b.playerId,
        prompt: 'Question?',
      }),
    );
    expect((await nextError(a)).code).toBe('bad_message');

    a.sendRaw(
      JSON.stringify({
        t: 'useItem',
        itemId: 'truth',
        targetId: b.playerId,
        prompt: 'Question?',
        extra: true,
      }),
    );
    expect((await nextError(a)).code).toBe('bad_message');

    const after = await requireRoom(code);
    expect(structuralSnapshot(after)).toEqual(structuralSnapshot(before));
    expect(after.seq).toBe(before.seq);
    expect(after.phase).toBe('lobby');
    expect(after.pendingItems).toEqual([]);
    expect(after.walletPenalties).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(
      [a, b, c].map(
        (client) => client.messages.filter((message) => message.t === 'state').length,
      ),
    ).toEqual(stateCounts);
  });

  it('lets only the buyer confirm done=true and clears the pending item without penalty', async () => {
    const code = 'D23456';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');

    const used = await useItem(code, a, 'truth', b.playerId, '  What is your favorite color?  ');
    const pending = onlyPending(used);
    expect(pending.prompt).toBe('What is your favorite color?');

    b.send({ t: 'respondItem', pendingItemId: pending.id, done: true });
    const nonBuyer = await nextError(b);
    expect(nonBuyer.code).toBe('illegal_action');
    expect(nonBuyer.message).toBe('Only the buyer can confirm that item');
    let snapshot = await requireRoom(code);
    expect(snapshot.seq).toBe(used.seq);
    expect(snapshot.pendingItems).toEqual([pending]);
    expect(snapshot.walletPenalties).toEqual([]);

    a.send({ t: 'respondItem', pendingItemId: 'no-such-item', done: true });
    const unknownPending = await nextError(a);
    expect(unknownPending.code).toBe('illegal_action');
    expect(unknownPending.message).toBe('That item is no longer pending');

    const beforeRespond = await requireRoom(code);
    a.send({ t: 'respondItem', pendingItemId: pending.id, done: true });
    const after = await waitForSnapshot(code, (room) => room.seq === beforeRespond.seq + 1);
    expect(after.pendingItems).toEqual([]);
    expect(after.walletPenalties).toEqual([]);
    expect(after.seats.every((seat) => seat.nextRoundExtraCards === 0)).toBe(true);

    const states = await statesFor([a, b], after.seq);
    for (const state of states) {
      expect(state.seq).toBe(after.seq);
      expect(state.events).toEqual([]);
      expect(state.view.pendingItems).toEqual([]);
      expect(state.view.walletPenalties).toEqual([]);
      expect(state.view.players.every((player) => player.nextRoundExtraCards === 0)).toBe(
        true,
      );
    }
  });

  it('records a penalty and +7 extra cards when the buyer reports done=false', async () => {
    const code = 'E23456';
    const [a, b, c] = await invitePlayers(code, ['Aya', 'Bilal', 'Chloé']);
    if (!a || !b || !c) throw new Error('missing clients');

    const used = await useItem(code, a, 'dare', b.playerId, 'Do ten pushups');
    const pending = onlyPending(used);
    const before = await requireRoom(code);
    a.send({ t: 'respondItem', pendingItemId: pending.id, done: false });
    const after = await waitForSnapshot(code, (room) => room.seq === before.seq + 1);

    expect(after.pendingItems).toEqual([]);
    expect(seatOf(after, b.playerId).nextRoundExtraCards).toBe(7);
    expect(seatOf(after, a.playerId).nextRoundExtraCards).toBe(0);
    expect(seatOf(after, c.playerId).nextRoundExtraCards).toBe(0);
    expect(after.walletPenalties).toHaveLength(1);
    const penalty = after.walletPenalties[0];
    if (!penalty) throw new Error('missing penalty');
    expect(penalty.id).toMatch(UUID_RE);
    expect(penalty.id).not.toBe(pending.id);
    expect(penalty.playerId).toBe(b.playerId);
    expect(penalty.points).toBe(-100);
    expect(Object.keys(penalty).sort()).toEqual(['id', 'playerId', 'points']);

    const states = await statesFor([a, b, c], after.seq);
    for (const state of states) {
      expect(state.seq).toBe(after.seq);
      expect(state.events).toEqual([]);
      expect(state.view.pendingItems).toEqual([]);
      expect(state.view.walletPenalties).toEqual([penalty]);
      expect(playerOf(state.view, b.playerId).nextRoundExtraCards).toBe(7);
      expect(playerOf(state.view, a.playerId).nextRoundExtraCards).toBe(0);
      expect(playerOf(state.view, c.playerId).nextRoundExtraCards).toBe(0);
    }
  });

  it('stacks extra cards and penalty records across repeated refusals', async () => {
    const code = 'F23456';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');

    let seq = (await requireRoom(code)).seq;
    for (let index = 0; index < 2; index += 1) {
      const used = await useItem(code, a, 'truth', b.playerId, `Question ${index + 1}?`);
      const pending = onlyPending(used);
      const responded = await respondItem(code, a, pending.id, false);
      seq = responded.seq;
    }

    const snapshot = await requireRoom(code);
    expect(snapshot.seq).toBe(seq);
    expect(snapshot.pendingItems).toEqual([]);
    expect(seatOf(snapshot, b.playerId).nextRoundExtraCards).toBe(14);
    expect(seatOf(snapshot, a.playerId).nextRoundExtraCards).toBe(0);
    expect(snapshot.walletPenalties).toHaveLength(2);
    expect(new Set(snapshot.walletPenalties.map((penalty) => penalty.id)).size).toBe(2);
    for (const penalty of snapshot.walletPenalties) {
      expect(penalty.id).toMatch(UUID_RE);
      expect(penalty.playerId).toBe(b.playerId);
      expect(penalty.points).toBe(-100);
    }
  });

  it('caps extra cards at deck capacity while still recording every refusal penalty', async () => {
    const code = 'G23456';
    const [a, b, c, d] = await invitePlayers(code, ['Aya', 'Bilal', 'Chloé', 'Dina']);
    if (!a || !b || !c || !d) throw new Error('missing clients');

    // 4 players: 108 - 4 * 7 - 5 = 75 extra cards fit before the initial flip.
    for (let refusal = 1; refusal <= 12; refusal += 1) {
      const used = await useItem(code, a, 'truth', b.playerId, `Prompt ${refusal}`);
      const pending = onlyPending(used);
      const responded = await respondItem(code, a, pending.id, false);
      const expectedExtras = Math.min(75, refusal * 7);
      expect(seatOf(responded, b.playerId).nextRoundExtraCards).toBe(expectedExtras);
      expect(responded.walletPenalties).toHaveLength(refusal);
    }

    const capped = await requireRoom(code);
    expect(capped.pendingItems).toEqual([]);
    expect(seatOf(capped, b.playerId).nextRoundExtraCards).toBe(75);
    expect(seatOf(capped, a.playerId).nextRoundExtraCards).toBe(0);
    expect(seatOf(capped, c.playerId).nextRoundExtraCards).toBe(0);
    expect(seatOf(capped, d.playerId).nextRoundExtraCards).toBe(0);
    expect(capped.walletPenalties).toHaveLength(12);
    expect(
      capped.walletPenalties.every(
        (penalty) => penalty.playerId === b.playerId && penalty.points === -100,
      ),
    ).toBe(true);
    expect(new Set(capped.walletPenalties.map((penalty) => penalty.id)).size).toBe(12);

    a.send({ t: 'startGame' });
    const started = await waitForSnapshot(
      code,
      (room) => room.phase === 'playing' && room.seq === capped.seq + 1,
    );
    const engine = started.engine;
    if (!engine) throw new Error('missing engine');
    const bonus = startingDraw2Bonus(started);
    const expectedBHand = 82 + bonus;
    expect(engine.players.find((player) => player.id === b.playerId)?.hand).toHaveLength(
      expectedBHand,
    );
    for (const id of [a.playerId, c.playerId, d.playerId]) {
      expect(engine.players.find((player) => player.id === id)?.hand).toHaveLength(7);
    }
    expect108Conserved(started);
    expect(started.pendingItems).toEqual([]);
    expect(started.seats.every((seat) => seat.nextRoundExtraCards === 0)).toBe(true);
    expect(started.walletPenalties).toHaveLength(12);

    const states = await statesFor([a, b, c, d], started.seq);
    for (const state of states) {
      expect(state.view.phase).toBe('playing');
      expect(playerOf(state.view, b.playerId).cardCount).toBe(expectedBHand);
      expect(playerOf(state.view, a.playerId).cardCount).toBe(7);
      expect(playerOf(state.view, c.playerId).cardCount).toBe(7);
      expect(playerOf(state.view, d.playerId).cardCount).toBe(7);
      expect(state.view.pendingItems).toEqual([]);
      expect(state.view.walletPenalties).toHaveLength(12);
      expect(state.view.players.every((player) => player.nextRoundExtraCards === 0)).toBe(
        true,
      );
    }
  });

  it('re-budgets stored extra cards when the lobby grows before startGame', async () => {
    const code = 'R23456';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');

    // 2 players: 108 - 2 * 7 - 5 = 89 extra cards fit.
    for (let refusal = 1; refusal <= 13; refusal += 1) {
      const used = await useItem(code, a, 'truth', b.playerId, `Prompt ${refusal}`);
      const pending = onlyPending(used);
      const responded = await respondItem(code, a, pending.id, false);
      const expectedExtras = Math.min(89, refusal * 7);
      expect(seatOf(responded, b.playerId).nextRoundExtraCards).toBe(expectedExtras);
      expect(responded.walletPenalties).toHaveLength(refusal);
    }
    const stacked = await requireRoom(code);
    expect(seatOf(stacked, b.playerId).nextRoundExtraCards).toBe(89);
    expect(stacked.walletPenalties).toHaveLength(13);
    expect(new Set(stacked.walletPenalties.map((penalty) => penalty.id)).size).toBe(13);

    const joined = await joinRoom(code, 'Chloé');
    const withThird = await waitForSnapshot(
      code,
      (room) => room.seats.length === 3 && room.seq === stacked.seq + 1,
    );
    // Joining does not retroactively re-budget stored extras.
    expect(seatOf(withThird, a.playerId).nextRoundExtraCards).toBe(0);
    expect(seatOf(withThird, b.playerId).nextRoundExtraCards).toBe(89);
    expect(seatOf(withThird, joined.playerId).nextRoundExtraCards).toBe(0);
    expect(withThird.walletPenalties).toHaveLength(13);

    const beforeStart = await requireRoom(code);
    a.send({ t: 'startGame' });
    const started = await waitForSnapshot(
      code,
      (room) => room.phase === 'playing' && room.seq === beforeStart.seq + 1,
    );

    // 3 players: 108 - 3 * 7 - 5 = 82 extra cards fit, so B's stored 89 is clamped to 82.
    const engine = started.engine;
    if (!engine) throw new Error('missing engine');
    const bonus = startingDraw2Bonus(started);
    const expectedBHand = 7 + 82 + bonus;
    expect(engine.players.find((player) => player.id === a.playerId)?.hand).toHaveLength(7);
    expect(engine.players.find((player) => player.id === b.playerId)?.hand).toHaveLength(
      expectedBHand,
    );
    expect(engine.players.find((player) => player.id === joined.playerId)?.hand).toHaveLength(
      7,
    );
    expect108Conserved(started);
    expect(started.pendingItems).toEqual([]);
    expect(started.seats.every((seat) => seat.nextRoundExtraCards === 0)).toBe(true);
    expect(started.walletPenalties).toHaveLength(13);
    expect(new Set(started.walletPenalties.map((penalty) => penalty.id)).size).toBe(13);

    const states = await statesFor([a, b, joined], started.seq);
    for (const state of states) {
      expect(state.seq).toBe(started.seq);
      expect(state.events).toEqual([]);
      expect(state.view.phase).toBe('playing');
      expect(playerOf(state.view, a.playerId).cardCount).toBe(7);
      expect(playerOf(state.view, b.playerId).cardCount).toBe(expectedBHand);
      expect(playerOf(state.view, joined.playerId).cardCount).toBe(7);
      expect(state.view.pendingItems).toEqual([]);
      expect(state.view.walletPenalties).toHaveLength(13);
      expect(state.view.players.every((player) => player.nextRoundExtraCards === 0)).toBe(
        true,
      );
    }
    for (const client of [a, b, joined]) {
      expect(client.messages.some((message) => message.t === 'error')).toBe(false);
      expect(client.messages.some((message) => message.t === 'closed')).toBe(false);
    }
  });

  it('deals extra cards on startGame, drops unresolved pending items without penalty, and resets flags', async () => {
    const code = 'H23456';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');

    const firstUse = await useItem(code, a, 'dare', b.playerId, 'Dare one');
    const firstPending = onlyPending(firstUse);
    const refused = await respondItem(code, a, firstPending.id, false);
    const penalty = refused.walletPenalties[0];
    if (!penalty) throw new Error('missing penalty');
    expect(refused.walletPenalties).toHaveLength(1);
    expect(seatOf(refused, b.playerId).nextRoundExtraCards).toBe(7);

    const secondUse = await useItem(code, a, 'truth', b.playerId, 'Unanswered question?');
    const unresolved = onlyPending(secondUse);
    expect(seatOf(secondUse, b.playerId).nextRoundExtraCards).toBe(7);
    expect(secondUse.walletPenalties).toHaveLength(1);

    const started = await startGame(code, a);
    expect(started.phase).toBe('playing');
    expect(started.seq).toBe(secondUse.seq + 1);
    expect(started.pendingItems).toEqual([]);
    expect(started.walletPenalties).toEqual([penalty]);
    expect(started.walletPenalties.some((entry) => entry.id === unresolved.id)).toBe(false);
    expect(started.seats.every((seat) => seat.nextRoundExtraCards === 0)).toBe(true);

    const engine = started.engine;
    if (!engine) throw new Error('missing engine');
    const bonus = startingDraw2Bonus(started);
    const expectedBHand = 14 + bonus;
    expect(engine.players.find((player) => player.id === a.playerId)?.hand).toHaveLength(7);
    expect(engine.players.find((player) => player.id === b.playerId)?.hand).toHaveLength(
      expectedBHand,
    );
    expect108Conserved(started);

    const states = await statesFor([a, b], started.seq);
    const [stateA, stateB] = states;
    if (!stateA || !stateB) throw new Error('missing states');
    for (const state of [stateA, stateB]) {
      expect(state.events).toEqual([]);
      expect(state.view.phase).toBe('playing');
      expect(state.view.pendingItems).toEqual([]);
      expect(state.view.walletPenalties).toEqual([penalty]);
      expect(playerOf(state.view, a.playerId).cardCount).toBe(7);
      expect(playerOf(state.view, b.playerId).cardCount).toBe(expectedBHand);
      expect(state.view.players.every((player) => player.nextRoundExtraCards === 0)).toBe(
        true,
      );
    }
    expect(stateA.view.game?.you.hand).toHaveLength(7);
    expect(stateB.view.game?.you.hand).toHaveLength(expectedBHand);
  });

  it('drops pending items when the host removes the target and forfeits that seat', async () => {
    const code = 'J23456';
    const [a, b, c] = await invitePlayers(code, ['Aya', 'Bilal', 'Chloé']);
    if (!a || !b || !c) throw new Error('missing clients');

    const firstUse = await useItem(code, a, 'truth', b.playerId, 'First');
    const refused = await respondItem(code, a, onlyPending(firstUse).id, false);
    expect(refused.walletPenalties).toHaveLength(1);
    expect(seatOf(refused, b.playerId).nextRoundExtraCards).toBe(7);

    await useItem(code, a, 'dare', b.playerId, 'Pending dare');
    const beforeRemove = await requireRoom(code);
    expect(beforeRemove.pendingItems).toHaveLength(1);

    a.send({ t: 'removePlayer', playerId: b.playerId });
    const after = await waitForSnapshot(
      code,
      (room) => room.seq === beforeRemove.seq + 1,
    );
    expect(after.seats.map((seat) => seat.id)).toEqual([a.playerId, c.playerId]);
    expect(after.pendingItems).toEqual([]);
    expect(after.walletPenalties).toEqual(refused.walletPenalties);
    expect(after.seats.every((seat) => seat.nextRoundExtraCards === 0)).toBe(true);

    const states = await statesFor([a, c], after.seq);
    for (const state of states) {
      expect(state.view.pendingItems).toEqual([]);
      expect(state.view.walletPenalties).toEqual(refused.walletPenalties);
      expect(state.view.players.every((player) => player.nextRoundExtraCards === 0)).toBe(
        true,
      );
    }
  });

  it('drops pending items when the buyer leaves the lobby', async () => {
    const code = 'K23456';
    const [a, b, c] = await invitePlayers(code, ['Aya', 'Bilal', 'Chloé']);
    if (!a || !b || !c) throw new Error('missing clients');

    await useItem(code, a, 'truth', b.playerId, 'Buyer will leave');
    const beforeLeave = await requireRoom(code);
    expect(beforeLeave.pendingItems).toHaveLength(1);

    a.send({ t: 'leaveRoom' });
    const after = await waitForSnapshot(
      code,
      (room) =>
        room.seq === beforeLeave.seq + 1 && !room.seats.some((seat) => seat.id === a.playerId),
    );
    expect(after.seats.map((seat) => seat.id)).toEqual([b.playerId, c.playerId]);
    expect(after.pendingItems).toEqual([]);
    expect(after.walletPenalties).toEqual([]);
    expect(after.seats.every((seat) => seat.nextRoundExtraCards === 0)).toBe(true);

    const states = await statesFor([b, c], after.seq);
    for (const state of states) {
      expect(state.view.pendingItems).toEqual([]);
      expect(state.view.walletPenalties).toEqual([]);
      expect(state.view.players.every((player) => player.nextRoundExtraCards === 0)).toBe(
        true,
      );
    }
  });

  it('drops pending items and extra-card flags when the target leaves the lobby', async () => {
    const code = 'M23456';
    const [a, b, c] = await invitePlayers(code, ['Aya', 'Bilal', 'Chloé']);
    if (!a || !b || !c) throw new Error('missing clients');

    const firstUse = await useItem(code, a, 'truth', b.playerId, 'First');
    const refused = await respondItem(code, a, onlyPending(firstUse).id, false);
    expect(seatOf(refused, b.playerId).nextRoundExtraCards).toBe(7);
    await useItem(code, a, 'dare', b.playerId, 'Target will leave');
    const beforeLeave = await requireRoom(code);
    expect(beforeLeave.pendingItems).toHaveLength(1);

    b.send({ t: 'leaveRoom' });
    const after = await waitForSnapshot(
      code,
      (room) =>
        room.seq === beforeLeave.seq + 1 && !room.seats.some((seat) => seat.id === b.playerId),
    );
    expect(after.seats.map((seat) => seat.id)).toEqual([a.playerId, c.playerId]);
    expect(after.pendingItems).toEqual([]);
    expect(after.walletPenalties).toEqual(refused.walletPenalties);
    expect(after.seats.every((seat) => seat.nextRoundExtraCards === 0)).toBe(true);

    const states = await statesFor([a, c], after.seq);
    for (const state of states) {
      expect(state.view.pendingItems).toEqual([]);
      expect(state.view.walletPenalties).toEqual(refused.walletPenalties);
      expect(state.view.players.every((player) => player.nextRoundExtraCards === 0)).toBe(
        true,
      );
    }
  });

  it('persists pending items, extra-card flags, and penalties across Durable Object eviction', async () => {
    const code = 'Q23456';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');

    const firstUse = await useItem(code, a, 'dare', b.playerId, 'Persisted dare');
    const refused = await respondItem(code, a, onlyPending(firstUse).id, false);
    const penalty = refused.walletPenalties[0];
    if (!penalty) throw new Error('missing penalty');
    const secondUse = await useItem(code, a, 'truth', b.playerId, 'Persisted pending');
    const secondPending = onlyPending(secondUse);

    await evictDurableObject(roomStub(code));

    const after = await requireRoom(code);
    expect(after.seq).toBe(secondUse.seq);
    expect(after.pendingItems).toEqual([secondPending]);
    expect(seatOf(after, b.playerId).nextRoundExtraCards).toBe(7);
    expect(after.walletPenalties).toEqual([penalty]);

    const responded = await respondItem(code, a, secondPending.id, false);
    expect(responded.pendingItems).toEqual([]);
    expect(seatOf(responded, b.playerId).nextRoundExtraCards).toBe(14);
    expect(responded.walletPenalties).toHaveLength(2);
    const states = await statesFor([a, b], responded.seq);
    for (const state of states) {
      expect(state.view.walletPenalties).toHaveLength(2);
      expect(playerOf(state.view, b.playerId).nextRoundExtraCards).toBe(14);
    }
  });
});

describe('Special boost flags and activation', () => {
  it('applies permanentSpecialBoost on create and join and defaults legacy joins to false', async () => {
    const code = 'A34567';
    const { client: host, joined: hostJoined } = await createRoomWithBoost(
      code,
      'Aya',
      true,
    );
    expect(playerOf(hostJoined.view, host.playerId)).toMatchObject({
      specialBoost: false,
      permanentSpecialBoost: true,
    });
    expect('specialBoost' in playerOf(hostJoined.view, host.playerId)).toBe(true);
    expect('permanentSpecialBoost' in playerOf(hostJoined.view, host.playerId)).toBe(
      true,
    );
    const afterCreate = await requireRoom(code);
    expect(seatOf(afterCreate, host.playerId)).toMatchObject({
      specialBoost: false,
      permanentSpecialBoost: true,
    });

    const { client: legacy, joined: legacyJoined } = await joinRoomWithBoost(
      code,
      'Bilal',
    );
    expect(playerOf(legacyJoined.view, legacy.playerId)).toMatchObject({
      specialBoost: false,
      permanentSpecialBoost: false,
    });
    expect(playerOf(legacyJoined.view, host.playerId)).toMatchObject({
      specialBoost: false,
      permanentSpecialBoost: true,
    });

    const { client: boosted, joined: boostedJoined } = await joinRoomWithBoost(
      code,
      'Chloé',
      true,
    );
    expect(playerOf(boostedJoined.view, boosted.playerId)).toMatchObject({
      specialBoost: false,
      permanentSpecialBoost: true,
    });
    expect(playerOf(boostedJoined.view, legacy.playerId).permanentSpecialBoost).toBe(
      false,
    );

    const snapshot = await requireRoom(code);
    expect(seatOf(snapshot, legacy.playerId)).toMatchObject({
      specialBoost: false,
      permanentSpecialBoost: false,
    });
    expect(seatOf(snapshot, boosted.playerId)).toMatchObject({
      specialBoost: false,
      permanentSpecialBoost: true,
    });
  });

  it('updates the permanent flag when a seat rejoins with the flag and broadcasts the change', async () => {
    const code = 'B34567';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    if (!a.token) throw new Error('missing token');
    const before = await requireRoom(code);

    const a2 = await connect(code);
    a2.send({ t: 'join', token: a.token, permanentSpecialBoost: true });
    const joined = await a2.next((m) => m.t === 'joined' || m.t === 'error');
    if (joined.t !== 'joined') throw new Error('expected joined');
    applyJoined(a2, joined);

    expect(joined.seq).toBe(before.seq + 1);
    expect(playerOf(joined.view, a.playerId)).toMatchObject({
      specialBoost: false,
      permanentSpecialBoost: true,
    });
    const stateB = await waitForClientSeq(b, before.seq + 1);
    if (stateB.t !== 'state') throw new Error('expected state');
    expect(playerOf(stateB.view, a.playerId).permanentSpecialBoost).toBe(true);
    const after = await waitForSnapshot(code, (room) => room.seq === before.seq + 1);
    expect(seatOf(after, a.playerId).permanentSpecialBoost).toBe(true);
    expect(seatOf(after, a.playerId).specialBoost).toBe(false);
    expect((await a.next((m) => m.t === 'closed'))).toMatchObject({
      t: 'closed',
      reason: 'replaced',
    });

    const beforeOff = await requireRoom(code);
    const a3 = await connect(code);
    a3.send({ t: 'join', token: a.token, permanentSpecialBoost: false });
    const joinedOff = await a3.next((m) => m.t === 'joined' || m.t === 'error');
    if (joinedOff.t !== 'joined') throw new Error('expected joined');
    expect(joinedOff.seq).toBe(beforeOff.seq + 1);
    expect(playerOf(joinedOff.view, a.playerId).permanentSpecialBoost).toBe(false);
    const afterOff = await waitForSnapshot(
      code,
      (room) => room.seq === beforeOff.seq + 1,
    );
    expect(seatOf(afterOff, a.playerId).permanentSpecialBoost).toBe(false);
  });

  it('updates permanentSpecialBoost from wallet reports only when the flag changes', async () => {
    const code = 'C34567';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const initial = await requireRoom(code);

    a.send({ t: 'wallet', points: 0, permanentSpecialBoost: true });
    const afterOn = await waitForSnapshot(
      code,
      (room) => room.seq === initial.seq + 1,
    );
    expect(seatOf(afterOn, a.playerId)).toMatchObject({
      walletPoints: 0,
      permanentSpecialBoost: true,
      specialBoost: false,
    });
    const states = await statesFor([a, b], afterOn.seq);
    for (const state of states) {
      expect(state.seq).toBe(afterOn.seq);
      expect(state.events).toEqual([]);
      expect(playerOf(state.view, a.playerId)).toMatchObject({
        permanentSpecialBoost: true,
        specialBoost: false,
      });
    }

    const bStateCount = b.messages.filter((message) => message.t === 'state').length;
    a.send({ t: 'wallet', points: 0, permanentSpecialBoost: true });
    await settle();
    expect((await requireRoom(code)).seq).toBe(afterOn.seq);
    expect(b.messages.filter((message) => message.t === 'state')).toHaveLength(
      bStateCount,
    );

    a.send({ t: 'wallet', points: 150 });
    const afterPoints = await waitForSnapshot(
      code,
      (room) => room.seq === afterOn.seq + 1,
    );
    expect(seatOf(afterPoints, a.playerId)).toMatchObject({
      walletPoints: 150,
      permanentSpecialBoost: true,
    });

    a.send({ t: 'wallet', points: 150, permanentSpecialBoost: false });
    const afterOff = await waitForSnapshot(
      code,
      (room) => room.seq === afterPoints.seq + 1,
    );
    expect(seatOf(afterOff, a.playerId)).toMatchObject({
      walletPoints: 150,
      permanentSpecialBoost: false,
    });
    const stateOff = await waitForClientSeq(b, afterOff.seq);
    if (stateOff.t !== 'state') throw new Error('expected state');
    expect(playerOf(stateOff.view, a.playerId).permanentSpecialBoost).toBe(false);
  });

  it('lets a guest or the host activate a one-game boost in the lobby', async () => {
    const guestCode = 'D34567';
    const [hostA, guestA] = await invitePlayers(guestCode, ['Aya', 'Bilal']);
    if (!hostA || !guestA) throw new Error('missing clients');
    const beforeGuest = await requireRoom(guestCode);
    guestA.send({ t: 'activateBoost' });
    const afterGuest = await waitForSnapshot(
      guestCode,
      (room) => room.seq === beforeGuest.seq + 1,
    );
    expect(seatOf(afterGuest, guestA.playerId).specialBoost).toBe(true);
    expect(seatOf(afterGuest, hostA.playerId).specialBoost).toBe(false);
    const guestStates = await statesFor([hostA, guestA], afterGuest.seq);
    for (const state of guestStates) {
      expect(state.seq).toBe(afterGuest.seq);
      expect(state.events).toEqual([]);
      expect(playerOf(state.view, guestA.playerId)).toMatchObject({
        specialBoost: true,
        permanentSpecialBoost: false,
      });
      expect(playerOf(state.view, hostA.playerId).specialBoost).toBe(false);
    }

    const hostCode = 'E34567';
    const [hostB, guestB] = await invitePlayers(hostCode, ['Chloé', 'Dina']);
    if (!hostB || !guestB) throw new Error('missing clients');
    const beforeHost = await requireRoom(hostCode);
    hostB.send({ t: 'activateBoost' });
    const afterHost = await waitForSnapshot(
      hostCode,
      (room) => room.seq === beforeHost.seq + 1,
    );
    expect(seatOf(afterHost, hostB.playerId).specialBoost).toBe(true);
    expect(seatOf(afterHost, guestB.playerId).specialBoost).toBe(false);
    const hostStates = await statesFor([hostB, guestB], afterHost.seq);
    for (const state of hostStates) {
      expect(playerOf(state.view, hostB.playerId).specialBoost).toBe(true);
      expect(playerOf(state.view, guestB.playerId).specialBoost).toBe(false);
    }
  });

  it('rejects activateBoost outside the lobby or when any seat is already boosted', async () => {
    const oneGameCode = 'F34567';
    const [a, b] = await invitePlayers(oneGameCode, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const beforeActivate = await requireRoom(oneGameCode);
    b.send({ t: 'activateBoost' });
    const boosted = await waitForSnapshot(
      oneGameCode,
      (room) => room.seq === beforeActivate.seq + 1,
    );
    await statesFor([a, b], boosted.seq);
    const bStateCount = b.messages.filter((message) => message.t === 'state').length;
    a.send({ t: 'activateBoost' });
    const oneGameError = await nextError(a);
    expect(oneGameError.code).toBe('illegal_action');
    expect(oneGameError.message).toBe('A special boost is already active');
    const afterRejected = await requireRoom(oneGameCode);
    expect(afterRejected.seq).toBe(boosted.seq);
    expect(seatOf(afterRejected, a.playerId).specialBoost).toBe(false);
    expect(seatOf(afterRejected, b.playerId).specialBoost).toBe(true);
    await settle();
    expect(b.messages.filter((message) => message.t === 'state')).toHaveLength(
      bStateCount,
    );

    const permanentCode = 'G34567';
    const { client: permanentHost } = await createRoomWithBoost(
      permanentCode,
      'Aya',
      true,
    );
    const { client: permanentGuest } = await joinRoomWithBoost(permanentCode, 'Bilal');
    const beforePermanent = await requireRoom(permanentCode);
    permanentGuest.send({ t: 'activateBoost' });
    const permanentError = await nextError(permanentGuest);
    expect(permanentError.code).toBe('illegal_action');
    expect(permanentError.message).toBe('A special boost is already active');
    const afterPermanent = await requireRoom(permanentCode);
    expect(afterPermanent.seq).toBe(beforePermanent.seq);
    expect(seatOf(afterPermanent, permanentGuest.playerId).specialBoost).toBe(false);
    expect(seatOf(afterPermanent, permanentHost.playerId).permanentSpecialBoost).toBe(
      true,
    );

    const playingCode = 'H34567';
    const [host, guest] = await invitePlayers(playingCode, ['Aya', 'Bilal']);
    if (!host || !guest) throw new Error('missing clients');
    const started = await startGame(playingCode, host);
    await statesFor([host, guest], started.seq);
    const beforePlaying = await requireRoom(playingCode);
    guest.send({ t: 'activateBoost' });
    const playingError = await nextError(guest);
    expect(playingError.code).toBe('wrong_phase');
    expect(playingError.message).toBe('Boost can only be activated in the lobby');
    const afterPlaying = await requireRoom(playingCode);
    expect(afterPlaying.seq).toBe(beforePlaying.seq);
    expect(afterPlaying.phase).toBe('playing');
    expect(seatOf(afterPlaying, guest.playerId).specialBoost).toBe(false);
  });

  it('starts an unboosted match with 32 special cards and no engine boost flag', async () => {
    const code = 'J34567';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    const engine = started.engine;
    if (!engine) throw new Error('missing engine');
    expect(engine.specialBoost).toBeUndefined();
    expect(specialCardCount(started)).toBe(32);
    expect108Conserved(started);
    expect(
      started.seats.every(
        (seat) => seat.specialBoost === false && seat.permanentSpecialBoost === false,
      ),
    ).toBe(true);
    const states = await statesFor([a, b], started.seq);
    for (const state of states) {
      expect(
        state.view.players.every(
          (player) =>
            player.specialBoost === false && player.permanentSpecialBoost === false,
        ),
      ).toBe(true);
    }
  });

  it('starts a one-game boosted match with 48 special cards and clears the one-game flag', async () => {
    const code = 'K34567';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const beforeActivate = await requireRoom(code);
    b.send({ t: 'activateBoost' });
    await waitForSnapshot(code, (room) => room.seq === beforeActivate.seq + 1);

    const started = await startGame(code, a);
    const engine = started.engine;
    if (!engine) throw new Error('missing engine');
    expect(engine.specialBoost).toBe(true);
    expect(specialCardCount(started)).toBe(48);
    expect108Conserved(started);
    expect(seatOf(started, a.playerId).specialBoost).toBe(false);
    expect(seatOf(started, b.playerId).specialBoost).toBe(false);
    expect(seatOf(started, a.playerId).permanentSpecialBoost).toBe(false);
    expect(seatOf(started, b.playerId).permanentSpecialBoost).toBe(false);
    const states = await statesFor([a, b], started.seq);
    for (const state of states) {
      expect(
        state.view.players.every(
          (player) =>
            player.specialBoost === false && player.permanentSpecialBoost === false,
        ),
      ).toBe(true);
    }
  });

  it('starts a permanent boosted match with 48 special cards and retains the permanent flag', async () => {
    const code = 'M34567';
    const { client: host } = await createRoomWithBoost(code, 'Aya', true);
    const { client: guest } = await joinRoomWithBoost(code, 'Bilal');
    const started = await startGame(code, host);
    const engine = started.engine;
    if (!engine) throw new Error('missing engine');
    expect(engine.specialBoost).toBe(true);
    expect(specialCardCount(started)).toBe(48);
    expect108Conserved(started);
    expect(seatOf(started, host.playerId)).toMatchObject({
      specialBoost: false,
      permanentSpecialBoost: true,
    });
    expect(seatOf(started, guest.playerId)).toMatchObject({
      specialBoost: false,
      permanentSpecialBoost: false,
    });
    const states = await statesFor([host, guest], started.seq);
    for (const state of states) {
      expect(playerOf(state.view, host.playerId)).toMatchObject({
        specialBoost: false,
        permanentSpecialBoost: true,
      });
      expect(playerOf(state.view, guest.playerId).permanentSpecialBoost).toBe(false);
    }
  });

  it('does not carry a one-game boost into a rematch', async () => {
    const code = 'N34567';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const beforeActivate = await requireRoom(code);
    b.send({ t: 'activateBoost' });
    await waitForSnapshot(code, (room) => room.seq === beforeActivate.seq + 1);
    const started = await startGame(code, a);
    expect(specialCardCount(started)).toBe(48);

    const ended = await driveToNonPlaying(code, clientsByPlayerId([a, b]));
    expect(ended.phase).toBe('matchOver');
    const beforeRematch = await requireRoom(code);
    b.send({ t: 'rematch' });
    const rematch = await waitForSnapshot(
      code,
      (room) => room.seq === beforeRematch.seq + 1 && room.phase === 'playing',
    );
    expect(rematch.engine?.specialBoost).toBeUndefined();
    expect(specialCardCount(rematch)).toBe(32);
    expect108Conserved(rematch);
    expect(
      rematch.seats.every(
        (seat) => seat.specialBoost === false && seat.permanentSpecialBoost === false,
      ),
    ).toBe(true);
    const states = await statesFor([a, b], rematch.seq);
    for (const state of states) {
      expect(
        state.view.players.every(
          (player) =>
            player.specialBoost === false && player.permanentSpecialBoost === false,
        ),
      ).toBe(true);
    }
  });

  it('applies a permanent boost to a rematch even without a one-game activation', async () => {
    const code = 'P34567';
    const { client: host } = await createRoomWithBoost(code, 'Aya', true);
    const { client: guest } = await joinRoomWithBoost(code, 'Bilal');
    const started = await startGame(code, host);
    expect(specialCardCount(started)).toBe(48);

    const ended = await driveToNonPlaying(
      code,
      clientsByPlayerId([host, guest]),
    );
    expect(ended.phase).toBe('matchOver');
    const beforeRematch = await requireRoom(code);
    guest.send({ t: 'rematch' });
    const rematch = await waitForSnapshot(
      code,
      (room) => room.seq === beforeRematch.seq + 1 && room.phase === 'playing',
    );
    expect(rematch.engine?.specialBoost).toBe(true);
    expect(specialCardCount(rematch)).toBe(48);
    expect108Conserved(rematch);
    expect(seatOf(rematch, host.playerId)).toMatchObject({
      specialBoost: false,
      permanentSpecialBoost: true,
    });
    expect(seatOf(rematch, guest.playerId)).toMatchObject({
      specialBoost: false,
      permanentSpecialBoost: false,
    });
    const states = await statesFor([host, guest], rematch.seq);
    for (const state of states) {
      expect(playerOf(state.view, host.playerId)).toMatchObject({
        specialBoost: false,
        permanentSpecialBoost: true,
      });
    }
  });

  it('keeps the permanent flag in the lobby after the match and clears one-game boost', async () => {
    const permanentCode = 'Q34567';
    const { client: host } = await createRoomWithBoost(permanentCode, 'Aya', true);
    const { client: guest } = await joinRoomWithBoost(permanentCode, 'Bilal');
    const started = await startGame(permanentCode, host);
    expect(specialCardCount(started)).toBe(48);
    const ended = await driveToNonPlaying(
      permanentCode,
      clientsByPlayerId([host, guest]),
    );
    expect(ended.phase).toBe('matchOver');

    const beforeBack = await requireRoom(permanentCode);
    host.send({ t: 'backToLobby' });
    const lobby = await waitForSnapshot(
      permanentCode,
      (room) => room.seq === beforeBack.seq + 1 && room.phase === 'lobby',
    );
    expect(seatOf(lobby, host.playerId)).toMatchObject({
      specialBoost: false,
      permanentSpecialBoost: true,
    });
    expect(seatOf(lobby, guest.playerId)).toMatchObject({
      specialBoost: false,
      permanentSpecialBoost: false,
    });
    const states = await statesFor([host, guest], lobby.seq);
    for (const state of states) {
      expect(state.view.phase).toBe('lobby');
      expect(playerOf(state.view, host.playerId)).toMatchObject({
        specialBoost: false,
        permanentSpecialBoost: true,
      });
    }

    const oneGameCode = 'R34567';
    const [a, b] = await invitePlayers(oneGameCode, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const beforeActivate = await requireRoom(oneGameCode);
    b.send({ t: 'activateBoost' });
    await waitForSnapshot(
      oneGameCode,
      (room) => room.seq === beforeActivate.seq + 1,
    );
    const oneGameStarted = await startGame(oneGameCode, a);
    expect(specialCardCount(oneGameStarted)).toBe(48);
    const oneGameEnded = await driveToNonPlaying(
      oneGameCode,
      clientsByPlayerId([a, b]),
    );
    expect(oneGameEnded.phase).toBe('matchOver');
    const beforeOneGameBack = await requireRoom(oneGameCode);
    a.send({ t: 'backToLobby' });
    const oneGameLobby = await waitForSnapshot(
      oneGameCode,
      (room) => room.seq === beforeOneGameBack.seq + 1 && room.phase === 'lobby',
    );
    expect(
      oneGameLobby.seats.every(
        (seat) => seat.specialBoost === false && seat.permanentSpecialBoost === false,
      ),
    ).toBe(true);
  });
});

describe('Match ids', () => {
  it('assigns a fresh UUID matchId on startGame, keeps it through actions and eviction, and rotates it on rematch', async () => {
    const code = 'T23456';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const lobby = await requireRoom(code);
    expect(lobby.matchId).toBeNull();

    const started = await startGame(code, a);
    expect(started.matchId).toMatch(UUID_RE);
    const firstMatchId = started.matchId;
    const startedStates = await statesFor([a, b], started.seq);
    for (const state of startedStates) {
      expect(state.view.phase).toBe('playing');
      expect(state.view.matchId).toBe(firstMatchId);
    }

    const map = clientsByPlayerId([a, b]);
    const ended = await driveToNonPlaying(code, map);
    expect(ended.phase).toBe('matchOver');
    expect(ended.matchId).toBe(firstMatchId);
    const endStates = await statesFor([a, b], ended.seq);
    for (const state of endStates) {
      expect(state.view.phase).toBe('matchOver');
      expect(state.view.matchId).toBe(firstMatchId);
    }

    await evictDurableObject(roomStub(code));
    const afterEviction = await requireRoom(code);
    expect(afterEviction.matchId).toBe(firstMatchId);

    const nextSeq = afterEviction.seq + 1;
    b.send({ t: 'rematch' });
    const rematchStates = await statesFor([a, b], nextSeq);
    const rematchSnapshot = await requireRoom(code);
    expect(rematchSnapshot.matchId).toMatch(UUID_RE);
    expect(rematchSnapshot.matchId).not.toBe(firstMatchId);
    for (const state of rematchStates) {
      expect(state.view.phase).toBe('playing');
      expect(state.view.matchId).toBe(rematchSnapshot.matchId);
    }
  });

  it('keeps the matchId across startNextRound and clears it on backToLobby', async () => {
    const code = 'U23456';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');

    a.send({ t: 'updateSettings', patch: { matchMode: 'to500' } });
    const settings = await waitForSnapshot(code, (room) => room.seq === 3);
    expect(settings.phase).toBe('lobby');

    const started = await startGame(code, a);
    expect(started.matchId).toMatch(UUID_RE);
    const matchId = started.matchId;
    const map = clientsByPlayerId([a, b]);
    const roundOver = await driveToNonPlaying(code, map);
    expect(roundOver.phase).toBe('roundOver');
    expect(roundOver.matchId).toBe(matchId);

    const seqBeforeNext = roundOver.seq;
    b.send({ t: 'startNextRound' });
    const next = await waitForSnapshot(
      code,
      (room) => room.seq === seqBeforeNext + 1 && room.phase === 'playing',
    );
    expect(next.matchId).toBe(matchId);
    const nextStates = await statesFor([a, b], next.seq);
    for (const state of nextStates) {
      expect(state.view.matchId).toBe(matchId);
    }

    const roundOverAgain = await driveToNonPlaying(code, map);
    expect(['roundOver', 'matchOver']).toContain(roundOverAgain.phase);
    expect(roundOverAgain.matchId).toBe(matchId);

    const beforeBack = await requireRoom(code);
    a.send({ t: 'backToLobby' });
    const lobby = await waitForSnapshot(
      code,
      (room) => room.seq === beforeBack.seq + 1 && room.phase === 'lobby',
    );
    expect(lobby.matchId).toBeNull();
    const lobbyStates = await statesFor([a, b], lobby.seq);
    for (const state of lobbyStates) {
      expect(state.view.phase).toBe('lobby');
      expect('matchId' in state.view).toBe(false);
    }
  });

  it('does not mint a matchId for a legacy room already playing and omits it from views', async () => {
    const code = 'V23456';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    expect(started.matchId).toMatch(UUID_RE);
    await statesFor([a, b], started.seq);

    await runInDurableObject(roomStub(code), async (_instance, state) => {
      const raw = await state.storage.get<Record<string, unknown>>(ROOM_KEY);
      if (!raw) throw new Error('room missing');
      delete raw.matchId;
      await state.storage.put(ROOM_KEY, raw);
    });
    await evictDurableObject(roomStub(code));

    const rawBefore = await requireRoom(code);
    expect('matchId' in rawBefore).toBe(false);
    const engine = rawBefore.engine;
    if (!engine) throw new Error('missing engine');
    const action = autoPlayActions(engine)[0];
    if (!action) throw new Error('missing auto-play action');
    const actor = engine.currentPlayerId === a.playerId ? a : b;

    actor.send({ t: 'action', action });
    const after = await waitForSnapshot(
      code,
      (room) => room.seq === rawBefore.seq + 1,
    );
    expect(after.matchId).toBeNull();

    const states = await statesFor([a, b], after.seq);
    for (const state of states) {
      expect(state.view.phase).toBe('playing');
      expect('matchId' in state.view).toBe(false);
    }
  });
});

describe('Legacy snapshot normalization', () => {
  it('defaults missing item collections and seat extras in place without clobbering data', () => {
    const { room, seat } = createLobbyRoom({
      code: 'N23456',
      name: 'Aya',
      tokenHash: 'hash',
      now: 1_000,
      id: 'seat-a',
    });
    expect(room.pendingItems).toEqual([]);
    expect(room.walletPenalties).toEqual([]);
    expect(room.walletAwards).toEqual([]);
    expect(room.matchId).toBeNull();
    expect(seat.nextRoundExtraCards).toBe(0);
    expect(seat.specialBoost).toBe(false);
    expect(seat.permanentSpecialBoost).toBe(false);

    Reflect.deleteProperty(room, 'pendingItems');
    Reflect.deleteProperty(room, 'walletPenalties');
    Reflect.deleteProperty(room, 'walletAwards');
    Reflect.deleteProperty(room, 'matchId');
    Reflect.deleteProperty(seat, 'nextRoundExtraCards');
    Reflect.deleteProperty(seat, 'specialBoost');
    Reflect.deleteProperty(seat, 'permanentSpecialBoost');

    const normalized = normalizeRoomSnapshot(room);
    expect(normalized).toBe(room);
    expect(normalized.pendingItems).toEqual([]);
    expect(normalized.walletPenalties).toEqual([]);
    expect(normalized.walletAwards).toEqual([]);
    expect(normalized.matchId).toBeNull();
    const normalizedSeat = normalized.seats[0];
    if (!normalizedSeat) throw new Error('missing seat');
    expect(normalizedSeat.nextRoundExtraCards).toBe(0);
    expect(normalizedSeat.specialBoost).toBe(false);
    expect(normalizedSeat.permanentSpecialBoost).toBe(false);

    normalized.pendingItems.push({
      id: 'p1',
      itemId: 'truth',
      buyerId: 'seat-a',
      targetId: 'seat-b',
      prompt: 'Question?',
    });
    normalized.walletPenalties.push({ id: 'w1', playerId: 'seat-b', points: -100 });
    normalized.walletAwards.push({ id: 'a1', playerId: 'seat-a', points: 249 });
    normalizedSeat.nextRoundExtraCards = 7;
    normalizedSeat.specialBoost = true;
    normalizedSeat.permanentSpecialBoost = true;

    const again = normalizeRoomSnapshot(normalized);
    expect(again.pendingItems).toHaveLength(1);
    expect(again.walletPenalties).toHaveLength(1);
    expect(again.walletAwards).toEqual([{ id: 'a1', playerId: 'seat-a', points: 249 }]);
    expect(again.seats[0]?.nextRoundExtraCards).toBe(7);
    expect(again.seats[0]?.specialBoost).toBe(true);
    expect(again.seats[0]?.permanentSpecialBoost).toBe(true);
  });

  it('serves a legacy stored snapshot with defaulted fields on the next bound command', async () => {
    const code = 'P23456';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');

    await runInDurableObject(roomStub(code), async (_instance, state) => {
      const raw = await state.storage.get<Record<string, unknown>>(ROOM_KEY);
      if (!raw) throw new Error('room missing');
      delete raw.pendingItems;
      delete raw.walletPenalties;
      delete raw.walletAwards;
      delete raw.matchId;
      const seats = raw.seats;
      if (!Array.isArray(seats)) throw new Error('seats missing');
      for (const candidate of seats) {
        if (candidate !== null && typeof candidate === 'object') {
          delete (candidate as Record<string, unknown>).nextRoundExtraCards;
          delete (candidate as Record<string, unknown>).specialBoost;
          delete (candidate as Record<string, unknown>).permanentSpecialBoost;
        }
      }
      await state.storage.put(ROOM_KEY, raw);
    });

    const before = await requireRoom(code);
    expect('pendingItems' in before).toBe(false);
    expect('walletPenalties' in before).toBe(false);
    expect('walletAwards' in before).toBe(false);
    expect('matchId' in before).toBe(false);
    expect(
      before.seats.every(
        (seat) =>
          !('nextRoundExtraCards' in seat) &&
          !('specialBoost' in seat) &&
          !('permanentSpecialBoost' in seat),
      ),
    ).toBe(true);

    a.send({
      t: 'useItem',
      itemId: 'truth',
      targetId: b.playerId,
      prompt: 'Legacy room question?',
    });
    const after = await waitForSnapshot(code, (room) => room.seq === before.seq + 1);
    const pending = onlyPending(after);
    expect(pending.prompt).toBe('Legacy room question?');
    expect(after.walletPenalties).toEqual([]);
    expect(after.walletAwards).toEqual([]);
    expect(after.matchId).toBeNull();
    expect(
      after.seats.every(
        (seat) =>
          seat.nextRoundExtraCards === 0 &&
          seat.specialBoost === false &&
          seat.permanentSpecialBoost === false,
      ),
    ).toBe(true);

    const stored = await requireRoom(code);
    expect(stored.pendingItems).toEqual([pending]);
    expect(stored.walletPenalties).toEqual([]);
    expect(stored.walletAwards).toEqual([]);
    expect(stored.matchId).toBeNull();
    expect(
      stored.seats.every(
        (seat) =>
          seat.nextRoundExtraCards === 0 &&
          seat.specialBoost === false &&
          seat.permanentSpecialBoost === false,
      ),
    ).toBe(true);

    const states = await statesFor([a, b], after.seq);
    for (const state of states) {
      expect(state.view.pendingItems).toEqual([pending]);
      expect(state.view.walletPenalties).toEqual([]);
      expect(state.view.walletAwards).toEqual([]);
      expect('matchId' in state.view).toBe(false);
      expect(
        state.view.players.every(
          (player) =>
            player.nextRoundExtraCards === 0 &&
            player.specialBoost === false &&
            player.permanentSpecialBoost === false,
        ),
      ).toBe(true);
    }
  });
});

function expectSeer(message: ServerMessage): SeerMessage {
  expect(message.t).toBe('seer');
  if (message.t !== 'seer') throw new Error(`expected seer, got ${message.t}`);
  return message;
}

describe('Seer private reveal', () => {
  it('sends only the requester every opponent current hand without mutating state or seq', async () => {
    const code = 'W23457';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    await statesFor([a, b], started.seq);
    await settle();

    const before = await requireRoom(code);
    const engine = before.engine;
    if (!engine) throw new Error('missing engine');
    const aPlayer = engine.players.find((player) => player.id === a.playerId);
    const bPlayer = engine.players.find((player) => player.id === b.playerId);
    if (!aPlayer || !bPlayer) throw new Error('missing engine player');
    const aHand = aPlayer.hand.map((card) => ({ ...card }));
    const bHand = bPlayer.hand.map((card) => ({ ...card }));
    expect(bHand.length).toBeGreaterThan(0);

    const aStateCount = a.messages.filter((message) => message.t === 'state').length;
    const bStateCount = b.messages.filter((message) => message.t === 'state').length;
    const bMessageCount = b.messages.length;
    const bFrameCount = b.rawFrames.length;

    a.send({ t: 'useSeer' });
    const seer = expectSeer(await a.next((message) => message.t === 'seer'));
    expect(seer.players).toEqual([
      { playerId: b.playerId, name: 'Bilal', cards: bHand },
    ]);
    expect(seer.players.map((player) => player.playerId)).not.toContain(a.playerId);

    const seerFrame = a.rawFrames.find((frame) => frame.includes('"t":"seer"'));
    if (seerFrame === undefined) throw new Error('missing seer raw frame');
    for (const card of bHand) {
      expect(seerFrame).toContain(`"${card.id}"`);
    }
    for (const card of aHand) {
      expect(seerFrame).not.toContain(`"${card.id}"`);
    }

    await settle();
    expect(b.messages.filter((message) => message.t === 'seer')).toHaveLength(0);
    expect(b.messages).toHaveLength(bMessageCount);
    expect(b.rawFrames).toHaveLength(bFrameCount);
    expect(a.messages.filter((message) => message.t === 'state')).toHaveLength(
      aStateCount,
    );
    expect(b.messages.filter((message) => message.t === 'state')).toHaveLength(
      bStateCount,
    );

    const after = await requireRoom(code);
    expect(after.seq).toBe(before.seq);
    expect(structuralSnapshot(after)).toEqual(structuralSnapshot(before));
  });

  it('rejects useSeer outside the playing phase with wrong_phase and no mutation', async () => {
    const code = 'X23457';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');

    const lobbyBefore = await requireRoom(code);
    a.send({ t: 'useSeer' });
    const lobbyError = await nextError(a);
    expect(lobbyError.code).toBe('wrong_phase');
    expect(lobbyError.message).toBe('Seer can only be used while playing');
    expect(a.messages.filter((message) => message.t === 'seer')).toHaveLength(0);
    expect(structuralSnapshot(await requireRoom(code))).toEqual(
      structuralSnapshot(lobbyBefore),
    );

    const started = await startGame(code, a);
    await statesFor([a, b], started.seq);
    await settle();

    await patchRoom(code, (room) => {
      room.phase = 'roundOver';
    });
    const roundOverBefore = await requireRoom(code);
    a.send({ t: 'useSeer' });
    const roundOverError = await nextError(a);
    expect(roundOverError.code).toBe('wrong_phase');
    expect(roundOverError.message).toBe('Seer can only be used while playing');
    expect(structuralSnapshot(await requireRoom(code))).toEqual(
      structuralSnapshot(roundOverBefore),
    );

    await patchRoom(code, (room) => {
      room.phase = 'playing';
      room.engine = null;
    });
    const noEngineBefore = await requireRoom(code);
    b.send({ t: 'useSeer' });
    const noEngineError = await nextError(b);
    expect(noEngineError.code).toBe('wrong_phase');
    expect(noEngineError.message).toBe('Seer can only be used while playing');
    expect(structuralSnapshot(await requireRoom(code))).toEqual(
      structuralSnapshot(noEngineBefore),
    );
    expect(b.messages.filter((message) => message.t === 'seer')).toHaveLength(0);
  });

  it('returns all opponents except the requester in a four-player game without leaking to others', async () => {
    const code = 'Y23457';
    const [a, b, c, d] = await invitePlayers(code, ['Aya', 'Bilal', 'Chloé', 'Dina']);
    if (!a || !b || !c || !d) throw new Error('missing clients');
    const started = await startGame(code, a);
    await statesFor([a, b, c, d], started.seq);
    await settle();

    const before = await requireRoom(code);
    const engine = before.engine;
    if (!engine) throw new Error('missing engine');
    const expected = engine.players
      .filter((player) => player.id !== a.playerId)
      .map((player) => ({
        playerId: player.id,
        name: player.name,
        cards: player.hand.map((card) => ({ ...card })),
      }));
    expect(expected).toHaveLength(3);

    const opponentFrameCounts = [b, c, d].map((client) => client.rawFrames.length);
    const aFrameCount = a.rawFrames.length;

    a.send({ t: 'useSeer' });
    const seer = expectSeer(await a.next((message) => message.t === 'seer'));
    expect(seer.players.map((player) => player.playerId)).toEqual(
      expected.map((player) => player.playerId),
    );
    expect(seer.players).toEqual(expected);

    await settle();
    expect(a.rawFrames).toHaveLength(aFrameCount + 1);
    expect([b, c, d].map((client) => client.rawFrames.length)).toEqual(
      opponentFrameCounts,
    );
    for (const client of [b, c, d]) {
      expect(client.messages.filter((message) => message.t === 'seer')).toHaveLength(0);
    }
    for (const viewer of [b, c, d]) {
      for (const opponent of engine.players) {
        if (opponent.id === viewer.playerId) continue;
        for (const card of opponent.hand) {
          expect(
            viewer.rawFrames.every((frame) => !frame.includes(`"${card.id}"`)),
          ).toBe(true);
        }
      }
    }

    const after = await requireRoom(code);
    expect(after.seq).toBe(before.seq);
    expect(structuralSnapshot(after)).toEqual(structuralSnapshot(before));
  });
});

describe('Shield action flow', () => {
  it('accepts useShield only from the pending penalty responder and broadcasts shieldUsed without draws', async () => {
    const code = 'Z23457';
    const [a, b] = await invitePlayers(code, ['Aya', 'Bilal']);
    if (!a || !b) throw new Error('missing clients');
    const started = await startGame(code, a);
    await statesFor([a, b], started.seq);
    await settle();

    await patchRoom(code, (room) => {
      const engine = room.engine;
      if (!engine) throw new Error('missing engine');
      room.phase = 'playing';
      engine.phase = 'playing';
      engine.currentPlayerId = a.playerId;
      engine.pending = null;
      engine.turn = { hasDrawn: false, drawnCardId: null };
      engine.direction = 1;
      engine.activeColor = 'red';
      engine.discardPile = [
        { id: 'test:shield-top', kind: 'number', color: 'red', value: 9 },
      ];
      engine.drawPile = [
        { id: 'test:shield-draw-2', kind: 'number', color: 'red', value: 2 },
        { id: 'test:shield-draw-1', kind: 'number', color: 'red', value: 1 },
      ];
      const playerA = engine.players.find((player) => player.id === a.playerId);
      const playerB = engine.players.find((player) => player.id === b.playerId);
      if (!playerA || !playerB) throw new Error('missing players');
      playerA.hand = [
        { id: 'test:shield-draw2', kind: 'draw2', color: 'red', value: null },
        { id: 'test:shield-a-card', kind: 'number', color: 'yellow', value: 5 },
      ];
      playerB.hand = [
        { id: 'test:shield-b-card', kind: 'number', color: 'green', value: 6 },
      ];
    });

    const beforePlay = await requireRoom(code);
    a.send({ t: 'action', action: { type: 'playCard', cardId: 'test:shield-draw2' } });
    const before = await waitForSnapshot(
      code,
      (room) => room.seq === beforePlay.seq + 1 && room.engine?.pending !== null,
    );
    expect(before.engine?.pending).toEqual({
      kind: 'penalty',
      responderId: b.playerId,
      count: 2,
      topKind: 'draw2',
    });
    expect(before.engine?.currentPlayerId).toBe(b.playerId);
    await statesFor([a, b], before.seq);

    a.send({ t: 'action', action: { type: 'useShield' } });
    const rejected = await nextError(a);
    expect(rejected.code).toBe('illegal_action');
    expect(rejected.message).toBe(`Player ${b.playerId} must respond to the penalty`);
    const afterReject = await requireRoom(code);
    expect(afterReject.seq).toBe(before.seq);
    expect(afterReject.engine).toEqual(before.engine);

    b.send({ t: 'action', action: { type: 'useShield' } });
    const after = await waitForSnapshot(
      code,
      (room) => room.seq === before.seq + 1 && room.engine?.pending === null,
    );
    expect(after.engine?.pending).toBeNull();
    expect(after.engine?.currentPlayerId).toBe(b.playerId);
    expect(after.engine?.players.map((player) => ({ id: player.id, hand: player.hand }))).toEqual(
      before.engine?.players.map((player) => ({ id: player.id, hand: player.hand })),
    );
    expect(after.engine?.drawPile).toEqual(before.engine?.drawPile);
    expect(after.engine?.discardPile).toEqual(before.engine?.discardPile);
    expect(after.engine?.activeColor).toBe('red');
    expect(
      after.engine?.players.find((player) => player.id === b.playerId)?.hand.map((card) => card.id),
    ).toEqual(['test:shield-b-card']);

    const states = await statesFor([a, b], after.seq);
    for (const state of states) {
      expect(state.seq).toBe(after.seq);
      expect(state.events).toContainEqual({
        type: 'shieldUsed',
        playerId: b.playerId,
        count: 2,
        topKind: 'draw2',
      });
      expect(state.events.some((event) => event.type === 'cardsDrawn')).toBe(false);
      expect(state.events.some((event) => event.type === 'penaltyAccepted')).toBe(false);
      expect(state.view.game?.pending).toBeNull();
      expect(playerOf(state.view, a.playerId).cardCount).toBe(1);
      expect(playerOf(state.view, b.playerId).cardCount).toBe(1);
    }
  });
});

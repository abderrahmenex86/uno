import { expect } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import type {
  ClientMessage,
  JoinedMessage,
  RoomView,
  ServerMessage,
  ErrorMessage,
  StateMessage,
} from '@uno/protocol';
import { autoPlayActions, OFFICIAL_RULES, type Action, type GameState } from '@uno/engine';
import { ROOM_KEY, roomObjectName, type RoomSnapshot } from '../src/room-state';

type RoomStub = ReturnType<Env['ROOM']['getByName']>;

interface Waiter {
  pred: (message: ServerMessage) => boolean;
  consume: boolean;
  resolve: (message: ServerMessage) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface TestClient {
  ws: WebSocket;
  rawFrames: string[];
  messages: ServerMessage[];
  closed: Promise<CloseEvent>;
  send(msg: ClientMessage): void;
  sendRaw(text: string): void;
  next(pred?: (message: ServerMessage) => boolean, timeoutMs?: number): Promise<ServerMessage>;
  waitForMessage(
    pred: (message: ServerMessage) => boolean,
    timeoutMs?: number,
  ): Promise<ServerMessage>;
  close(code?: number): void;
  playerId: string;
  token?: string;
  view: RoomView;
}

export function roomStub(code: string): RoomStub {
  return env.ROOM.getByName(roomObjectName(code));
}

export async function getRoom(code: string): Promise<RoomSnapshot | undefined> {
  return await runInDurableObject(roomStub(code), async (_instance, state) => {
    return await state.storage.get<RoomSnapshot>(ROOM_KEY);
  });
}

export async function patchRoom(
  code: string,
  fn: (room: RoomSnapshot) => void,
): Promise<void> {
  await runInDurableObject(roomStub(code), async (_instance, state) => {
    const room = await state.storage.get<RoomSnapshot>(ROOM_KEY);
    if (!room) throw new Error(`room ${code} not found`);
    fn(room);
    await state.storage.put(ROOM_KEY, room);
  });
}

export async function getAlarm(code: string): Promise<number | null> {
  return await runInDurableObject(roomStub(code), async (_instance, state) => {
    return await state.storage.getAlarm();
  });
}

export async function triggerAlarm(code: string): Promise<void> {
  const stub = roomStub(code);
  const ran = await runDurableObjectAlarm(stub);
  if (!ran) {
    await runInDurableObject(stub, async (instance) => {
      await instance.alarm();
    });
  }
}

function emptyView(): RoomView {
  return {
    code: '',
    phase: 'lobby',
    hostId: '',
    settings: OFFICIAL_RULES,
    players: [],
    you: { id: '', name: '', isHost: false },
    game: null,
    offlineWaitInMs: null,
    walletAwards: [],
  };
}

export async function connect(code: string): Promise<TestClient> {
  const stub = roomStub(code);
  const res = await stub.fetch('https://room.test/ws', { headers: { Upgrade: 'websocket' } });
  if (res.status !== 101 || !res.webSocket) {
    throw new Error(`expected 101 websocket upgrade, got ${res.status}`);
  }
  return wrapSocket(res.webSocket);
}

export async function connectWorker(code: string): Promise<TestClient> {
  const res = await exports.default.fetch(`https://uno.test/api/rooms/${code}/ws`, {
    headers: { Upgrade: 'websocket' },
  });
  if (res.status !== 101 || !res.webSocket) {
    throw new Error(`expected 101 websocket upgrade, got ${res.status}`);
  }
  return wrapSocket(res.webSocket);
}

function wrapSocket(ws: WebSocket): TestClient {
  ws.accept();

  const rawFrames: string[] = [];
  const messages: ServerMessage[] = [];
  const waiters: Waiter[] = [];
  let cursor = 0;

  let resolveClosed!: (event: CloseEvent) => void;
  const closed = new Promise<CloseEvent>((resolve) => {
    resolveClosed = resolve;
  });

  function scanFromCursor(pred: (message: ServerMessage) => boolean): number {
    for (let i = cursor; i < messages.length; i += 1) {
      const candidate = messages[i];
      if (candidate !== undefined && pred(candidate)) return i;
    }
    return -1;
  }

  function registerWaiter(
    pred: (message: ServerMessage) => boolean,
    consume: boolean,
    timeoutMs: number,
  ): Promise<ServerMessage> {
    return new Promise<ServerMessage>((resolve, reject) => {
      const waiter: Waiter = {
        pred,
        consume,
        resolve,
        reject,
        timer: setTimeout(() => {
          const index = waiters.indexOf(waiter);
          if (index >= 0) waiters.splice(index, 1);
          reject(
            new Error(
              `Timed out after ${timeoutMs}ms waiting for message. Log: ${JSON.stringify({
                messages,
                rawFrames,
              })}`,
            ),
          );
        }, timeoutMs),
      };
      waiters.push(waiter);
    });
  }

  function onMessageEvent(event: MessageEvent): void {
    const data: unknown = event.data;
    let text: string;
    if (typeof data === 'string') {
      text = data;
    } else if (data instanceof ArrayBuffer) {
      text = new TextDecoder().decode(data);
    } else {
      return;
    }
    let parsed: ServerMessage;
    try {
      parsed = JSON.parse(text) as ServerMessage;
    } catch {
      return;
    }
    rawFrames.push(text);
    messages.push(parsed);
    for (let i = 0; i < waiters.length; i += 1) {
      const waiter = waiters[i];
      if (waiter === undefined || !waiter.pred(parsed)) continue;
      waiters.splice(i, 1);
      i -= 1;
      clearTimeout(waiter.timer);
      if (waiter.consume) cursor = messages.length;
      waiter.resolve(parsed);
    }
  }

  ws.addEventListener('message', onMessageEvent);
  ws.addEventListener('close', (event: CloseEvent) => {
    resolveClosed(event);
  });

  const client: TestClient = {
    ws,
    rawFrames,
    messages,
    closed,
    send(msg: ClientMessage): void {
      ws.send(JSON.stringify(msg));
    },
    sendRaw(text: string): void {
      ws.send(text);
    },
    next(
      pred: (message: ServerMessage) => boolean = () => true,
      timeoutMs = 2000,
    ): Promise<ServerMessage> {
      const index = scanFromCursor(pred);
      if (index >= 0) {
        const found = messages[index];
        cursor = index + 1;
        if (found === undefined) return Promise.reject(new Error('missing message'));
        return Promise.resolve(found);
      }
      return registerWaiter(pred, true, timeoutMs);
    },
    waitForMessage(
      pred: (message: ServerMessage) => boolean,
      timeoutMs = 2000,
    ): Promise<ServerMessage> {
      for (const message of messages) {
        if (pred(message)) return Promise.resolve(message);
      }
      return registerWaiter(pred, false, timeoutMs);
    },
    close(code?: number): void {
      ws.close(code);
    },
    playerId: '',
    view: emptyView(),
  };

  return client;
}

export async function createRoom(code: string, name: string): Promise<TestClient> {
  const client = await connect(code);
  client.send({ t: 'join', create: true, name });
  const message = await client.next((m) => m.t === 'joined' || m.t === 'error');
  if (message.t === 'error') {
    throw new Error(`createRoom failed: ${message.code} ${message.message}`);
  }
  if (message.t !== 'joined') throw new Error('createRoom: expected joined');
  applyJoined(client, message);
  return client;
}

export async function joinRoom(code: string, name: string): Promise<TestClient> {
  const client = await connect(code);
  client.send({ t: 'join', name });
  const message = await client.next((m) => m.t === 'joined' || m.t === 'error');
  if (message.t === 'error') {
    throw new Error(`joinRoom failed: ${message.code} ${message.message}`);
  }
  if (message.t !== 'joined') throw new Error('joinRoom: expected joined');
  applyJoined(client, message);
  return client;
}

export function applyJoined(client: TestClient, message: JoinedMessage): void {
  client.playerId = message.view.you.id;
  client.token = message.token;
  client.view = message.view;
}

export function isErrorMessage(message: ServerMessage): message is ErrorMessage {
  return message.t === 'error';
}

type SeqMessage = Extract<ServerMessage, { t: 'state' | 'joined' }>;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function waitForSnapshot(
  code: string,
  pred: (room: RoomSnapshot) => boolean,
  timeoutMs = 2000,
): Promise<RoomSnapshot> {
  const deadline = Date.now() + timeoutMs;
  let last: RoomSnapshot | undefined;
  for (;;) {
    last = await getRoom(code);
    if (last && pred(last)) return last;
    if (Date.now() > deadline) {
      throw new Error(
        `Timed out after ${timeoutMs}ms waiting for room ${code}. Last snapshot: ${JSON.stringify(last)}`,
      );
    }
    await delay(5);
  }
}

export async function waitForClientSeq(
  client: TestClient,
  seq: number,
  timeoutMs = 2000,
): Promise<SeqMessage> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const found = client.messages.find(
      (message): message is SeqMessage =>
        (message.t === 'state' || message.t === 'joined') && message.seq >= seq,
    );
    if (found) return found;
    if (Date.now() > deadline) {
      throw new Error(
        `Timed out after ${timeoutMs}ms waiting for client seq >= ${seq}. Messages: ${JSON.stringify(client.messages)}`,
      );
    }
    await delay(5);
  }
}

export function frameForSeq(client: TestClient, seq: number): string {
  const index = client.messages.findIndex(
    (message) =>
      (message.t === 'state' || message.t === 'joined') && message.seq === seq,
  );
  if (index < 0) {
    throw new Error(`No state/joined message with seq ${seq} for client ${client.playerId}`);
  }
  const frame = client.rawFrames[index];
  if (frame === undefined) {
    throw new Error(`No raw frame aligned with seq ${seq} for client ${client.playerId}`);
  }
  return frame;
}

async function driveOneAction(
  code: string,
  client: TestClient,
  action: Action,
): Promise<RoomSnapshot> {
  const beforeRoom = await getRoom(code);
  if (!beforeRoom) throw new Error(`room ${code} not found`);
  const before = beforeRoom.seq;
  client.send({ t: 'action', action });
  return await waitForSnapshot(code, (room) => room.seq > before);
}

export function clientsByPlayerId(
  clients: readonly TestClient[],
): Map<string, TestClient> {
  return new Map(clients.map((client) => [client.playerId, client]));
}

export async function invitePlayers(
  code: string,
  names: readonly string[],
): Promise<TestClient[]> {
  const first = names[0];
  if (first === undefined) throw new Error('invitePlayers needs at least one name');
  const clients: TestClient[] = [await createRoom(code, first)];
  for (let i = 1; i < names.length; i += 1) {
    const name = names[i];
    if (name === undefined) throw new Error('invitePlayers missing name');
    clients.push(await joinRoom(code, name));
  }
  return clients;
}

export async function startGame(code: string, host: TestClient): Promise<RoomSnapshot> {
  const before = await getRoom(code);
  if (!before) throw new Error(`room ${code} not found`);
  host.send({ t: 'startGame' });
  return await waitForSnapshot(
    code,
    (room) => room.seq > before.seq && room.phase === 'playing',
  );
}

export async function closeAndAwaitOffline(
  code: string,
  client: TestClient,
  ...waiters: TestClient[]
): Promise<RoomSnapshot> {
  const before = await getRoom(code);
  if (!before) throw new Error(`room ${code} not found`);
  client.close(1000);
  const after = await waitForSnapshot(code, (room) => {
    const seat = room.seats.find((candidate) => candidate.id === client.playerId);
    return room.seq > before.seq && seat !== undefined && !seat.online;
  });
  for (const waiter of waiters) {
    await waitForClientSeq(waiter, after.seq);
  }
  await client.closed;
  return after;
}

export async function driveToNonPlaying(
  code: string,
  clientsByPlayerId: Map<string, TestClient>,
): Promise<RoomSnapshot> {
  let actionCount = 0;
  for (;;) {
    const snapshot = await getRoom(code);
    if (!snapshot) throw new Error(`room ${code} not found`);
    if (snapshot.phase !== 'playing') return snapshot;
    if (!snapshot.engine) {
      throw new Error(`room ${code} is playing without an engine`);
    }
    const actions = autoPlayActions(snapshot.engine);
    if (actions.length === 0) {
      throw new Error(`autoPlayActions returned no actions for room ${code}`);
    }
    const client = clientsByPlayerId.get(snapshot.engine.currentPlayerId);
    if (!client) {
      throw new Error(`No client for current player ${snapshot.engine.currentPlayerId}`);
    }
    for (const action of actions) {
      actionCount += 1;
      if (actionCount > 2000) {
        throw new Error(`Exceeded 2000 actions driving room ${code}`);
      }
      await driveOneAction(code, client, action);
    }
  }
}

function assertStatePrivacy(
  viewerId: string,
  client: TestClient,
  seq: number,
  engine: GameState,
): void {
  const frame = frameForSeq(client, seq);
  for (const player of engine.players) {
    if (player.id === viewerId) continue;
    for (const card of player.hand) {
      expect(frame).not.toContain(`"${card.id}"`);
    }
  }
  const viewer = engine.players.find((player) => player.id === viewerId);
  expect(viewer).toBeDefined();
  if (viewer && viewer.hand.length > 0) {
    expect(viewer.hand.some((card) => frame.includes(`"${card.id}"`))).toBe(true);
  }
  const message = client.messages.find(
    (candidate): candidate is StateMessage =>
      candidate.t === 'state' && candidate.seq === seq,
  );
  expect(message).toBeDefined();
  if (!message) return;
  for (const event of message.events) {
    if (event.type === 'cardsDrawn') {
      expect('cards' in event).toBe(event.playerId === viewerId);
    }
    if (event.type === 'challengeResolved') {
      expect('revealedHand' in event).toBe(event.challengerId === viewerId);
    }
  }
}

export async function driveRoundWithPrivacyChecks(
  code: string,
  clientsByPlayerId: Map<string, TestClient>,
): Promise<RoomSnapshot> {
  let actionCount = 0;
  for (;;) {
    const snapshot = await getRoom(code);
    if (!snapshot) throw new Error(`room ${code} not found`);
    if (snapshot.phase !== 'playing') return snapshot;
    if (!snapshot.engine) {
      throw new Error(`room ${code} is playing without an engine`);
    }
    const actions = autoPlayActions(snapshot.engine);
    if (actions.length === 0) {
      throw new Error(`autoPlayActions returned no actions for room ${code}`);
    }
    const client = clientsByPlayerId.get(snapshot.engine.currentPlayerId);
    if (!client) {
      throw new Error(`No client for current player ${snapshot.engine.currentPlayerId}`);
    }
    for (const action of actions) {
      actionCount += 1;
      if (actionCount > 2000) {
        throw new Error(`Exceeded 2000 actions driving room ${code}`);
      }
      const after = await driveOneAction(code, client, action);
      for (const candidate of clientsByPlayerId.values()) {
        await waitForClientSeq(candidate, after.seq);
      }
      if (after.phase === 'playing' && after.engine) {
        for (const [viewerId, viewerClient] of clientsByPlayerId) {
          assertStatePrivacy(viewerId, viewerClient, after.seq, after.engine);
        }
      }
    }
  }
}

import { env } from 'cloudflare:workers';
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import type {
  ClientMessage,
  JoinedMessage,
  RoomView,
  ServerMessage,
  ErrorMessage,
} from '@uno/protocol';
import { OFFICIAL_RULES } from '@uno/engine';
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
    autoPlayInMs: null,
  };
}

export async function connect(code: string): Promise<TestClient> {
  const stub = roomStub(code);
  const res = await stub.fetch('https://room.test/ws', { headers: { Upgrade: 'websocket' } });
  if (res.status !== 101 || !res.webSocket) {
    throw new Error(`expected 101 websocket upgrade, got ${res.status}`);
  }
  const ws = res.webSocket;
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
    rawFrames.push(text);
    let parsed: ServerMessage;
    try {
      parsed = JSON.parse(text) as ServerMessage;
    } catch {
      return;
    }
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

function applyJoined(client: TestClient, message: JoinedMessage): void {
  client.playerId = message.view.you.id;
  client.token = message.token;
  client.view = message.view;
}

export function isErrorMessage(message: ServerMessage): message is ErrorMessage {
  return message.t === 'error';
}

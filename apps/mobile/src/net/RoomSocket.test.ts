import type { ClientMessage, ServerMessage } from '@uno/protocol';

import { reconnectDelayMs } from '@/net/backoff';
import {
  RoomSocket,
  type ConnectionStatus,
  type SocketLike,
} from '@/net/RoomSocket';

class FakeSocket implements SocketLike {
  onopen: (() => void) | null = null;
  onmessage: ((data: string) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readonly sent: string[] = [];
  closed = false;
  throwOnSend = false;

  send(data: string): void {
    if (this.throwOnSend) {
      throw new Error('transport send failed');
    }
    this.sent.push(data);
  }

  close(): void {
    this.closed = true;
  }

  open(): void {
    this.onopen?.();
  }

  receive(data: string): void {
    this.onmessage?.(data);
  }

  drop(): void {
    this.onclose?.();
  }

  error(): void {
    this.onerror?.();
  }
}

interface HarnessOptions {
  random?: () => number;
  heartbeatIntervalMs?: number;
}

interface Harness {
  socket: RoomSocket;
  sockets: FakeSocket[];
  urls: string[];
  messages: ServerMessage[];
  statuses: ConnectionStatus[];
  setJoin(message: ClientMessage): void;
}

const URL = 'ws://localhost:8787/api/rooms/K7M2QX/ws';

function createHarness(options: HarnessOptions = {}): Harness {
  const sockets: FakeSocket[] = [];
  const urls: string[] = [];
  const messages: ServerMessage[] = [];
  const statuses: ConnectionStatus[] = [];
  let joinMessage: ClientMessage = { t: 'join', name: 'Aya', create: true };

  const socket = new RoomSocket({
    url: URL,
    getJoinMessage: () => joinMessage,
    onMessage: (message) => {
      messages.push(message);
    },
    onStatus: (status) => {
      statuses.push(status);
    },
    createWebSocket: (url) => {
      urls.push(url);
      const fake = new FakeSocket();
      sockets.push(fake);
      return fake;
    },
    ...(options.random ? { random: options.random } : {}),
    ...(options.heartbeatIntervalMs !== undefined
      ? { heartbeatIntervalMs: options.heartbeatIntervalMs }
      : {}),
  });

  return {
    socket,
    sockets,
    urls,
    messages,
    statuses,
    setJoin: (message) => {
      joinMessage = message;
    },
  };
}

function sentJson(socket: FakeSocket): unknown[] {
  return socket.sent.map((raw) => JSON.parse(raw) as unknown);
}

function onlySocket(sockets: FakeSocket[]): FakeSocket {
  const socket = sockets[0];
  if (!socket) {
    throw new Error('Expected a socket to have been created');
  }
  return socket;
}

function lastSocket(sockets: FakeSocket[]): FakeSocket {
  const socket = sockets[sockets.length - 1];
  if (!socket) {
    throw new Error('Expected a socket to have been created');
  }
  return socket;
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('RoomSocket connection lifecycle', () => {
  it('emits connecting, opens, sends join first, and serializes client messages', () => {
    const harness = createHarness();
    expect(harness.socket.send({ t: 'sync' })).toBe(false);

    harness.socket.connect();
    expect(harness.statuses).toEqual(['connecting']);
    expect(harness.sockets).toHaveLength(1);
    expect(harness.urls).toEqual([URL]);

    const first = onlySocket(harness.sockets);
    expect(harness.socket.send({ t: 'sync' })).toBe(false);
    expect(first.sent).toEqual([]);

    // Duplicate connect calls do not open a second socket.
    harness.socket.connect();
    expect(harness.sockets).toHaveLength(1);

    first.open();
    expect(harness.statuses).toEqual(['connecting', 'open']);
    expect(sentJson(first)).toEqual([{ t: 'join', name: 'Aya', create: true }]);

    harness.socket.connect();
    expect(harness.sockets).toHaveLength(1);

    expect(harness.socket.send({ t: 'sync' })).toBe(true);
    expect(harness.socket.send({ t: 'hb' })).toBe(true);
    expect(first.sent[1]).toBe(JSON.stringify({ t: 'sync' }));
    expect(first.sent[2]).toBe(JSON.stringify({ t: 'hb' }));
    expect(sentJson(first)).toEqual([
      { t: 'join', name: 'Aya', create: true },
      { t: 'sync' },
      { t: 'hb' },
    ]);
  });

  it('returns false when transport send throws and ignores socket errors', () => {
    const harness = createHarness();
    harness.socket.connect();
    const first = onlySocket(harness.sockets);
    first.throwOnSend = true;

    expect(() => first.open()).not.toThrow();
    expect(harness.statuses).toEqual(['connecting', 'open']);
    expect(harness.socket.send({ t: 'sync' })).toBe(false);

    expect(() => first.error()).not.toThrow();
    expect(harness.statuses).toEqual(['connecting', 'open']);

    first.drop();
    expect(harness.statuses).toEqual(['connecting', 'open', 'reconnecting']);
  });
});

describe('RoomSocket incoming messages', () => {
  it('delivers parsed joined, state, error and closed messages', () => {
    const harness = createHarness();
    harness.socket.connect();
    const first = onlySocket(harness.sockets);
    first.open();

    const frames = [
      { t: 'joined', token: 'tok', seq: 1, view: { code: 'K7M2QX' } },
      { t: 'state', seq: 2, view: { code: 'K7M2QX' }, events: [] },
      { t: 'error', code: 'room_full', message: 'full' },
      { t: 'closed', reason: 'host_closed' },
    ];
    for (const frame of frames) {
      first.receive(JSON.stringify(frame));
    }

    expect(harness.messages).toEqual(frames);
  });

  it('delivers seer frames with player hands to onMessage', () => {
    const harness = createHarness();
    harness.socket.connect();
    const first = onlySocket(harness.sockets);
    first.open();

    const frame = {
      t: 'seer',
      players: [
        {
          playerId: 'p2',
          name: 'Yacine',
          cards: [{ id: 'c1', kind: 'number', color: 'red', value: 7 }],
        },
      ],
    };
    first.receive(JSON.stringify(frame));

    expect(harness.messages).toEqual([frame]);
  });

  it('delivers a realistic seer flow frame after the useSeer request', () => {
    const harness = createHarness();
    harness.socket.connect();
    const first = onlySocket(harness.sockets);
    first.open();

    expect(harness.socket.send({ t: 'useSeer' })).toBe(true);
    const seerFrame = {
      t: 'seer',
      players: [
        {
          playerId: 'p2',
          name: 'Yacine',
          cards: [
            { id: 'c1', kind: 'number', color: 'red', value: 7 },
            { id: 'c2', kind: 'action', color: 'blue', action: 'skip' },
          ],
        },
        {
          playerId: 'p3',
          name: 'Aya',
          cards: [{ id: 'c3', kind: 'wild', color: null, action: 'wild' }],
        },
      ],
    };
    first.receive(JSON.stringify(seerFrame));

    expect(harness.messages).toEqual([seerFrame]);
  });

  it('delivers realistic emote frames to onMessage', () => {
    const harness = createHarness();
    harness.socket.connect();
    const first = onlySocket(harness.sockets);
    first.open();

    const frames = [
      { t: 'emote', playerId: 'p2', emoteId: 'laugh' },
      { t: 'emote', playerId: 'p1', emoteId: 'middle_finger' },
    ];
    for (const frame of frames) {
      first.receive(JSON.stringify(frame));
    }

    expect(harness.messages).toEqual(frames);
  });

  it('ignores malformed JSON and unknown message shapes without throwing', () => {
    const harness = createHarness();
    harness.socket.connect();
    const first = onlySocket(harness.sockets);
    first.open();

    const badFrames = [
      '{not json',
      '',
      'null',
      '42',
      '"state"',
      '[]',
      '{}',
      '{"t":5}',
      '{"t":"unknown"}',
      '{"t":"useSeer"}',
      '{"t":"seerX"}',
      '{"t":"emoteX"}',
      '{"t":"emotes"}',
      '{"t":"EMOTE"}',
      '{"t":"emote","playerId":"p2","emoteId":"laugh"',
      '{"t":"emote"}',
      '{"t":"emote","playerId":"p2"}',
      '{"t":"emote","emoteId":"laugh"}',
      '{"t":"emote","playerId":"","emoteId":"laugh"}',
      '{"t":"emote","playerId":"   ","emoteId":"laugh"}',
      '{"t":"emote","playerId":5,"emoteId":"laugh"}',
      '{"t":"emote","playerId":null,"emoteId":"laugh"}',
      '{"t":"emote","playerId":"p2","emoteId":"unknown"}',
      '{"t":"emote","playerId":"p2","emoteId":5}',
      '{"t":"emote","playerId":"p2","emoteId":"LAUGH"}',
      '{"t":"state"}extra',
    ];
    for (const frame of badFrames) {
      expect(() => first.receive(frame)).not.toThrow();
    }

    expect(harness.messages).toEqual([]);
  });
});

describe('RoomSocket reconnect', () => {
  it('reconnects after the jittered delay, sends the latest join message, and resets backoff after opening', () => {
    const random = () => 0.5;
    const harness = createHarness({ random });
    const delay0 = reconnectDelayMs(0, random);
    expect(delay0).toBe(500);

    harness.socket.connect();
    const first = onlySocket(harness.sockets);
    first.open();

    harness.setJoin({ t: 'join', token: 'seat-token' });
    first.drop();
    expect(harness.statuses).toEqual(['connecting', 'open', 'reconnecting']);

    jest.advanceTimersByTime(delay0 - 1);
    expect(harness.sockets).toHaveLength(1);

    jest.advanceTimersByTime(1);
    expect(harness.sockets).toHaveLength(2);
    expect(harness.statuses).toEqual([
      'connecting',
      'open',
      'reconnecting',
      'connecting',
    ]);

    const second = lastSocket(harness.sockets);
    expect(harness.urls).toEqual([URL, URL]);
    second.open();
    expect(harness.statuses).toEqual([
      'connecting',
      'open',
      'reconnecting',
      'connecting',
      'open',
    ]);
    expect(sentJson(second)).toEqual([{ t: 'join', token: 'seat-token' }]);

    // The attempt counter reset on open, so the next close waits attempt 0 again.
    second.drop();
    expect(harness.statuses[harness.statuses.length - 1]).toBe('reconnecting');
    jest.advanceTimersByTime(delay0 - 1);
    expect(harness.sockets).toHaveLength(2);
    jest.advanceTimersByTime(1);
    expect(harness.sockets).toHaveLength(3);
  });

  it('increases the backoff when reconnect attempts fail before opening', () => {
    const random = () => 0.5;
    const harness = createHarness({ random });
    const delay0 = reconnectDelayMs(0, random);
    const delay1 = reconnectDelayMs(1, random);
    expect(delay1).toBe(1000);

    harness.socket.connect();
    const first = onlySocket(harness.sockets);
    first.open();
    first.drop();

    jest.advanceTimersByTime(delay0);
    expect(harness.sockets).toHaveLength(2);
    const second = lastSocket(harness.sockets);
    expect(second.sent).toEqual([]);

    second.drop();
    expect(harness.statuses[harness.statuses.length - 1]).toBe('reconnecting');

    jest.advanceTimersByTime(delay1 - 1);
    expect(harness.sockets).toHaveLength(2);
    jest.advanceTimersByTime(1);
    expect(harness.sockets).toHaveLength(3);
    expect(harness.statuses[harness.statuses.length - 1]).toBe('connecting');
  });
});

describe('RoomSocket heartbeat', () => {
  it('sends hb each interval, pauses in background, and sends hb then sync on foreground', () => {
    const harness = createHarness({ heartbeatIntervalMs: 20_000 });
    harness.socket.connect();
    const first = onlySocket(harness.sockets);
    first.open();

    expect(sentJson(first)).toEqual([{ t: 'join', name: 'Aya', create: true }]);

    jest.advanceTimersByTime(20_000);
    expect(sentJson(first)).toEqual([
      { t: 'join', name: 'Aya', create: true },
      { t: 'hb' },
    ]);

    jest.advanceTimersByTime(20_000);
    expect(sentJson(first)).toEqual([
      { t: 'join', name: 'Aya', create: true },
      { t: 'hb' },
      { t: 'hb' },
    ]);

    harness.socket.setForeground(false);
    jest.advanceTimersByTime(60_000);
    expect(first.sent).toHaveLength(3);

    harness.socket.setForeground(true);
    expect(sentJson(first).slice(-2)).toEqual([{ t: 'hb' }, { t: 'sync' }]);
    expect(first.sent).toHaveLength(5);

    jest.advanceTimersByTime(20_000);
    expect(first.sent).toHaveLength(6);
    expect(sentJson(first).slice(-1)).toEqual([{ t: 'hb' }]);
  });

  it('does not start heartbeats when a socket opens in the background', () => {
    const random = () => 0.5;
    const harness = createHarness({
      heartbeatIntervalMs: 20_000,
      random,
    });
    harness.socket.connect();
    const first = onlySocket(harness.sockets);
    first.open();
    harness.socket.setForeground(false);
    first.drop();

    jest.advanceTimersByTime(reconnectDelayMs(0, random));
    const second = lastSocket(harness.sockets);
    second.open();
    expect(sentJson(second)).toEqual([{ t: 'join', name: 'Aya', create: true }]);

    jest.advanceTimersByTime(60_000);
    expect(sentJson(second)).toEqual([{ t: 'join', name: 'Aya', create: true }]);
  });

  it('does not send hb or sync on foreground while not open', () => {
    const harness = createHarness({ heartbeatIntervalMs: 20_000 });
    harness.socket.connect();
    const first = onlySocket(harness.sockets);

    harness.socket.setForeground(false);
    harness.socket.setForeground(true);
    expect(first.sent).toEqual([]);

    first.open();
    expect(sentJson(first)).toEqual([{ t: 'join', name: 'Aya', create: true }]);
    jest.advanceTimersByTime(20_000);
    expect(sentJson(first)).toEqual([
      { t: 'join', name: 'Aya', create: true },
      { t: 'hb' },
    ]);
  });
});

describe('RoomSocket close and dispose', () => {
  it('close() emits closed, closes the socket, and prevents reconnect', () => {
    const harness = createHarness();
    harness.socket.connect();
    const first = onlySocket(harness.sockets);
    first.open();

    harness.socket.close();

    expect(harness.statuses).toEqual(['connecting', 'open', 'closed']);
    expect(first.closed).toBe(true);
    expect(harness.socket.send({ t: 'sync' })).toBe(false);

    jest.advanceTimersByTime(60_000);
    expect(harness.sockets).toHaveLength(1);
    expect(harness.statuses).toEqual(['connecting', 'open', 'closed']);
  });

  it('close() during a reconnect wait cancels the timer', () => {
    const harness = createHarness({ random: () => 0.5 });
    harness.socket.connect();
    const first = onlySocket(harness.sockets);
    first.open();
    first.drop();
    expect(harness.statuses).toEqual(['connecting', 'open', 'reconnecting']);

    harness.socket.close();
    expect(harness.statuses).toEqual([
      'connecting',
      'open',
      'reconnecting',
      'closed',
    ]);

    jest.advanceTimersByTime(60_000);
    expect(harness.sockets).toHaveLength(1);
    expect(harness.statuses).toEqual([
      'connecting',
      'open',
      'reconnecting',
      'closed',
    ]);
  });

  it('dispose() closes the socket and drops all callbacks', () => {
    const harness = createHarness();
    harness.socket.connect();
    const first = onlySocket(harness.sockets);
    first.open();

    harness.socket.dispose();
    expect(first.closed).toBe(true);
    expect(harness.statuses).toEqual(['connecting', 'open', 'closed']);
    const statusCount = harness.statuses.length;

    first.receive(JSON.stringify({ t: 'state', seq: 1, view: {}, events: [] }));
    first.drop();
    first.error();
    harness.socket.setForeground(false);
    harness.socket.setForeground(true);
    harness.socket.connect();
    expect(harness.socket.send({ t: 'sync' })).toBe(false);
    jest.advanceTimersByTime(60_000);

    expect(harness.messages).toEqual([]);
    expect(harness.statuses).toHaveLength(statusCount);
    expect(harness.sockets).toHaveLength(1);
  });

  it('dispose() cancels a pending reconnect', () => {
    const harness = createHarness({ random: () => 0.5 });
    harness.socket.connect();
    const first = onlySocket(harness.sockets);
    first.open();
    first.drop();

    harness.socket.dispose();
    expect(harness.statuses).toEqual([
      'connecting',
      'open',
      'reconnecting',
      'closed',
    ]);

    jest.advanceTimersByTime(60_000);
    expect(harness.sockets).toHaveLength(1);
    expect(harness.statuses).toEqual([
      'connecting',
      'open',
      'reconnecting',
      'closed',
    ]);
  });
});

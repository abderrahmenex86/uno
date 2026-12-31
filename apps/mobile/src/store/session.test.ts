import AsyncStorage from '@react-native-async-storage/async-storage';
import type {
  Card,
  ClientMessage,
  ClosedReason,
  PlayerGameView,
  PublicEvent,
  RoomView,
  RulesConfig,
  SeerPlayerHand,
  ServerMessage,
} from '@uno/protocol';
import { EMOTE_COOLDOWN_MS } from '@uno/protocol';

import { getServerUrl, roomSocketUrl } from '@/config';
import { EMOTE_VISIBLE_MS } from '@/game/emotes';
import { closedReasonCopy, joinErrorCopy } from '@/game/errors';
import {
  type ConnectionStatus,
  type RoomSocketLike,
  type RoomSocketOptions,
} from '@/net/RoomSocket';
import { useRulesStore } from '@/store/rules';
import {
  createSessionStore,
  JOIN_TIMEOUT_MS,
  type SessionStore,
} from '@/store/session';
import { useWalletStore } from '@/store/wallet';

class FakeSocket implements RoomSocketLike {
  readonly options: RoomSocketOptions;
  readonly sent: ClientMessage[] = [];
  disposed = 0;
  closed = 0;
  connectCalls = 0;
  foregroundCalls: boolean[] = [];
  allowSend = true;

  constructor(options: RoomSocketOptions) {
    this.options = options;
  }

  connect(): void {
    this.connectCalls += 1;
  }

  send(message: ClientMessage): boolean {
    this.sent.push(message);
    return this.allowSend;
  }

  close(): void {
    this.closed += 1;
  }

  dispose(): void {
    this.disposed += 1;
    this.closed += 1;
  }

  setForeground(foreground: boolean): void {
    this.foregroundCalls.push(foreground);
  }

  emitMessage(message: ServerMessage): void {
    this.options.onMessage(message);
  }

  emitStatus(status: ConnectionStatus): void {
    this.options.onStatus(status);
  }

  open(): void {
    this.options.onStatus('open');
  }

  joinMessage(): ClientMessage {
    return this.options.getJoinMessage();
  }
}

interface Harness {
  store: SessionStore;
  sockets: FakeSocket[];
  generateCode: jest.Mock<string, []>;
  saveRecentRoom: jest.Mock;
  clearRecentRoom: jest.Mock;
  now(): number;
  setNow(value: number): void;
  lastSocket(): FakeSocket;
}

interface HarnessOptions {
  codes?: string[];
  now?: () => number;
  walletSync?: (view: RoomView) => number;
}

const openStores: SessionStore[] = [];

afterEach(() => {
  for (const store of openStores.splice(0)) {
    store.getState().reset();
  }
  jest.useRealTimers();
});

function createHarness(options: HarnessOptions = {}): Harness {
  const codes = options.codes ?? ['K7M2QX'];
  let codeIndex = 0;
  let clock = 1_000;
  const now = options.now ?? (() => clock);
  const sockets: FakeSocket[] = [];
  const saveRecentRoom = jest.fn();
  const clearRecentRoom = jest.fn();
  const generateCode = jest.fn<string, []>(() => {
    const code = codes[codeIndex] ?? codes[codes.length - 1] ?? 'K7M2QX';
    codeIndex += 1;
    return code;
  });
  const store = createSessionStore({
    createSocket: (socketOptions) => {
      const socket = new FakeSocket(socketOptions);
      sockets.push(socket);
      return socket;
    },
    generateCode,
    now,
    saveRecentRoom,
    clearRecentRoom,
    ...(options.walletSync !== undefined
      ? { walletSync: options.walletSync }
      : {}),
  });
  openStores.push(store);

  return {
    store,
    sockets,
    generateCode,
    saveRecentRoom,
    clearRecentRoom,
    now,
    setNow: (value) => {
      clock = value;
    },
    lastSocket: () => {
      const socket = sockets[sockets.length - 1];
      if (!socket) {
        throw new Error('Expected a socket to have been created');
      }
      return socket;
    },
  };
}

function makeSettings(overrides: Partial<RulesConfig> = {}): RulesConfig {
  return {
    stackDraw2: false,
    stackDraw4: false,
    stackDraw4OnDraw2: false,
    stackDraw2OnDraw4: false,
    sevenZero: false,
    jumpIn: false,
    drawUntilPlayable: false,
    challengeWild4: true,
    callUno: true,
    matchMode: 'single',
    ...overrides,
  };
}

function makeView(overrides: Partial<RoomView> = {}): RoomView {
  return {
    code: 'K7M2QX',
    phase: 'lobby',
    hostId: 'p1',
    settings: makeSettings(),
    players: [
      { id: 'p1', name: 'Aya', isHost: true, online: true, cardCount: 0, score: 0 },
      { id: 'p2', name: 'Yacine', isHost: false, online: true, cardCount: 0, score: 0 },
    ],
    you: { id: 'p1', name: 'Aya', isHost: true },
    game: null,
    offlineWaitInMs: null,
    ...overrides,
  };
}

const HAND_CARD: Card = { id: 'c1', kind: 'number', color: 'red', value: 7 };

function basicGameView(overrides: Partial<PlayerGameView> = {}): PlayerGameView {
  return {
    phase: 'playing',
    round: 1,
    dealerId: 'p1',
    currentPlayerId: 'p1',
    direction: 1,
    activeColor: 'red',
    topCard: { id: 'c0', kind: 'number', color: 'red', value: 5 },
    drawPileCount: 40,
    discardCount: 1,
    players: [
      { id: 'p1', name: 'Aya', cardCount: 1, score: 0 },
      { id: 'p2', name: 'Yacine', cardCount: 5, score: 0 },
    ],
    you: {
      id: 'p1',
      hand: [HAND_CARD],
      playableCardIds: ['c1'],
      stackableCardIds: [],
      canDraw: true,
      canPass: false,
      canArmUno: false,
      canCallUnoNow: false,
      canCatchUno: false,
      canAcceptPenalty: false,
      canChallenge: false,
      drawnCardId: null,
    },
    pending: null,
    unoWindow: null,
    jumpInOpen: false,
    roundResult: null,
    ...overrides,
  };
}

function basicPlayingView(overrides: Partial<RoomView> = {}): RoomView {
  return makeView({
    phase: 'playing',
    game: basicGameView(),
    players: [
      { id: 'p1', name: 'Aya', isHost: true, online: true, cardCount: 1, score: 0 },
      { id: 'p2', name: 'Yacine', isHost: false, online: true, cardCount: 5, score: 0 },
    ],
    ...overrides,
  });
}

function roundOverView(
  roundPoints: number,
  winnerId = 'p1',
  matchId?: string,
): RoomView {
  return basicPlayingView({
    ...(matchId !== undefined ? { matchId } : {}),
    phase: 'roundOver',
    game: basicGameView({
      roundResult: {
        round: 1,
        winnerId,
        roundPoints,
        scores: { p1: 0, p2: 0 },
        hands: { p1: [], p2: [] },
      },
    }),
  });
}

function lobbyViewWithBoost(playerId = 'p1'): RoomView {
  const view = makeView();
  return {
    ...view,
    players: view.players.map((player) =>
      player.id === playerId ? { ...player, specialBoost: true } : player,
    ),
  };
}

const EMPTY_INVENTORY = {
  truth: 0,
  dare: 0,
  seer: 0,
  shield: 0,
  boost: 0,
};

function setInventory(
  overrides: Partial<Record<keyof typeof EMPTY_INVENTORY, number>>,
): void {
  useWalletStore.setState({
    inventory: { ...EMPTY_INVENTORY, ...overrides },
  });
}

function openRoom(
  harness: Harness,
  view: RoomView = makeView(),
): FakeSocket {
  harness.store.getState().joinRoom(view.code, view.you.name);
  const socket = harness.lastSocket();
  socket.open();
  socket.emitMessage({ t: 'joined', token: 'tok1', seq: 1, view });
  return socket;
}

describe('session store', () => {
  describe('createRoom', () => {
    it('creates a room, opens the socket and persists the token on joined', () => {
      const h = createHarness({ codes: ['AAAAAA'] });

      h.store.getState().createRoom('Aya');

      let state = h.store.getState();
      expect(state.code).toBe('AAAAAA');
      expect(state.joining).toBe(true);
      expect(state.status).toBe('connecting');
      expect(state.statusSince).toBe(h.now());
      expect(h.sockets).toHaveLength(1);
      const socket = h.lastSocket();
      expect(socket.options.url).toBe(
        roomSocketUrl(getServerUrl(), 'AAAAAA'),
      );
      expect(socket.joinMessage()).toEqual({
        t: 'join',
        create: true,
        name: 'Aya',
        permanentSpecialBoost: false,
      });

      const view = makeView({ code: 'AAAAAA' });
      socket.open();
      socket.emitMessage({ t: 'joined', token: 'tok1', seq: 1, view });

      state = h.store.getState();
      expect(state.view).toEqual(view);
      expect(state.seq).toBe(1);
      expect(state.status).toBe('open');
      expect(state.synced).toBe(true);
      expect(state.statusSince).toBeNull();
      expect(state.joining).toBe(false);
      expect(state.terminal).toBeNull();
      expect(state.notice).toBeNull();
      expect(state.reveal).toBeNull();
      expect(state.eventKey).toBe(1);
      expect(h.saveRecentRoom).toHaveBeenCalledTimes(1);
      expect(h.saveRecentRoom).toHaveBeenCalledWith({
        code: view.code,
        token: 'tok1',
        name: 'Aya',
        savedAt: h.now(),
      });
    });
  });

  describe('createRoom room_exists retries', () => {
    it('retries create with a new code and disposes the previous socket', () => {
      const h = createHarness({ codes: ['AAAAAA', 'BBBBBB'] });
      h.store.getState().createRoom('Aya');
      const first = h.lastSocket();
      first.open();
      first.emitMessage({
        t: 'error',
        code: 'room_exists',
        message: 'Room already exists',
      });

      const state = h.store.getState();
      expect(state.code).toBe('BBBBBB');
      expect(state.joining).toBe(true);
      expect(first.disposed).toBe(1);
      expect(h.sockets).toHaveLength(2);
      const second = h.lastSocket();
      expect(second.options.url).toBe(roomSocketUrl(getServerUrl(), 'BBBBBB'));
      expect(second.joinMessage()).toEqual({
        t: 'join',
        create: true,
        name: 'Aya',
        permanentSpecialBoost: false,
      });

      const view = makeView({ code: 'BBBBBB' });
      second.emitMessage({ t: 'joined', token: 'tok1', seq: 1, view });
      expect(h.saveRecentRoom).toHaveBeenCalledWith({
        code: 'BBBBBB',
        token: 'tok1',
        name: 'Aya',
        savedAt: h.now(),
      });
    });

    it('fails after six consecutive room_exists errors', () => {
      const codes = ['AAAAAA', 'BBBBBB', 'CCCCCC', 'DDDDDD', 'EEEEEE', 'FFFFFF'];
      const h = createHarness({ codes });
      h.store.getState().createRoom('Aya');

      for (let attempt = 0; attempt < 6; attempt += 1) {
        h.lastSocket().emitMessage({
          t: 'error',
          code: 'room_exists',
          message: 'Room already exists',
        });
      }

      expect(h.generateCode).toHaveBeenCalledTimes(6);
      expect(h.sockets).toHaveLength(6);
      for (const socket of h.sockets) {
        expect(socket.disposed).toBe(1);
      }
      const state = h.store.getState();
      expect(state.joining).toBe(false);
      expect(state.view).toBeNull();
      expect(state.code).toBeNull();
      expect(state.status).toBe('closed');
      expect(state.notice).toBe('Room code taken');
      expect(state.terminal).toBeNull();
      expect(state.seq).toBe(0);
      expect(state.events).toEqual([]);
      expect(state.reveal).toBeNull();
    });
  });

  describe('joinRoom', () => {
    it('normalizes the code and joins by name', () => {
      const h = createHarness();

      h.store.getState().joinRoom('k7m2qx', 'Yacine');

      const state = h.store.getState();
      expect(state.code).toBe('K7M2QX');
      expect(state.joining).toBe(true);
      expect(state.status).toBe('connecting');
      expect(h.generateCode).not.toHaveBeenCalled();
      expect(h.sockets).toHaveLength(1);
      const socket = h.lastSocket();
      expect(socket.options.url).toBe(
        roomSocketUrl(getServerUrl(), 'K7M2QX'),
      );
      expect(socket.joinMessage()).toEqual({
        t: 'join',
        name: 'Yacine',
        permanentSpecialBoost: false,
      });
    });

    it('rejects an invalid room code without creating a socket', () => {
      const h = createHarness();

      h.store.getState().joinRoom('K7M2Q0', 'Yacine');

      const state = h.store.getState();
      expect(state.notice).toBe('Room not found');
      expect(state.joining).toBe(false);
      expect(state.code).toBeNull();
      expect(h.sockets).toHaveLength(0);
    });

    it('handles fatal join errors and disposes the socket', () => {
      const h = createHarness();
      h.store.getState().joinRoom('k7m2qx', 'Yacine');
      const socket = h.lastSocket();

      socket.emitMessage({
        t: 'error',
        code: 'room_not_found',
        message: 'No such room',
      });

      expect(socket.disposed).toBe(1);
      const state = h.store.getState();
      expect(state.notice).toBe('Room not found');
      expect(state.joining).toBe(false);
      expect(state.status).toBe('closed');
      expect(state.code).toBeNull();
      expect(state.view).toBeNull();
      expect(state.terminal).toBeNull();
      expect(state.seq).toBe(0);
      expect(state.events).toEqual([]);
      expect(state.reveal).toBeNull();
    });

    it('stores the view and recent room on successful join', () => {
      const h = createHarness();
      h.store.getState().joinRoom('k7m2qx', 'Yacine');
      const socket = h.lastSocket();
      const view = makeView({
        you: { id: 'p2', name: 'Yacine', isHost: false },
      });

      socket.emitMessage({ t: 'joined', token: 'tok2', seq: 1, view });

      const state = h.store.getState();
      expect(state.view).toEqual(view);
      expect(state.seq).toBe(1);
      expect(state.status).toBe('open');
      expect(state.synced).toBe(true);
      expect(state.statusSince).toBeNull();
      expect(state.joining).toBe(false);
      expect(state.code).toBe('K7M2QX');
      expect(h.saveRecentRoom).toHaveBeenCalledWith({
        code: 'K7M2QX',
        token: 'tok2',
        name: 'Yacine',
        savedAt: h.now(),
      });
    });
  });

  describe('rejoinRoom and bad_token fallback', () => {
    it('rejoins with the saved token and falls back to a named join on bad_token', () => {
      const h = createHarness();
      h.store.getState().rejoinRoom('K7M2QX', 'tokOld', 'Aya');
      const first = h.lastSocket();
      expect(first.options.url).toBe(
        roomSocketUrl(getServerUrl(), 'K7M2QX'),
      );
      expect(first.joinMessage()).toEqual({
        t: 'join',
        token: 'tokOld',
        permanentSpecialBoost: false,
      });

      first.open();
      first.emitMessage({
        t: 'error',
        code: 'bad_token',
        message: 'Bad token',
      });

      expect(h.clearRecentRoom).toHaveBeenCalledTimes(1);
      expect(first.disposed).toBe(1);
      expect(h.sockets).toHaveLength(2);
      let state = h.store.getState();
      expect(state.code).toBe('K7M2QX');
      expect(state.joining).toBe(true);
      expect(state.view).toBeNull();
      expect(state.notice).toBeNull();
      expect(state.terminal).toBeNull();
      const second = h.lastSocket();
      expect(second.options.url).toBe(
        roomSocketUrl(getServerUrl(), 'K7M2QX'),
      );
      expect(second.joinMessage()).toEqual({
        t: 'join',
        name: 'Aya',
        permanentSpecialBoost: false,
      });

      const view = makeView({ code: 'K7M2QX' });
      second.emitMessage({ t: 'joined', token: 'tokNew', seq: 1, view });
      state = h.store.getState();
      expect(state.view).toEqual(view);
      expect(h.saveRecentRoom).toHaveBeenCalledWith({
        code: 'K7M2QX',
        token: 'tokNew',
        name: 'Aya',
        savedAt: h.now(),
      });
    });

    it('keeps the existing token and refreshes savedAt when joined omits the token', () => {
      const h = createHarness();
      h.store.getState().rejoinRoom('K7M2QX', 'tokOld', 'Aya');
      const socket = h.lastSocket();

      socket.emitMessage({
        t: 'joined',
        seq: 2,
        view: makeView({ code: 'K7M2QX' }),
      });

      expect(h.saveRecentRoom).toHaveBeenCalledWith({
        code: 'K7M2QX',
        token: 'tokOld',
        name: 'Aya',
        savedAt: h.now(),
      });
      expect(socket.joinMessage()).toEqual({
        t: 'join',
        token: 'tokOld',
        permanentSpecialBoost: false,
      });
    });

    it('rejects an invalid rejoin code without creating a socket', () => {
      const h = createHarness();

      h.store.getState().rejoinRoom('bad', 'tokOld', 'Aya');

      const state = h.store.getState();
      expect(state.notice).toBe('Room not found');
      expect(state.joining).toBe(false);
      expect(h.sockets).toHaveLength(0);
    });
  });

  describe('state frames and challenge reveals', () => {
    it('updates seq, view, events and eventKey on state frames', () => {
      const h = createHarness();
      const socket = openRoom(h);
      const playing = basicPlayingView({ code: 'K7M2QX' });
      const events: PublicEvent[] = [
        { type: 'turnChanged', currentPlayerId: 'p2' },
      ];

      socket.emitMessage({ t: 'state', seq: 2, view: playing, events });

      const state = h.store.getState();
      expect(state.seq).toBe(2);
      expect(state.view).toEqual(playing);
      expect(state.events).toEqual(events);
      expect(state.eventKey).toBe(2);
    });

    it('sets a hand-free verdict reveal when you are the challenger and dismisses it', () => {
      const h = createHarness();
      const socket = openRoom(h);
      const event: PublicEvent = {
        type: 'challengeResolved',
        challengerId: 'p1',
        sourceId: 'p2',
        guilty: true,
        drawn: 4,
      };

      socket.emitMessage({
        t: 'state',
        seq: 2,
        view: basicPlayingView({ code: 'K7M2QX' }),
        events: [event],
      });

      const state = h.store.getState();
      expect(state.reveal).toEqual({
        challengerId: 'p1',
        sourceId: 'p2',
        guilty: true,
        drawn: 4,
      });
      expect(state.reveal).not.toHaveProperty('revealedHand');
      expect(state.toasts).toHaveLength(0);
      expect(state.eventKey).toBe(2);

      h.store.getState().dismissReveal();
      expect(h.store.getState().reveal).toBeNull();
    });

    it('ignores a legacy revealedHand so opponent cards are never shown or stored', () => {
      const h = createHarness();
      const socket = openRoom(h);
      const legacyEvent = {
        type: 'challengeResolved',
        challengerId: 'p1',
        sourceId: 'p2',
        guilty: true,
        drawn: 4,
        revealedHand: [
          { id: 'c10', kind: 'number', color: 'red', value: 3 },
          { id: 'c11', kind: 'wild', color: null, value: null },
        ],
      } as unknown as PublicEvent;

      socket.emitMessage({
        t: 'state',
        seq: 2,
        view: basicPlayingView({ code: 'K7M2QX' }),
        events: [legacyEvent],
      });

      const state = h.store.getState();
      expect(state.reveal).toEqual({
        challengerId: 'p1',
        sourceId: 'p2',
        guilty: true,
        drawn: 4,
      });
      expect(state.reveal).not.toHaveProperty('revealedHand');
      expect(state.toasts).toHaveLength(0);
    });

    it('clears reveal when a state frame leaves the playing phase', () => {
      const h = createHarness();
      const socket = openRoom(h);

      socket.emitMessage({
        t: 'state',
        seq: 2,
        view: basicPlayingView({ code: 'K7M2QX' }),
        events: [
          {
            type: 'challengeResolved',
            challengerId: 'p1',
            sourceId: 'p2',
            guilty: true,
            drawn: 4,
          },
        ],
      });
      expect(h.store.getState().reveal).not.toBeNull();

      socket.emitMessage({
        t: 'state',
        seq: 3,
        view: basicPlayingView({ phase: 'roundOver', code: 'K7M2QX' }),
        events: [],
      });

      expect(h.store.getState().reveal).toBeNull();
    });

    it('pushes a toast when another player challenges your +4', () => {
      const h = createHarness();
      const socket = openRoom(h);
      const event: PublicEvent = {
        type: 'challengeResolved',
        challengerId: 'p2',
        sourceId: 'p1',
        guilty: true,
        drawn: 4,
      };

      socket.emitMessage({
        t: 'state',
        seq: 2,
        view: basicPlayingView({ code: 'K7M2QX' }),
        events: [event],
      });

      const state = h.store.getState();
      expect(state.reveal).toBeNull();
      expect(state.toasts).toHaveLength(1);
      expect(state.toasts[0]?.message).toBe(
        'Challenge succeeded — Aya draws 4',
      );
    });

    it('pushes a toast when another player fails a challenge against you', () => {
      const h = createHarness();
      const socket = openRoom(h);
      const event: PublicEvent = {
        type: 'challengeResolved',
        challengerId: 'p2',
        sourceId: 'p1',
        guilty: false,
        drawn: 6,
      };

      socket.emitMessage({
        t: 'state',
        seq: 2,
        view: basicPlayingView({ code: 'K7M2QX' }),
        events: [event],
      });

      const state = h.store.getState();
      expect(state.reveal).toBeNull();
      expect(state.toasts).toHaveLength(1);
      expect(state.toasts[0]?.message).toBe(
        'Challenge failed — Yacine draws 6',
      );
    });
  });

  describe('in-room errors and toasts', () => {
    it('pushes a toast with the server message and keeps view and seq', () => {
      const h = createHarness();
      const socket = openRoom(h);
      const roomView = h.store.getState().view;

      socket.emitMessage({
        t: 'error',
        code: 'illegal_action',
        message: 'Not your turn',
      });

      let state = h.store.getState();
      expect(state.view).toEqual(roomView);
      expect(state.seq).toBe(1);
      expect(state.toasts).toHaveLength(1);
      expect(state.toasts[0]?.message).toBe('Not your turn');

      socket.emitMessage({
        t: 'error',
        code: 'not_host',
        message: '',
      });
      state = h.store.getState();
      expect(state.toasts).toHaveLength(2);
      expect(state.toasts[1]?.message).toBe(joinErrorCopy('not_host'));
    });

    it('adds and dismisses toasts with unique ids', () => {
      const h = createHarness();
      h.store.getState().toast('x');
      h.store.getState().toast('y');
      let state = h.store.getState();
      expect(state.toasts.map((item) => item.message)).toEqual(['x', 'y']);
      const ids = state.toasts.map((item) => item.id);
      expect(new Set(ids).size).toBe(2);

      const firstId = state.toasts[0]?.id;
      if (firstId === undefined) {
        throw new Error('Expected a toast id');
      }
      h.store.getState().dismissToast(firstId);
      state = h.store.getState();
      expect(state.toasts).toHaveLength(1);
      expect(state.toasts[0]?.message).toBe('y');
    });
  });

  describe('closed frames', () => {
    const reasons: ClosedReason[] = [
      'removed',
      'host_closed',
      'expired',
      'replaced',
      'left',
    ];

    it.each(reasons)(
      'clears room state and sets terminal for reason %s',
      (reason) => {
        const h = createHarness();
        const socket = openRoom(h);
        socket.emitMessage({
          t: 'state',
          seq: 2,
          view: basicPlayingView({ code: 'K7M2QX' }),
          events: [
            {
              type: 'challengeResolved',
              challengerId: 'p1',
              sourceId: 'p2',
              guilty: true,
              drawn: 4,
            },
          ],
        });
        expect(h.store.getState().reveal).not.toBeNull();

        socket.emitMessage({ t: 'closed', reason });

        const state = h.store.getState();
        expect(state.terminal).toBe(reason);
        expect(state.view).toBeNull();
        expect(state.code).toBeNull();
        expect(state.seq).toBe(0);
        expect(state.events).toEqual([]);
        expect(state.reveal).toBeNull();
        expect(state.joining).toBe(false);
        expect(socket.disposed).toBe(1);
        expect(state.status).toBe('closed');
        expect(state.notice).toBe(closedReasonCopy(reason));
        if (reason === 'left') {
          expect(state.notice).toBeNull();
        }
      },
    );
  });

  describe('forfeit and wallet report commands', () => {
    it('sends exact forfeit and wallet frames and returns true when open and synced', () => {
      const h = createHarness();
      const socket = openRoom(h);

      expect(h.store.getState().forfeit()).toBe(true);
      expect(h.store.getState().reportWallet(120, true)).toBe(true);
      expect(h.store.getState().reportWallet(0, false)).toBe(true);

      expect(socket.sent).toEqual([
        { t: 'forfeit' },
        { t: 'wallet', points: 120, permanentSpecialBoost: true },
        { t: 'wallet', points: 0, permanentSpecialBoost: false },
      ]);
    });

    it('returns false and sends nothing without an open synced socket', () => {
      const h = createHarness();

      expect(h.store.getState().forfeit()).toBe(false);
      expect(h.store.getState().reportWallet(50, false)).toBe(false);

      h.store.getState().joinRoom('K7M2QX', 'Aya');
      const socket = h.lastSocket();
      expect(h.store.getState().forfeit()).toBe(false);
      expect(h.store.getState().reportWallet(50, false)).toBe(false);

      socket.open();
      expect(h.store.getState().forfeit()).toBe(false);
      expect(h.store.getState().reportWallet(50, false)).toBe(false);
      expect(socket.sent).toEqual([]);

      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 1,
        view: makeView(),
      });
      expect(h.store.getState().forfeit()).toBe(true);
      expect(h.store.getState().reportWallet(50, false)).toBe(true);

      socket.emitStatus('reconnecting');
      expect(h.store.getState().forfeit()).toBe(false);
      expect(h.store.getState().reportWallet(60, false)).toBe(false);
      expect(socket.sent).toEqual([
        { t: 'forfeit' },
        { t: 'wallet', points: 50, permanentSpecialBoost: false },
      ]);

      h.store.getState().leaveRoom();
      expect(h.store.getState().forfeit()).toBe(false);
      expect(h.store.getState().reportWallet(70, false)).toBe(false);
    });
  });

  describe('closed forfeit reason', () => {
    it('sets terminal forfeited, clears the view, and shows the forfeit notice', () => {
      const h = createHarness();
      const socket = openRoom(h);
      socket.emitMessage({
        t: 'state',
        seq: 2,
        view: basicPlayingView(),
        events: [],
      });

      socket.emitMessage({ t: 'closed', reason: 'forfeited' });

      const state = h.store.getState();
      expect(state.terminal).toBe('forfeited');
      expect(state.view).toBeNull();
      expect(state.code).toBeNull();
      expect(state.status).toBe('closed');
      expect(state.synced).toBe(false);
      expect(state.notice).toBe('You forfeited the match');
      expect(socket.disposed).toBe(1);
    });
  });

  describe('updateSettings rules memory', () => {
    beforeEach(async () => {
      jest.restoreAllMocks();
      await AsyncStorage.clear();
      jest.clearAllMocks();
      useRulesStore.setState({ lastRules: null, hydrated: false });
    });

    afterEach(() => {
      useRulesStore.setState({ lastRules: null, hydrated: false });
    });

    it('merges a host lobby patch into a full RulesConfig and saves it', () => {
      const h = createHarness();
      const socket = openRoom(
        h,
        makeView({
          settings: makeSettings({ jumpIn: true, callUno: false }),
        }),
      );

      h.store.getState().updateSettings({
        stackDraw2: true,
        matchMode: 'to500',
      });

      expect(socket.sent).toEqual([
        {
          t: 'updateSettings',
          patch: { stackDraw2: true, matchMode: 'to500' },
        },
      ]);
      expect(useRulesStore.getState().lastRules).toEqual(
        makeSettings({
          jumpIn: true,
          callUno: false,
          stackDraw2: true,
          matchMode: 'to500',
        }),
      );
    });

    it('does not save rules for a non-host player but still sends the command', () => {
      const h = createHarness();
      const socket = openRoom(
        h,
        makeView({ you: { id: 'p2', name: 'Yacine', isHost: false } }),
      );

      h.store.getState().updateSettings({ stackDraw2: true });

      expect(socket.sent).toEqual([
        { t: 'updateSettings', patch: { stackDraw2: true } },
      ]);
      expect(useRulesStore.getState().lastRules).toBeNull();
    });

    it('does not save rules outside the lobby even for the host', () => {
      const h = createHarness();
      const socket = openRoom(h, basicPlayingView());

      h.store.getState().updateSettings({ stackDraw2: true });

      expect(socket.sent).toEqual([
        { t: 'updateSettings', patch: { stackDraw2: true } },
      ]);
      expect(useRulesStore.getState().lastRules).toBeNull();
    });

    it('does not save rules without a view', () => {
      const h = createHarness();

      h.store.getState().updateSettings({ stackDraw2: true });

      expect(useRulesStore.getState().lastRules).toBeNull();
    });
  });

  describe('createRoom rules auto-apply', () => {
    const customRules = makeSettings({
      stackDraw2: true,
      stackDraw4: true,
      matchMode: 'to500',
    });

    beforeEach(async () => {
      jest.restoreAllMocks();
      await AsyncStorage.clear();
      jest.clearAllMocks();
      useRulesStore.setState({ lastRules: null, hydrated: false });
    });

    afterEach(() => {
      useRulesStore.setState({ lastRules: null, hydrated: false });
    });

    it('sends updateSettings once after joined when rules differ, without saving', () => {
      const h = createHarness({ codes: ['AAAAAA'] });
      h.store.getState().createRoom('Aya', customRules);
      const socket = h.lastSocket();
      socket.open();
      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 1,
        view: makeView({ code: 'AAAAAA' }),
      });

      expect(socket.sent).toEqual([
        { t: 'updateSettings', patch: customRules },
      ]);
      expect(useRulesStore.getState().lastRules).toBeNull();

      socket.emitMessage({
        t: 'state',
        seq: 2,
        view: makeView({ code: 'AAAAAA', settings: customRules }),
        events: [],
      });
      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 3,
        view: makeView({ code: 'AAAAAA', settings: customRules }),
      });

      expect(socket.sent).toEqual([
        { t: 'updateSettings', patch: customRules },
      ]);
    });

    it('does not send when the create rules equal the view settings', () => {
      const h = createHarness({ codes: ['AAAAAA'] });
      h.store.getState().createRoom('Aya', customRules);
      const socket = h.lastSocket();
      socket.open();
      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 1,
        view: makeView({ code: 'AAAAAA', settings: customRules }),
      });

      expect(socket.sent).toEqual([]);
    });

    it('does not send when createRoom is called without rules', () => {
      const h = createHarness({ codes: ['AAAAAA'] });
      h.store.getState().createRoom('Aya');
      const socket = h.lastSocket();
      socket.open();
      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 1,
        view: makeView({ code: 'AAAAAA' }),
      });

      expect(socket.sent).toEqual([]);
    });

    it('never auto-sends or saves for joinRoom and rejoinRoom', () => {
      useRulesStore.setState({ lastRules: customRules, hydrated: true });
      const h = createHarness();
      const socket = openRoom(h, makeView());
      expect(socket.sent).toEqual([]);
      expect(useRulesStore.getState().lastRules).toEqual(customRules);

      const rejoin = createHarness();
      rejoin.store.getState().rejoinRoom('K7M2QX', 'tok1', 'Aya');
      const rejoinSocket = rejoin.lastSocket();
      rejoinSocket.open();
      rejoinSocket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 1,
        view: makeView(),
      });
      expect(rejoinSocket.sent).toEqual([]);
      expect(useRulesStore.getState().lastRules).toEqual(customRules);
    });

    it('never auto-sends on rematch', () => {
      useRulesStore.setState({ lastRules: customRules, hydrated: true });
      const h = createHarness();
      const socket = openRoom(h, basicPlayingView({ phase: 'matchOver' }));

      h.store.getState().rematch();

      expect(socket.sent).toEqual([
        { t: 'wallet', points: 0, permanentSpecialBoost: false },
        { t: 'rematch' },
      ]);
      expect(useRulesStore.getState().lastRules).toEqual(customRules);
    });

    it('clears pending create rules on reset and leave before joined', () => {
      const h = createHarness({ codes: ['AAAAAA', 'BBBBBB'] });
      h.store.getState().createRoom('Aya', customRules);
      h.store.getState().reset();
      h.store.getState().joinRoom('K7M2QX', 'Aya');
      let socket = h.lastSocket();
      socket.open();
      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 1,
        view: makeView(),
      });
      expect(socket.sent).toEqual([]);

      h.store.getState().createRoom('Aya', customRules);
      socket = h.lastSocket();
      h.store.getState().leaveRoom();
      h.store.getState().joinRoom('K7M2QX', 'Aya');
      socket = h.lastSocket();
      socket.open();
      socket.emitMessage({
        t: 'joined',
        token: 'tok2',
        seq: 1,
        view: makeView(),
      });
      expect(socket.sent).toEqual([]);
    });
  });

  describe('leaveRoom and closeRoom', () => {
    it('sends leaveRoom, disposes the socket and sets terminal left', () => {
      const h = createHarness();
      const socket = openRoom(h);

      h.store.getState().leaveRoom();

      expect(socket.sent).toEqual([{ t: 'leaveRoom' }]);
      expect(socket.disposed).toBe(1);
      const state = h.store.getState();
      expect(state.terminal).toBe('left');
      expect(state.view).toBeNull();
      expect(state.code).toBeNull();
      expect(state.seq).toBe(0);
      expect(state.events).toEqual([]);
      expect(state.reveal).toBeNull();
      expect(state.notice).toBeNull();
      expect(state.joining).toBe(false);
      expect(state.status).toBe('closed');
    });

    it('does not send leaveRoom when the socket is not open', () => {
      const h = createHarness();
      h.store.getState().joinRoom('K7M2QX', 'Aya');
      const socket = h.lastSocket();

      h.store.getState().leaveRoom();

      expect(socket.sent).toEqual([]);
      expect(socket.disposed).toBe(1);
      expect(h.store.getState().terminal).toBe('left');
    });

    it('sends closeRoom and waits for the server closed frame', () => {
      const h = createHarness();
      const socket = openRoom(h);

      h.store.getState().closeRoom();

      expect(socket.sent).toEqual([{ t: 'closeRoom' }]);
      expect(socket.disposed).toBe(0);
      expect(socket.closed).toBe(0);
      let state = h.store.getState();
      expect(state.terminal).toBeNull();
      expect(state.status).toBe('open');

      socket.emitMessage({ t: 'closed', reason: 'host_closed' });
      state = h.store.getState();
      expect(state.terminal).toBe('host_closed');
      expect(socket.disposed).toBe(1);
    });
  });

  describe('room commands', () => {
    it('sends exact client messages when the socket is open', () => {
      const h = createHarness();
      const socket = openRoom(h);
      const state = h.store.getState();

      state.sync();
      state.updateSettings({ stackDraw2: true });
      state.startGame();
      state.rematch();
      state.backToLobby();
      state.removePlayer('p2');
      state.sendAction({ type: 'drawCard' });

      expect(socket.sent).toEqual([
        { t: 'sync' },
        { t: 'updateSettings', patch: { stackDraw2: true } },
        { t: 'wallet', points: 0, permanentSpecialBoost: false },
        { t: 'startGame' },
        { t: 'wallet', points: 0, permanentSpecialBoost: false },
        { t: 'rematch' },
        { t: 'backToLobby' },
        { t: 'removePlayer', playerId: 'p2' },
        { t: 'action', action: { type: 'drawCard' } },
      ]);
    });

    it('sends nothing and does not throw when the socket is not open', () => {
      const h = createHarness();

      const runAllCommands = (): void => {
        const state = h.store.getState();
        state.sync();
        state.updateSettings({ stackDraw2: true });
        state.startGame();
        state.rematch();
        state.backToLobby();
        state.removePlayer('p2');
        state.sendAction({ type: 'drawCard' });
        state.closeRoom();
      };

      expect(runAllCommands).not.toThrow();

      h.store.getState().joinRoom('K7M2QX', 'Aya');
      const socket = h.lastSocket();
      expect(runAllCommands).not.toThrow();
      expect(socket.sent).toEqual([]);

      socket.open();
      expect(h.store.getState().synced).toBe(false);
      expect(runAllCommands).not.toThrow();
      expect(socket.sent).toEqual([]);

      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 1,
        view: makeView(),
      });
      expect(h.store.getState().synced).toBe(true);
      h.store.getState().sync();
      expect(socket.sent).toEqual([{ t: 'sync' }]);

      socket.emitStatus('reconnecting');
      expect(h.store.getState().synced).toBe(false);
      expect(runAllCommands).not.toThrow();
      expect(socket.sent).toEqual([{ t: 'sync' }]);
    });

    it('sends exact useItem and respondItem messages and returns true when open and synced', () => {
      const h = createHarness();
      const socket = openRoom(h);
      const state = h.store.getState();

      expect(state.useItem('dare', 'p2', 'Do a dance')).toBe(true);
      expect(state.respondItem('pi-1', false)).toBe(true);
      expect(state.respondItem('pi-2', true)).toBe(true);

      expect(socket.sent).toEqual([
        { t: 'useItem', itemId: 'dare', targetId: 'p2', prompt: 'Do a dance' },
        { t: 'respondItem', pendingItemId: 'pi-1', done: false },
        { t: 'respondItem', pendingItemId: 'pi-2', done: true },
      ]);
    });

    it('returns false and sends nothing for item commands when not open and synced', () => {
      const h = createHarness();

      expect(h.store.getState().useItem('truth', 'p2', 'Question?')).toBe(false);
      expect(h.store.getState().respondItem('pi-1', true)).toBe(false);
      expect(h.sockets).toHaveLength(0);

      h.store.getState().joinRoom('K7M2QX', 'Aya');
      const socket = h.lastSocket();
      expect(h.store.getState().useItem('truth', 'p2', 'Question?')).toBe(false);
      expect(h.store.getState().respondItem('pi-1', true)).toBe(false);

      socket.open();
      expect(h.store.getState().useItem('truth', 'p2', 'Question?')).toBe(false);
      expect(h.store.getState().respondItem('pi-1', true)).toBe(false);
      expect(socket.sent).toEqual([]);

      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 1,
        view: makeView(),
      });
      socket.emitStatus('reconnecting');
      expect(h.store.getState().useItem('truth', 'p2', 'Question?')).toBe(false);
      expect(h.store.getState().respondItem('pi-1', true)).toBe(false);
      socket.emitStatus('open');
      expect(h.store.getState().useItem('truth', 'p2', 'Question?')).toBe(false);
      expect(h.store.getState().respondItem('pi-1', true)).toBe(false);
      expect(socket.sent).toEqual([]);

      h.store.getState().leaveRoom();
      expect(h.store.getState().useItem('truth', 'p2', 'Question?')).toBe(false);
      expect(h.store.getState().respondItem('pi-1', true)).toBe(false);
    });
  });

  describe('reconnect join-handshake errors', () => {
    it('treats bad_token on reconnect with an existing view as removed', () => {
      const h = createHarness();
      const socket = openRoom(h);
      socket.emitStatus('reconnecting');
      socket.emitMessage({
        t: 'error',
        code: 'bad_token',
        message: 'Invalid token',
      });

      expect(socket.disposed).toBe(1);
      expect(h.clearRecentRoom).toHaveBeenCalledTimes(1);
      const state = h.store.getState();
      expect(state.terminal).toBe('removed');
      expect(state.notice).toBe(closedReasonCopy('removed'));
      expect(state.view).toBeNull();
      expect(state.code).toBeNull();
      expect(state.seq).toBe(0);
      expect(state.events).toEqual([]);
      expect(state.reveal).toBeNull();
      expect(state.joining).toBe(false);
      expect(state.status).toBe('closed');
      expect(state.synced).toBe(false);
      expect(state.toasts).toEqual([]);
    });

    it('treats room_not_found on reconnect with an existing view as expired', () => {
      const h = createHarness();
      const socket = openRoom(h);
      socket.emitStatus('reconnecting');
      socket.emitMessage({
        t: 'error',
        code: 'room_not_found',
        message: 'No such room',
      });

      expect(socket.disposed).toBe(1);
      expect(h.clearRecentRoom).toHaveBeenCalledTimes(1);
      const state = h.store.getState();
      expect(state.terminal).toBe('expired');
      expect(state.notice).toBe('This room has ended');
      expect(state.view).toBeNull();
      expect(state.code).toBeNull();
      expect(state.seq).toBe(0);
      expect(state.events).toEqual([]);
      expect(state.reveal).toBeNull();
      expect(state.joining).toBe(false);
      expect(state.status).toBe('closed');
      expect(state.synced).toBe(false);
    });

    it('treats any other handshake error on reconnect as expired with join copy', () => {
      const h = createHarness();
      const socket = openRoom(h);
      socket.emitStatus('reconnecting');
      socket.emitMessage({
        t: 'error',
        code: 'room_full',
        message: 'Room full',
      });

      expect(socket.disposed).toBe(1);
      expect(h.clearRecentRoom).not.toHaveBeenCalled();
      const state = h.store.getState();
      expect(state.terminal).toBe('expired');
      expect(state.notice).toBe(joinErrorCopy('room_full'));
      expect(state.view).toBeNull();
      expect(state.code).toBeNull();
      expect(state.status).toBe('closed');
      expect(state.synced).toBe(false);
      expect(state.toasts).toEqual([]);
    });
  });

  describe('join timeout', () => {
    it('times out an initial create after 10 seconds and disposes the socket', () => {
      jest.useFakeTimers();
      try {
        const h = createHarness();
        h.store.getState().createRoom('Aya');
        const socket = h.lastSocket();

        jest.advanceTimersByTime(JOIN_TIMEOUT_MS - 1);
        expect(h.store.getState().joining).toBe(true);
        expect(socket.disposed).toBe(0);

        jest.advanceTimersByTime(1);
        expect(socket.disposed).toBe(1);
        const state = h.store.getState();
        expect(state.notice).toBe('Could not reach the server');
        expect(state.joining).toBe(false);
        expect(state.status).toBe('closed');
        expect(state.synced).toBe(false);
        expect(state.code).toBeNull();
        expect(state.view).toBeNull();
        expect(state.terminal).toBeNull();
        expect(state.seq).toBe(0);
        expect(state.events).toEqual([]);
        expect(state.reveal).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    });

    it('clears the timeout when joined arrives before the deadline', () => {
      jest.useFakeTimers();
      try {
        const h = createHarness();
        h.store.getState().createRoom('Aya');
        const socket = h.lastSocket();
        socket.open();
        const view = makeView();
        socket.emitMessage({ t: 'joined', token: 'tok1', seq: 1, view });

        jest.advanceTimersByTime(JOIN_TIMEOUT_MS + 5_000);

        expect(socket.disposed).toBe(0);
        expect(h.store.getState().view).toEqual(view);
        expect(h.store.getState().synced).toBe(true);
        expect(h.store.getState().notice).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    });

    it('re-arms the timeout on room_exists retry', () => {
      jest.useFakeTimers();
      try {
        const h = createHarness({ codes: ['AAAAAA', 'BBBBBB'] });
        h.store.getState().createRoom('Aya');
        const first = h.lastSocket();
        jest.advanceTimersByTime(9_000);
        first.emitMessage({
          t: 'error',
          code: 'room_exists',
          message: 'Room already exists',
        });
        const second = h.lastSocket();
        expect(first.disposed).toBe(1);
        expect(second).not.toBe(first);

        jest.advanceTimersByTime(9_000);
        expect(second.disposed).toBe(0);
        expect(h.store.getState().joining).toBe(true);

        jest.advanceTimersByTime(1_000);
        expect(second.disposed).toBe(1);
        expect(h.store.getState().notice).toBe('Could not reach the server');
      } finally {
        jest.useRealTimers();
      }
    });

    it('clears the timeout on reset', () => {
      jest.useFakeTimers();
      try {
        const h = createHarness();
        h.store.getState().createRoom('Aya');
        h.store.getState().reset();
        jest.advanceTimersByTime(JOIN_TIMEOUT_MS + 1_000);
        const state = h.store.getState();
        expect(state.status).toBe('idle');
        expect(state.notice).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('socket status, foreground and reconnect', () => {
    it('keeps synced false across statuses until joined and on disconnect', () => {
      const h = createHarness();
      h.store.getState().joinRoom('K7M2QX', 'Aya');
      const socket = h.lastSocket();
      expect(h.store.getState().synced).toBe(false);

      socket.open();
      expect(h.store.getState().synced).toBe(false);
      socket.emitStatus('reconnecting');
      expect(h.store.getState().synced).toBe(false);
      socket.emitStatus('connecting');
      expect(h.store.getState().synced).toBe(false);
      socket.open();
      expect(h.store.getState().synced).toBe(false);
      h.store.getState().sync();
      expect(socket.sent).toEqual([]);

      const view = makeView();
      socket.emitMessage({ t: 'joined', token: 'tok1', seq: 1, view });
      expect(h.store.getState().synced).toBe(true);
      h.store.getState().sync();
      expect(socket.sent).toEqual([{ t: 'sync' }]);

      socket.emitStatus('reconnecting');
      expect(h.store.getState().synced).toBe(false);
      socket.emitStatus('connecting');
      expect(h.store.getState().synced).toBe(false);
      socket.open();
      expect(h.store.getState().synced).toBe(false);
      h.store.getState().sync();
      expect(socket.sent).toEqual([{ t: 'sync' }]);

      socket.emitMessage({ t: 'joined', seq: 2, view });
      expect(h.store.getState().synced).toBe(true);
      h.store.getState().sync();
      expect(socket.sent).toEqual([{ t: 'sync' }, { t: 'sync' }]);
    });

    it('tracks statusSince across reconnect sequences', () => {
      const h = createHarness();
      h.setNow(1_000);
      h.store.getState().joinRoom('K7M2QX', 'Aya');
      const socket = h.lastSocket();
      let state = h.store.getState();
      expect(state.status).toBe('connecting');
      expect(state.statusSince).toBe(1_000);

      socket.open();
      state = h.store.getState();
      expect(state.status).toBe('open');
      expect(state.statusSince).toBeNull();

      h.setNow(2_000);
      socket.emitStatus('reconnecting');
      state = h.store.getState();
      expect(state.status).toBe('reconnecting');
      expect(state.statusSince).toBe(2_000);

      h.setNow(2_500);
      socket.emitStatus('connecting');
      state = h.store.getState();
      expect(state.status).toBe('connecting');
      expect(state.statusSince).toBe(2_000);

      h.setNow(3_000);
      socket.open();
      state = h.store.getState();
      expect(state.status).toBe('open');
      expect(state.statusSince).toBeNull();

      h.setNow(4_000);
      socket.emitStatus('reconnecting');
      expect(h.store.getState().statusSince).toBe(4_000);

      h.setNow(4_500);
      socket.emitStatus('closed');
      state = h.store.getState();
      expect(state.status).toBe('closed');
      expect(state.statusSince).toBe(4_000);
    });

    it('forwards foreground changes to the socket', () => {
      const h = createHarness();
      h.store.getState().joinRoom('K7M2QX', 'Aya');
      const socket = h.lastSocket();

      h.store.getState().setForeground(false);
      h.store.getState().setForeground(true);

      expect(socket.foregroundCalls).toEqual([false, true]);
    });

    it('replaces view, seq and clears reveal when joined arrives on reconnect', () => {
      const h = createHarness();
      const socket = openRoom(h);
      socket.emitMessage({
        t: 'state',
        seq: 2,
        view: basicPlayingView({ code: 'K7M2QX' }),
        events: [
          {
            type: 'challengeResolved',
            challengerId: 'p1',
            sourceId: 'p2',
            guilty: true,
            drawn: 4,
          },
        ],
      });
      expect(h.store.getState().reveal).not.toBeNull();

      const nextView = makeView({ code: 'K7M2QX' });
      socket.emitMessage({ t: 'joined', seq: 5, view: nextView });

      const state = h.store.getState();
      expect(state.view).toEqual(nextView);
      expect(state.seq).toBe(5);
      expect(state.reveal).toBeNull();
      expect(state.events).toEqual([]);
      expect(state.status).toBe('open');
      expect(state.statusSince).toBeNull();
      expect(state.joining).toBe(false);
      expect(state.eventKey).toBe(3);
    });

    it('ignores messages and status from a replaced socket', () => {
      const h = createHarness({ codes: ['AAAAAA', 'BBBBBB'] });
      h.store.getState().createRoom('Aya');
      const first = h.lastSocket();
      first.emitMessage({
        t: 'error',
        code: 'room_exists',
        message: 'Room already exists',
      });
      const second = h.lastSocket();
      second.open();

      first.emitStatus('closed');
      first.emitMessage({
        t: 'error',
        code: 'room_not_found',
        message: 'Late error',
      });

      const state = h.store.getState();
      expect(state.status).toBe('open');
      expect(state.code).toBe('BBBBBB');
      expect(state.notice).toBeNull();
      expect(state.joining).toBe(true);
    });
  });

  describe('wallet sync', () => {
    beforeEach(async () => {
      jest.restoreAllMocks();
      await AsyncStorage.clear();
      jest.clearAllMocks();
      useWalletStore.getState().reset();
    });

    afterEach(() => {
      useWalletStore.getState().reset();
    });

    it('credits a self-won round once across repeated state frames', () => {
      const h = createHarness();
      const socket = openRoom(h);

      socket.emitMessage({
        t: 'state',
        seq: 2,
        view: roundOverView(40),
        events: [],
      });

      expect(useWalletStore.getState()).toMatchObject({
        points: 40,
        creditedRounds: ['K7M2QX:1'],
      });

      socket.emitMessage({
        t: 'state',
        seq: 3,
        view: roundOverView(40),
        events: [],
      });

      expect(useWalletStore.getState()).toMatchObject({
        points: 40,
        creditedRounds: ['K7M2QX:1'],
      });
      expect(h.store.getState().toasts).toHaveLength(0);
    });

    it('credits a rematch win in the same room once and ignores replays', () => {
      const h = createHarness();
      const socket = openRoom(h);

      socket.emitMessage({
        t: 'state',
        seq: 2,
        view: roundOverView(40, 'p1', 'match-1'),
        events: [],
      });
      expect(useWalletStore.getState()).toMatchObject({
        points: 40,
        creditedRounds: ['K7M2QX:match-1:1'],
      });

      socket.emitMessage({
        t: 'state',
        seq: 3,
        view: roundOverView(25, 'p1', 'match-2'),
        events: [],
      });
      expect(useWalletStore.getState()).toMatchObject({
        points: 65,
        creditedRounds: ['K7M2QX:match-1:1', 'K7M2QX:match-2:1'],
      });

      socket.emitMessage({
        t: 'state',
        seq: 4,
        view: roundOverView(25, 'p1', 'match-2'),
        events: [],
      });
      expect(useWalletStore.getState()).toMatchObject({
        points: 65,
        creditedRounds: ['K7M2QX:match-1:1', 'K7M2QX:match-2:1'],
      });
      expect(h.store.getState().toasts).toHaveLength(0);
    });

    it('does not credit a round won by another player', () => {
      const h = createHarness();
      const socket = openRoom(h);

      socket.emitMessage({
        t: 'state',
        seq: 2,
        view: roundOverView(40, 'p2'),
        events: [],
      });

      expect(useWalletStore.getState()).toMatchObject({
        points: 0,
        creditedRounds: [],
      });
      expect(h.store.getState().toasts).toHaveLength(0);
    });

    it('applies a self penalty once and pushes the exact toast once', () => {
      const h = createHarness();
      const socket = openRoom(h);
      useWalletStore.setState({ points: 150 });
      const view = basicPlayingView({
        walletPenalties: [{ id: 'pen-1', playerId: 'p1', points: -100 }],
      });

      socket.emitMessage({ t: 'state', seq: 2, view, events: [] });

      let state = h.store.getState();
      expect(useWalletStore.getState()).toMatchObject({
        points: 50,
        appliedPenaltyIds: ['pen-1'],
      });
      expect(state.toasts.map((item) => item.message)).toEqual([
        '−100 points — you start the next round with extra cards',
      ]);

      socket.emitMessage({ t: 'state', seq: 3, view, events: [] });

      state = h.store.getState();
      expect(useWalletStore.getState()).toMatchObject({
        points: 50,
        appliedPenaltyIds: ['pen-1'],
      });
      expect(state.toasts).toHaveLength(1);
    });

    it('applies existing self penalties on joined', () => {
      const h = createHarness();
      h.store.getState().joinRoom('K7M2QX', 'Aya');
      const socket = h.lastSocket();
      const view = makeView({
        walletPenalties: [{ id: 'pen-join', playerId: 'p1', points: -100 }],
      });

      socket.emitMessage({ t: 'joined', token: 'tok1', seq: 1, view });

      expect(useWalletStore.getState()).toMatchObject({
        points: 0,
        appliedPenaltyIds: ['pen-join'],
      });
      expect(h.store.getState().toasts.map((item) => item.message)).toEqual([
        '−100 points — you start the next round with extra cards',
      ]);
    });

    it('ignores penalties addressed to other players', () => {
      const h = createHarness();
      const socket = openRoom(h);
      const view = basicPlayingView({
        walletPenalties: [{ id: 'pen-other', playerId: 'p2', points: -100 }],
      });

      socket.emitMessage({ t: 'state', seq: 2, view, events: [] });

      expect(useWalletStore.getState()).toMatchObject({
        points: 0,
        appliedPenaltyIds: [],
      });
      expect(h.store.getState().toasts).toHaveLength(0);
    });

    it('uses the injected wallet sync instead of crediting or penalizing the local wallet', () => {
      const h = createHarness({ walletSync: () => 0 });
      const socket = openRoom(h);
      socket.emitMessage({
        t: 'state',
        seq: 2,
        view: roundOverView(40),
        events: [],
      });
      socket.emitMessage({
        t: 'state',
        seq: 3,
        view: basicPlayingView({
          walletPenalties: [{ id: 'pen-1', playerId: 'p1', points: -100 }],
        }),
        events: [],
      });
      expect(useWalletStore.getState()).toMatchObject({
        points: 0,
        inventory: { truth: 0, dare: 0 },
        creditedRounds: [],
        appliedPenaltyIds: [],
      });
      expect(h.store.getState().toasts).toHaveLength(0);
    });

    it('applies self wallet awards on state frames without a toast', () => {
      const h = createHarness();
      const socket = openRoom(h);
      const view = basicPlayingView({
        walletAwards: [{ id: 'aw-1', playerId: 'p1', points: 150 }],
      });

      socket.emitMessage({ t: 'state', seq: 2, view, events: [] });

      expect(useWalletStore.getState()).toMatchObject({
        points: 150,
        creditedRounds: ['award:aw-1'],
      });
      expect(h.store.getState().toasts).toHaveLength(0);

      socket.emitMessage({ t: 'state', seq: 3, view, events: [] });

      expect(useWalletStore.getState()).toMatchObject({
        points: 150,
        creditedRounds: ['award:aw-1'],
      });
      expect(h.store.getState().toasts).toHaveLength(0);
    });
  });

  describe('emotes', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    it('shows an incoming emote and removes it after 2,500 ms', () => {
      const h = createHarness();
      const socket = openRoom(h);

      socket.emitMessage({
        t: 'emote',
        playerId: 'p2',
        emoteId: 'laugh',
      });

      let state = h.store.getState();
      expect(state.emotes).toHaveLength(1);
      expect(state.emotes[0]).toMatchObject({
        playerId: 'p2',
        emoteId: 'laugh',
      });
      expect(typeof state.emotes[0]?.id).toBe('number');

      jest.advanceTimersByTime(EMOTE_VISIBLE_MS - 1);
      expect(h.store.getState().emotes).toHaveLength(1);

      jest.advanceTimersByTime(1);
      state = h.store.getState();
      expect(state.emotes).toEqual([]);
    });

    it('replaces a player emote and resets its timer with a new local id', () => {
      const h = createHarness();
      const socket = openRoom(h);

      socket.emitMessage({ t: 'emote', playerId: 'p2', emoteId: 'laugh' });
      const firstId = h.store.getState().emotes[0]?.id;
      jest.advanceTimersByTime(1_000);

      socket.emitMessage({ t: 'emote', playerId: 'p2', emoteId: 'cry' });
      let emotes = h.store.getState().emotes;
      expect(emotes).toHaveLength(1);
      expect(emotes[0]?.emoteId).toBe('cry');
      expect(emotes[0]?.id).not.toBe(firstId);

      // The original 2,500 ms deadline passes; the replaced emote stays.
      jest.advanceTimersByTime(EMOTE_VISIBLE_MS - 1_000);
      expect(h.store.getState().emotes).toHaveLength(1);
      expect(h.store.getState().emotes[0]?.emoteId).toBe('cry');

      jest.advanceTimersByTime(999);
      expect(h.store.getState().emotes).toHaveLength(1);

      jest.advanceTimersByTime(1);
      expect(h.store.getState().emotes).toEqual([]);
    });

    it('gives a same-emote replacement a new local id and restarts its timer', () => {
      const h = createHarness();
      const socket = openRoom(h);

      socket.emitMessage({ t: 'emote', playerId: 'p2', emoteId: 'laugh' });
      const firstId = h.store.getState().emotes[0]?.id;
      jest.advanceTimersByTime(1_500);

      socket.emitMessage({ t: 'emote', playerId: 'p2', emoteId: 'laugh' });
      const emotes = h.store.getState().emotes;
      expect(emotes).toHaveLength(1);
      expect(emotes[0]?.emoteId).toBe('laugh');
      expect(emotes[0]?.id).not.toBe(firstId);

      jest.advanceTimersByTime(EMOTE_VISIBLE_MS - 1_500);
      expect(h.store.getState().emotes).toHaveLength(1);
      jest.advanceTimersByTime(1_499);
      expect(h.store.getState().emotes).toHaveLength(1);
      jest.advanceTimersByTime(1);
      expect(h.store.getState().emotes).toEqual([]);
    });

    it('keeps emotes from different players active independently', () => {
      const h = createHarness();
      const socket = openRoom(h);

      socket.emitMessage({ t: 'emote', playerId: 'p2', emoteId: 'laugh' });
      jest.advanceTimersByTime(1_000);
      socket.emitMessage({ t: 'emote', playerId: 'p3', emoteId: 'clap' });

      let emotes = h.store.getState().emotes;
      expect(emotes.map((emote) => emote.playerId)).toEqual(['p2', 'p3']);
      expect(emotes.map((emote) => emote.emoteId)).toEqual(['laugh', 'clap']);
      expect(emotes[0]?.id).not.toBe(emotes[1]?.id);

      jest.advanceTimersByTime(EMOTE_VISIBLE_MS - 1_000);
      emotes = h.store.getState().emotes;
      expect(emotes).toHaveLength(1);
      expect(emotes[0]?.playerId).toBe('p3');

      jest.advanceTimersByTime(1_000);
      expect(h.store.getState().emotes).toEqual([]);
    });

    it('sends {t:emote, emoteId} when open and synced', () => {
      const h = createHarness();
      const socket = openRoom(h);

      expect(h.store.getState().sendEmote('laugh')).toBe(true);

      expect(socket.sent).toEqual([{ t: 'emote', emoteId: 'laugh' }]);
    });

    it('returns false without sending when closed or not synced', () => {
      const h = createHarness();
      expect(h.store.getState().sendEmote('laugh')).toBe(false);
      expect(h.sockets).toHaveLength(0);

      h.store.getState().joinRoom('K7M2QX', 'Aya');
      const socket = h.lastSocket();
      expect(h.store.getState().sendEmote('laugh')).toBe(false);

      socket.open();
      expect(h.store.getState().sendEmote('laugh')).toBe(false);
      expect(socket.sent).toEqual([]);

      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 1,
        view: makeView(),
      });
      expect(h.store.getState().sendEmote('laugh')).toBe(true);

      h.setNow(5_000);
      socket.emitStatus('reconnecting');
      expect(h.store.getState().sendEmote('cry')).toBe(false);

      h.store.getState().leaveRoom();
      expect(h.store.getState().sendEmote('clap')).toBe(false);
      expect(socket.sent).toEqual([{ t: 'emote', emoteId: 'laugh' }]);
    });

    it('enforces a 2,000 ms local cooldown using deps.now()', () => {
      const h = createHarness();
      const socket = openRoom(h);
      h.setNow(10_000);

      expect(h.store.getState().sendEmote('laugh')).toBe(true);
      expect(h.store.getState().sendEmote('cry')).toBe(false);
      expect(socket.sent).toEqual([{ t: 'emote', emoteId: 'laugh' }]);

      h.setNow(10_000 + EMOTE_COOLDOWN_MS - 1);
      expect(h.store.getState().sendEmote('cry')).toBe(false);
      expect(socket.sent).toHaveLength(1);

      h.setNow(10_000 + EMOTE_COOLDOWN_MS);
      expect(h.store.getState().sendEmote('clap')).toBe(true);
      expect(socket.sent).toEqual([
        { t: 'emote', emoteId: 'laugh' },
        { t: 'emote', emoteId: 'clap' },
      ]);
    });

    it('does not start cooldown when the transport send fails', () => {
      const h = createHarness();
      const socket = openRoom(h);
      h.setNow(10_000);
      socket.allowSend = false;

      expect(h.store.getState().sendEmote('laugh')).toBe(false);

      socket.allowSend = true;
      expect(h.store.getState().sendEmote('laugh')).toBe(true);
      expect(socket.sent).toEqual([
        { t: 'emote', emoteId: 'laugh' },
        { t: 'emote', emoteId: 'laugh' },
      ]);
    });

    const teardownCases: Array<
      [string, (h: Harness, socket: FakeSocket) => void]
    > = [
      ['reset', (h) => h.store.getState().reset()],
      ['leaveRoom', (h) => h.store.getState().leaveRoom()],
      [
        'closed',
        (_h, socket) =>
          socket.emitMessage({ t: 'closed', reason: 'host_closed' }),
      ],
      [
        'joined',
        (_h, socket) =>
          socket.emitMessage({
            t: 'joined',
            token: 'tok1',
            seq: 2,
            view: makeView(),
          }),
      ],
      [
        'joining another room',
        (h) => h.store.getState().joinRoom('BBBBBB', 'Aya'),
      ],
      [
        'rejoining another room',
        (h) => h.store.getState().rejoinRoom('BBBBBB', 'tok1', 'Aya'),
      ],
      ['creating another room', (h) => h.store.getState().createRoom('Aya')],
    ];

    it.each(teardownCases)(
      'clears emotes and timers on %s',
      (_label, teardown) => {
        const h = createHarness();
        const socket = openRoom(h);
        socket.emitMessage({ t: 'emote', playerId: 'p2', emoteId: 'laugh' });
        expect(h.store.getState().emotes).toHaveLength(1);

        teardown(h, socket);

        expect(h.store.getState().emotes).toEqual([]);
        jest.advanceTimersByTime(EMOTE_VISIBLE_MS + 1);
        expect(h.store.getState().emotes).toEqual([]);
      },
    );

    it('clears emotes and timers on a reconnect handshake error', () => {
      const h = createHarness();
      const socket = openRoom(h);
      socket.emitMessage({ t: 'emote', playerId: 'p2', emoteId: 'laugh' });
      socket.emitStatus('reconnecting');

      socket.emitMessage({
        t: 'error',
        code: 'bad_token',
        message: 'Invalid token',
      });

      expect(h.store.getState().emotes).toEqual([]);
      jest.advanceTimersByTime(EMOTE_VISIBLE_MS + 1);
      expect(h.store.getState().emotes).toEqual([]);
    });

    it('does not let stale timers remove emotes after a reset', () => {
      const h = createHarness();
      let socket = openRoom(h);
      socket.emitMessage({ t: 'emote', playerId: 'p2', emoteId: 'laugh' });
      jest.advanceTimersByTime(1_000);

      h.store.getState().reset();
      socket = openRoom(h);
      socket.emitMessage({ t: 'emote', playerId: 'p2', emoteId: 'cry' });

      // The old timer would have expired here; the new one has 1,000 ms left.
      jest.advanceTimersByTime(EMOTE_VISIBLE_MS - 1_000);
      expect(h.store.getState().emotes).toHaveLength(1);
      expect(h.store.getState().emotes[0]?.emoteId).toBe('cry');

      jest.advanceTimersByTime(999);
      expect(h.store.getState().emotes).toHaveLength(1);
      jest.advanceTimersByTime(1);
      expect(h.store.getState().emotes).toEqual([]);
    });

    it('preserves local cooldown across a same-room same-seat reconnect handshake', () => {
      const h = createHarness();
      const socket = openRoom(h);
      h.setNow(10_000);

      expect(h.store.getState().sendEmote('laugh')).toBe(true);
      h.setNow(10_500);
      expect(h.store.getState().sendEmote('cry')).toBe(false);

      socket.emitStatus('reconnecting');
      socket.open();
      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 2,
        view: makeView({ phase: 'playing' }),
      });

      expect(h.store.getState().sendEmote('cry')).toBe(false);
      h.setNow(10_000 + EMOTE_COOLDOWN_MS);
      expect(h.store.getState().sendEmote('clap')).toBe(true);
    });

    it('resets local cooldown on different-room, different-seat, and fresh joins', () => {
      const h = createHarness();
      h.setNow(10_000);
      let socket = openRoom(h);
      expect(h.store.getState().sendEmote('laugh')).toBe(true);

      h.setNow(10_500);
      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 2,
        view: makeView({ code: 'BBBBBB' }),
      });
      expect(h.store.getState().sendEmote('cry')).toBe(true);

      h.setNow(11_000);
      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 3,
        view: makeView({
          code: 'BBBBBB',
          you: { id: 'p2', name: 'Yacine', isHost: false },
        }),
      });
      expect(h.store.getState().sendEmote('clap')).toBe(true);

      h.setNow(11_500);
      h.store.getState().reset();
      socket = openRoom(h);
      expect(h.store.getState().sendEmote('cool')).toBe(true);
    });

    it('resets local cooldown on room changes and reset', () => {
      const h = createHarness();
      h.setNow(10_000);
      let socket = openRoom(h);
      expect(h.store.getState().sendEmote('laugh')).toBe(true);

      h.setNow(10_500);
      expect(h.store.getState().sendEmote('cry')).toBe(false);

      h.store.getState().leaveRoom();
      socket = openRoom(h);
      expect(h.store.getState().sendEmote('clap')).toBe(true);

      h.store.getState().reset();
      socket = openRoom(h);
      expect(h.store.getState().sendEmote('cool')).toBe(true);
      expect(socket.sent.at(-1)).toEqual({ t: 'emote', emoteId: 'cool' });
    });
  });

  describe('reset', () => {
    it('returns to the initial state and disposes the socket', () => {
      const h = createHarness();
      const socket = openRoom(h);
      socket.emitMessage({
        t: 'error',
        code: 'illegal_action',
        message: 'Nope',
      });
      h.store.getState().toast('x');
      h.setNow(5_000);
      socket.emitStatus('reconnecting');

      h.store.getState().reset();

      expect(socket.disposed).toBe(1);
      const state = h.store.getState();
      expect(state.code).toBeNull();
      expect(state.status).toBe('idle');
      expect(state.statusSince).toBeNull();
      expect(state.joining).toBe(false);
      expect(state.seq).toBe(0);
      expect(state.view).toBeNull();
      expect(state.events).toEqual([]);
      expect(state.eventKey).toBe(0);
      expect(state.toasts).toEqual([]);
      expect(state.notice).toBeNull();
      expect(state.terminal).toBeNull();
      expect(state.reveal).toBeNull();
      expect(state.emotes).toEqual([]);
    });
  });

  describe('clearNotice', () => {
    it('clears the home notice', () => {
      const h = createHarness();
      h.store.getState().joinRoom('bad', 'Aya');
      expect(h.store.getState().notice).toBe('Room not found');

      h.store.getState().clearNotice();

      expect(h.store.getState().notice).toBeNull();
    });
  });

  describe('shop item session protocol', () => {
    beforeEach(() => {
      useWalletStore.getState().reset();
    });

    afterEach(() => {
      useWalletStore.getState().reset();
    });

    it('includes wallet permanentSpecialBoost in create, join and rejoin messages', () => {
      const h = createHarness({ codes: ['AAAAAA'] });
      useWalletStore.setState({ permanentSpecialBoost: true });

      h.store.getState().createRoom('Aya');
      expect(h.lastSocket().joinMessage()).toEqual({
        t: 'join',
        create: true,
        name: 'Aya',
        permanentSpecialBoost: true,
      });

      h.store.getState().joinRoom('K7M2QX', 'Yacine');
      expect(h.lastSocket().joinMessage()).toEqual({
        t: 'join',
        name: 'Yacine',
        permanentSpecialBoost: true,
      });

      h.store.getState().rejoinRoom('K7M2QX', 'tokOld', 'Aya');
      expect(h.lastSocket().joinMessage()).toEqual({
        t: 'join',
        token: 'tokOld',
        permanentSpecialBoost: true,
      });
    });

    it('sends a fresh wallet snapshot immediately before startGame and rematch', () => {
      const h = createHarness();
      const socket = openRoom(h);
      useWalletStore.setState({
        points: 275,
        permanentSpecialBoost: true,
      });

      h.store.getState().startGame();
      useWalletStore.setState({
        points: 300,
        permanentSpecialBoost: false,
      });
      h.store.getState().rematch();

      expect(socket.sent).toEqual([
        { t: 'wallet', points: 275, permanentSpecialBoost: true },
        { t: 'startGame' },
        { t: 'wallet', points: 300, permanentSpecialBoost: false },
        { t: 'rematch' },
      ]);
    });

    it('sends useSeer and activateBoost only when the socket is open and synced', () => {
      const h = createHarness();

      expect(h.store.getState().useSeer()).toBe(false);
      expect(h.store.getState().activateBoost()).toBe(false);

      h.store.getState().joinRoom('K7M2QX', 'Aya');
      const socket = h.lastSocket();
      socket.open();
      expect(h.store.getState().useSeer()).toBe(false);
      expect(h.store.getState().activateBoost()).toBe(false);
      expect(socket.sent).toEqual([]);

      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 1,
        view: makeView(),
      });
      expect(h.store.getState().useSeer()).toBe(true);
      expect(h.store.getState().activateBoost()).toBe(true);
      expect(socket.sent).toEqual([
        { t: 'useSeer' },
        { t: 'activateBoost' },
      ]);

      h.store.getState().leaveRoom();
      expect(h.store.getState().useSeer()).toBe(false);
      expect(h.store.getState().activateBoost()).toBe(false);
    });

    it('stores a cloned private seer reveal and consumes one seer on arrival', () => {
      const h = createHarness();
      const socket = openRoom(h, basicPlayingView());
      setInventory({ seer: 2 });
      const players: SeerPlayerHand[] = [
        {
          playerId: 'p2',
          name: 'Yacine',
          cards: [{ id: 'c2', kind: 'number', color: 'blue', value: 3 }],
        },
      ];

      socket.emitMessage({ t: 'seer', players });

      const state = h.store.getState();
      expect(state.seerReveal).toEqual(players);
      expect(state.seerReveal).not.toBe(players);
      expect(state.seerReveal?.[0]).not.toBe(players[0]);
      expect(state.seerReveal?.[0]?.cards).not.toBe(players[0]?.cards);
      expect(state.seerReveal?.[0]?.cards[0]).not.toBe(players[0]?.cards[0]);
      expect(useWalletStore.getState().inventory.seer).toBe(1);

      players[0]!.name = 'Changed';
      players[0]!.cards[0]!.value = 9;
      expect(h.store.getState().seerReveal?.[0]?.name).toBe('Yacine');
      expect(h.store.getState().seerReveal?.[0]?.cards[0]?.value).toBe(3);
    });

    const seerClearCases: Array<
      [string, (h: Harness, socket: FakeSocket) => void]
    > = [
      ['dismiss', (h) => h.store.getState().dismissSeerReveal()],
      ['leave', (h) => h.store.getState().leaveRoom()],
      ['reset', (h) => h.store.getState().reset()],
      [
        'closed',
        (_h, socket) =>
          socket.emitMessage({ t: 'closed', reason: 'host_closed' }),
      ],
      [
        'joined',
        (_h, socket) =>
          socket.emitMessage({
            t: 'joined',
            token: 'tok1',
            seq: 2,
            view: basicPlayingView(),
          }),
      ],
      [
        'phase exit',
        (_h, socket) =>
          socket.emitMessage({
            t: 'state',
            seq: 2,
            view: basicPlayingView({ phase: 'roundOver' }),
            events: [],
          }),
      ],
    ];

    it.each(seerClearCases)('clears seerReveal on %s', (_label, clear) => {
      const h = createHarness();
      const socket = openRoom(h, basicPlayingView());
      setInventory({ seer: 1 });
      socket.emitMessage({
        t: 'seer',
        players: [
          {
            playerId: 'p2',
            name: 'Yacine',
            cards: [{ id: 'c2', kind: 'number', color: 'blue', value: 3 }],
          },
        ],
      });
      expect(h.store.getState().seerReveal).not.toBeNull();

      clear(h, socket);

      expect(h.store.getState().seerReveal).toBeNull();
    });

    it('consumes one shield when a state frame reports shieldUsed for you', () => {
      const h = createHarness();
      const socket = openRoom(h, basicPlayingView());
      setInventory({ shield: 2 });

      socket.emitMessage({
        t: 'state',
        seq: 2,
        view: basicPlayingView(),
        events: [
          {
            type: 'shieldUsed',
            playerId: 'p1',
            count: 2,
            topKind: 'draw2',
          },
        ],
      });
      expect(useWalletStore.getState().inventory.shield).toBe(1);

      socket.emitMessage({
        t: 'state',
        seq: 3,
        view: basicPlayingView(),
        events: [
          {
            type: 'shieldUsed',
            playerId: 'p2',
            count: 4,
            topKind: 'wild4',
          },
        ],
      });
      expect(useWalletStore.getState().inventory.shield).toBe(1);

      socket.emitMessage({
        t: 'state',
        seq: 4,
        view: basicPlayingView(),
        events: [],
      });
      expect(useWalletStore.getState().inventory.shield).toBe(1);
    });

    it('only tracks a pending boost when activateBoost send succeeds', () => {
      const h = createHarness();
      const socket = openRoom(h);
      setInventory({ boost: 1 });
      socket.allowSend = false;

      expect(h.store.getState().activateBoost()).toBe(false);

      socket.allowSend = true;
      socket.emitMessage({
        t: 'state',
        seq: 2,
        view: lobbyViewWithBoost('p1'),
        events: [],
      });
      expect(useWalletStore.getState().inventory.boost).toBe(1);
    });

    it('does not consume a boost without a pending activation', () => {
      const h = createHarness();
      const socket = openRoom(h);
      setInventory({ boost: 2 });

      socket.emitMessage({
        t: 'state',
        seq: 2,
        view: lobbyViewWithBoost('p1'),
        events: [],
      });

      expect(useWalletStore.getState().inventory.boost).toBe(2);
    });

    it('clears pending boost on server errors without consuming', () => {
      const h = createHarness();
      const socket = openRoom(h);
      setInventory({ boost: 1 });
      expect(h.store.getState().activateBoost()).toBe(true);
      expect(useWalletStore.getState().inventory.boost).toBe(1);

      socket.emitMessage({
        t: 'error',
        code: 'illegal_action',
        message: 'A special boost is already active',
      });
      socket.emitMessage({
        t: 'state',
        seq: 2,
        view: lobbyViewWithBoost('p1'),
        events: [],
      });

      expect(useWalletStore.getState().inventory.boost).toBe(1);
    });

    it('clears pending boost on reset without consuming', () => {
      const h = createHarness();
      const socket = openRoom(h);
      setInventory({ boost: 1 });
      expect(h.store.getState().activateBoost()).toBe(true);

      h.store.getState().reset();
      expect(socket.disposed).toBe(1);
      const nextSocket = openRoom(h);
      nextSocket.emitMessage({
        t: 'state',
        seq: 2,
        view: lobbyViewWithBoost('p1'),
        events: [],
      });

      expect(useWalletStore.getState().inventory.boost).toBe(1);
    });

    it('consumes one boost once a state frame shows your own specialBoost', () => {
      const h = createHarness();
      const socket = openRoom(h);
      setInventory({ boost: 2 });
      expect(h.store.getState().activateBoost()).toBe(true);
      expect(useWalletStore.getState().inventory.boost).toBe(2);

      socket.emitMessage({
        t: 'state',
        seq: 2,
        view: lobbyViewWithBoost('p1'),
        events: [],
      });
      expect(useWalletStore.getState().inventory.boost).toBe(1);

      socket.emitMessage({
        t: 'state',
        seq: 3,
        view: lobbyViewWithBoost('p1'),
        events: [],
      });
      expect(useWalletStore.getState().inventory.boost).toBe(1);
    });

    it('consumes one boost when joined confirms your own specialBoost on reconnect', () => {
      const h = createHarness();
      const socket = openRoom(h);
      setInventory({ boost: 2 });
      expect(h.store.getState().activateBoost()).toBe(true);
      expect(useWalletStore.getState().inventory.boost).toBe(2);

      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 2,
        view: lobbyViewWithBoost('p1'),
      });
      expect(useWalletStore.getState().inventory.boost).toBe(1);

      // The pending activation is cleared, so later frames do not consume again.
      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 3,
        view: lobbyViewWithBoost('p1'),
      });
      expect(useWalletStore.getState().inventory.boost).toBe(1);
    });

    it('does not consume a boost when joined lacks your own specialBoost', () => {
      const h = createHarness();
      const socket = openRoom(h);
      setInventory({ boost: 2 });
      expect(h.store.getState().activateBoost()).toBe(true);

      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 2,
        view: makeView(),
      });
      expect(useWalletStore.getState().inventory.boost).toBe(2);

      // Pending state was cleared on joined, so a later state does not consume.
      socket.emitMessage({
        t: 'state',
        seq: 3,
        view: lobbyViewWithBoost('p1'),
        events: [],
      });
      expect(useWalletStore.getState().inventory.boost).toBe(2);
    });
  });
});

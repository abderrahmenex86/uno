import AsyncStorage from '@react-native-async-storage/async-storage';
import { PermissionStatus } from 'expo';
import * as Notifications from 'expo-notifications';
import type {
  Card,
  ClientMessage,
  PlayerGameView,
  RoomPlayerInfo,
  RoomView,
  ServerMessage,
} from '@uno/protocol';
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import {
  AppState,
  Platform,
  type AppStateStatus,
} from 'react-native';

import { TurnNotificationBridge } from '@/components/TurnNotificationBridge';
import { OFFICIAL_RULES } from '@/game/rules';
import type {
  ConnectionStatus,
  RoomSocketLike,
  RoomSocketOptions,
} from '@/net/RoomSocket';
import {
  createSessionStore,
  useSession,
  type SessionStore,
} from '@/store/session';
import { createTrainingStore } from '@/training/trainingStore';

jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 5, HIGH: 6 },
  setNotificationChannelAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(),
}));

const originalOSDescriptor = Object.getOwnPropertyDescriptor(Platform, 'OS');

function setPlatform(os: 'android' | 'ios'): void {
  Object.defineProperty(Platform, 'OS', {
    value: os,
    configurable: true,
    writable: true,
  });
}

function permissions(
  granted: boolean,
): Notifications.NotificationPermissionsStatus {
  return {
    granted,
    status: granted ? PermissionStatus.GRANTED : PermissionStatus.DENIED,
    canAskAgain: !granted,
    expires: 'never',
  };
}

const topRed5: Card = {
  id: 'top-red-5',
  kind: 'number',
  color: 'red',
  value: 5,
};
const red7: Card = { id: 'red7', kind: 'number', color: 'red', value: 7 };

function seat(
  id: string,
  name: string,
  overrides: Partial<RoomPlayerInfo> = {},
): RoomPlayerInfo {
  return {
    id,
    name,
    isHost: false,
    online: true,
    cardCount: 5,
    score: 0,
    walletPoints: 0,
    ...overrides,
  };
}

type YouView = PlayerGameView['you'];

function makeYou(overrides: Partial<YouView> = {}): YouView {
  return {
    id: 'p1',
    hand: [red7],
    playableCardIds: ['red7'],
    stackableCardIds: [],
    canDraw: true,
    canPass: false,
    canArmUno: false,
    canCallUnoNow: false,
    canCatchUno: false,
    canAcceptPenalty: false,
    canChallenge: false,
    drawnCardId: null,
    ...overrides,
  };
}

function makeGame(
  overrides: Partial<PlayerGameView> = {},
): PlayerGameView {
  return {
    phase: 'playing',
    round: 1,
    dealerId: 'p1',
    currentPlayerId: 'p1',
    direction: 1,
    activeColor: 'red',
    topCard: topRed5,
    drawPileCount: 80,
    discardCount: 1,
    players: [
      { id: 'p1', name: 'You', cardCount: 1, score: 0 },
      { id: 'p2', name: 'Aya', cardCount: 4, score: 0 },
    ],
    you: makeYou(),
    pending: null,
    unoWindow: null,
    jumpInOpen: false,
    roundResult: null,
    ...overrides,
  };
}

function makeView(
  gameOverrides: Partial<PlayerGameView> = {},
  viewOverrides: Partial<RoomView> = {},
): RoomView {
  return {
    code: 'K7M2QX',
    phase: 'playing',
    hostId: 'p1',
    settings: { ...OFFICIAL_RULES },
    players: [seat('p1', 'You', { isHost: true }), seat('p2', 'Aya')],
    you: { id: 'p1', name: 'You', isHost: true },
    game: makeGame(gameOverrides),
    offlineWaitInMs: null,
    ...viewOverrides,
  };
}

function makeLobbyView(): RoomView {
  return makeView({}, { game: null, phase: 'lobby' });
}

function opponentTurnView(
  gameOverrides: Partial<PlayerGameView> = {},
): RoomView {
  return makeView({
    currentPlayerId: 'p2',
    you: makeYou({ canDraw: false }),
    ...gameOverrides,
  });
}

class FakeSocket implements RoomSocketLike {
  readonly options: RoomSocketOptions;
  readonly sent: ClientMessage[] = [];
  disposed = 0;

  constructor(options: RoomSocketOptions) {
    this.options = options;
  }

  connect(): void {}

  send(message: ClientMessage): boolean {
    this.sent.push(message);
    return true;
  }

  close(): void {}

  dispose(): void {
    this.disposed += 1;
  }

  setForeground(): void {}

  emitMessage(message: ServerMessage): void {
    this.options.onMessage(message);
  }

  emitStatus(status: ConnectionStatus): void {
    this.options.onStatus(status);
  }

  open(): void {
    this.options.onStatus('open');
  }
}

const openStores: SessionStore[] = [];

function makeSession(): { session: SessionStore; sockets: FakeSocket[] } {
  const sockets: FakeSocket[] = [];
  const session = createSessionStore({
    createSocket: (options) => {
      const socket = new FakeSocket(options);
      sockets.push(socket);
      return socket;
    },
    generateCode: () => 'K7M2QX',
    now: () => 1_000,
    saveRecentRoom: () => undefined,
    clearRecentRoom: () => undefined,
    walletSync: () => 0,
  });
  openStores.push(session);
  return { session, sockets };
}

function lastSocket(sockets: FakeSocket[]): FakeSocket {
  const socket = sockets[sockets.length - 1];
  if (socket === undefined) {
    throw new Error('Expected a socket');
  }
  return socket;
}

type ChangeListener = (state: AppStateStatus) => void;

let changeListeners: ChangeListener[] = [];

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

async function emitAppState(next: AppStateStatus): Promise<void> {
  AppState.currentState = next;
  await act(async () => {
    for (const listener of changeListeners) {
      listener(next);
    }
  });
  await settle();
}

async function joinView(
  session: SessionStore,
  sockets: FakeSocket[],
  view: RoomView,
  seq = 1,
): Promise<FakeSocket> {
  await act(async () => {
    session.getState().joinRoom(view.code, view.you.name);
  });
  const socket = lastSocket(sockets);
  await act(async () => {
    socket.open();
    socket.emitMessage({ t: 'joined', token: 'tok-1', seq, view });
  });
  await settle();
  return socket;
}

async function emitState(
  socket: FakeSocket,
  view: RoomView,
  seq: number,
): Promise<void> {
  await act(async () => {
    socket.emitMessage({ t: 'state', seq, view, events: [] });
  });
  await settle();
}

describe('TurnNotificationBridge', () => {
  beforeEach(async () => {
    setPlatform('android');
    await AsyncStorage.clear();
    jest.clearAllMocks();
    useSession.getState().reset();
    changeListeners = [];
    AppState.currentState = 'active';
    jest.spyOn(AppState, 'addEventListener').mockImplementation((type, handler) => {
      if (type === 'change') {
        changeListeners.push((state) => {
          handler(state);
        });
      }
      return { remove: jest.fn() };
    });
    jest
      .mocked(Notifications.setNotificationChannelAsync)
      .mockResolvedValue(null);
    jest
      .mocked(Notifications.getPermissionsAsync)
      .mockResolvedValue(permissions(true));
    jest
      .mocked(Notifications.requestPermissionsAsync)
      .mockResolvedValue(permissions(true));
    jest
      .mocked(Notifications.scheduleNotificationAsync)
      .mockResolvedValue('notification-1');
  });

  afterEach(async () => {
    await cleanup();
    for (const store of openStores.splice(0)) {
      store.getState().reset();
    }
    useSession.getState().reset();
    jest.restoreAllMocks();
    if (originalOSDescriptor !== undefined) {
      Object.defineProperty(Platform, 'OS', originalOSDescriptor);
    } else {
      Reflect.deleteProperty(Platform, 'OS');
    }
  });

  it('renders null and configures notifications once on the first online view', async () => {
    const { session, sockets } = makeSession();

    await render(<TurnNotificationBridge session={session} />);
    expect(screen.toJSON()).toBeNull();
    await act(async () => {
      session.getState().joinRoom('K7M2QX', 'You');
    });
    await settle();
    expect(Notifications.setNotificationChannelAsync).not.toHaveBeenCalled();
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();

    const socket = lastSocket(sockets);
    await act(async () => {
      socket.open();
      socket.emitMessage({
        t: 'joined',
        token: 'tok-1',
        seq: 1,
        view: makeLobbyView(),
      });
    });
    await settle();
    expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledTimes(1);
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);

    await emitState(socket, makeView(), 2);
    expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledTimes(1);
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);

    await act(async () => {
      session.getState().leaveRoom();
    });
    await settle();
    const rejoined = await joinView(session, sockets, makeView());
    expect(rejoined).toBeDefined();
    expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledTimes(1);
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  });

  it('never configures or schedules for an idle global session or Training', async () => {
    const training = createTrainingStore('You', { seed: () => 7 });
    openStores.push(training);
    expect(training.getState().view).not.toBeNull();
    AppState.currentState = 'background';

    await render(<TurnNotificationBridge />);
    await settle();

    expect(Notifications.setNotificationChannelAsync).not.toHaveBeenCalled();
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('stays silent in the foreground, then notifies once in the background and dedupes repeated frames', async () => {
    const { session, sockets } = makeSession();

    await render(<TurnNotificationBridge session={session} />);
    await joinView(session, sockets, makeLobbyView());
    const socket = lastSocket(sockets);

    await emitState(socket, makeView(), 2);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();

    await emitAppState('background');
    await waitFor(() => {
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    });
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith({
      content: {
        title: 'UNO — your turn',
        body: 'Your turn — play a card or draw',
        sound: 'default',
      },
      trigger: { channelId: 'turn-alerts' },
    });

    await emitState(
      socket,
      makeView(
        {},
        {
          offlineWaitInMs: 4_000,
          players: [
            seat('p1', 'You', { isHost: true, walletPoints: 400 }),
            seat('p2', 'Aya', { walletPoints: 250 }),
          ],
        },
      ),
      3,
    );
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);

    await emitState(
      socket,
      makeView({
        pending: { kind: 'chooseColor', playerId: 'p1' },
      }),
      4,
    );
    await waitFor(() => {
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(2);
    });
    expect(Notifications.scheduleNotificationAsync).toHaveBeenNthCalledWith(2, {
      content: {
        title: 'UNO — your turn',
        body: 'Choose a color',
        sound: 'default',
      },
      trigger: { channelId: 'turn-alerts' },
    });
  });

  it('does not notify on opponent turns and notifies again when the turn returns', async () => {
    AppState.currentState = 'background';
    const { session, sockets } = makeSession();

    await render(<TurnNotificationBridge session={session} />);
    const socket = await joinView(session, sockets, makeLobbyView());
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();

    await emitState(socket, makeView(), 2);
    await waitFor(() => {
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    });

    await emitState(socket, opponentTurnView(), 3);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);

    await emitState(socket, makeView(), 4);
    await waitFor(() => {
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(2);
    });
    expect(Notifications.scheduleNotificationAsync).toHaveBeenNthCalledWith(2, {
      content: {
        title: 'UNO — your turn',
        body: 'Your turn — play a card or draw',
        sound: 'default',
      },
      trigger: { channelId: 'turn-alerts' },
    });
  });

  it('resets the last key after leaving the room', async () => {
    AppState.currentState = 'background';
    const { session, sockets } = makeSession();

    await render(<TurnNotificationBridge session={session} />);
    let socket = await joinView(session, sockets, makeView());
    await waitFor(() => {
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      session.getState().leaveRoom();
    });
    await settle();
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);

    socket = await joinView(session, sockets, makeView());
    expect(socket).toBeDefined();
    await waitFor(() => {
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(2);
    });
  });

  it('does not schedule when permission is denied', async () => {
    AppState.currentState = 'background';
    jest
      .mocked(Notifications.getPermissionsAsync)
      .mockResolvedValue(permissions(false));
    jest
      .mocked(Notifications.requestPermissionsAsync)
      .mockResolvedValue(permissions(false));
    const { session, sockets } = makeSession();

    await render(<TurnNotificationBridge session={session} />);
    const socket = await joinView(session, sockets, makeView());
    await emitState(socket, makeView(), 2);

    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    await expect(
      AsyncStorage.getItem('uno.notifications.asked'),
    ).resolves.toBe('1');
  });

  it('treats inactive app state as non-active', async () => {
    AppState.currentState = 'inactive';
    const { session, sockets } = makeSession();

    await render(<TurnNotificationBridge session={session} />);
    await joinView(session, sockets, makeView());

    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  });

  it('swallows configuration and scheduling errors without breaking dedupe', async () => {
    AppState.currentState = 'background';
    jest
      .mocked(Notifications.setNotificationChannelAsync)
      .mockRejectedValueOnce(new Error('channel failed'));
    jest
      .mocked(Notifications.scheduleNotificationAsync)
      .mockRejectedValueOnce(new Error('schedule failed'));
    const { session, sockets } = makeSession();

    await render(<TurnNotificationBridge session={session} />);
    const socket = await joinView(session, sockets, makeView());
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);

    await emitState(socket, makeView(), 2);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(2);

    await emitState(socket, makeView(), 3);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(2);
  });
});

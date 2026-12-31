import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ClientMessage, RoomView, ServerMessage } from '@uno/protocol';
import { act, cleanup, render, screen } from '@testing-library/react-native';

import { WalletReporter } from '@/components/WalletReporter';
import type {
  ConnectionStatus,
  RoomSocketLike,
  RoomSocketOptions,
} from '@/net/RoomSocket';
import { createSessionStore, useSession, type SessionStore } from '@/store/session';
import { useRulesStore } from '@/store/rules';
import { useWalletStore } from '@/store/wallet';
import { TrainingSocket } from '@/training/trainingSocket';
import { createTrainingStore } from '@/training/trainingStore';

class FakeSocket implements RoomSocketLike {
  readonly options: RoomSocketOptions;
  readonly sent: ClientMessage[] = [];
  allowSend = true;
  disposed = 0;

  constructor(options: RoomSocketOptions) {
    this.options = options;
  }

  connect(): void {}

  send(message: ClientMessage): boolean {
    this.sent.push(message);
    return this.allowSend;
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

function makeView(overrides: Partial<RoomView> = {}): RoomView {
  return {
    code: 'K7M2QX',
    phase: 'lobby',
    hostId: 'p1',
    settings: {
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
    },
    players: [
      {
        id: 'p1',
        name: 'Aya',
        isHost: true,
        online: true,
        cardCount: 0,
        score: 0,
      },
      {
        id: 'p2',
        name: 'Yacine',
        isHost: false,
        online: true,
        cardCount: 0,
        score: 0,
      },
    ],
    you: { id: 'p1', name: 'Aya', isHost: true },
    game: null,
    offlineWaitInMs: null,
    ...overrides,
  };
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
  });
  openStores.push(session);
  return { session, sockets };
}

function lastSocket(sockets: FakeSocket[]): FakeSocket {
  const socket = sockets[sockets.length - 1];
  if (!socket) {
    throw new Error('Expected a socket');
  }
  return socket;
}

describe('WalletReporter', () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    await AsyncStorage.clear();
    jest.clearAllMocks();
    useWalletStore.getState().reset();
    useRulesStore.setState({ lastRules: null, hydrated: false });
    useSession.getState().reset();
  });

  afterEach(async () => {
    await cleanup();
    for (const store of openStores.splice(0)) {
      store.getState().reset();
    }
    useWalletStore.getState().reset();
    useRulesStore.setState({ lastRules: null, hydrated: false });
    useSession.getState().reset();
  });

  it('renders null and reports the current points once the session is open and synced', async () => {
    const { session, sockets } = makeSession();
    useWalletStore.setState({ points: 120 });

    await render(<WalletReporter session={session} />);
    expect(screen.toJSON()).toBeNull();

    await act(async () => {
      session.getState().joinRoom('K7M2QX', 'Aya');
    });
    const socket = lastSocket(sockets);
    expect(socket.sent).toEqual([]);

    await act(async () => {
      socket.open();
    });
    expect(socket.sent).toEqual([]);

    await act(async () => {
      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 1,
        view: makeView(),
      });
    });

    expect(socket.sent).toEqual([
      { t: 'wallet', points: 120, permanentSpecialBoost: false },
    ]);
  });

  it('reports again whenever wallet points change while synced', async () => {
    const { session, sockets } = makeSession();
    useWalletStore.setState({ points: 120 });

    await render(<WalletReporter session={session} />);
    await act(async () => {
      session.getState().joinRoom('K7M2QX', 'Aya');
    });
    const socket = lastSocket(sockets);
    await act(async () => {
      socket.open();
      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 1,
        view: makeView(),
      });
    });
    expect(socket.sent).toEqual([
      { t: 'wallet', points: 120, permanentSpecialBoost: false },
    ]);

    await act(async () => {
      useWalletStore.setState({ points: 250 });
    });
    expect(socket.sent).toEqual([
      { t: 'wallet', points: 120, permanentSpecialBoost: false },
      { t: 'wallet', points: 250, permanentSpecialBoost: false },
    ]);
  });

  it('reports permanentSpecialBoost and re-reports when it changes', async () => {
    const { session, sockets } = makeSession();
    useWalletStore.setState({ points: 120, permanentSpecialBoost: false });

    await render(<WalletReporter session={session} />);
    await act(async () => {
      session.getState().joinRoom('K7M2QX', 'Aya');
    });
    const socket = lastSocket(sockets);
    await act(async () => {
      socket.open();
      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 1,
        view: makeView(),
      });
    });
    expect(socket.sent).toEqual([
      { t: 'wallet', points: 120, permanentSpecialBoost: false },
    ]);

    await act(async () => {
      useWalletStore.setState({ permanentSpecialBoost: true });
    });
    expect(socket.sent).toEqual([
      { t: 'wallet', points: 120, permanentSpecialBoost: false },
      { t: 'wallet', points: 120, permanentSpecialBoost: true },
    ]);
  });

  it('does not report while idle, connecting, unsynced, reconnecting, or closed', async () => {
    const { session, sockets } = makeSession();
    useWalletStore.setState({ points: 100 });

    await render(<WalletReporter session={session} />);

    await act(async () => {
      useWalletStore.setState({ points: 120 });
    });
    expect(sockets).toHaveLength(0);

    await act(async () => {
      session.getState().joinRoom('K7M2QX', 'Aya');
    });
    const socket = lastSocket(sockets);
    await act(async () => {
      useWalletStore.setState({ points: 130 });
    });
    expect(socket.sent).toEqual([]);

    await act(async () => {
      socket.open();
    });
    await act(async () => {
      useWalletStore.setState({ points: 140 });
    });
    expect(socket.sent).toEqual([]);

    await act(async () => {
      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 1,
        view: makeView(),
      });
    });
    expect(socket.sent).toEqual([
      { t: 'wallet', points: 140, permanentSpecialBoost: false },
    ]);

    await act(async () => {
      socket.emitStatus('reconnecting');
    });
    await act(async () => {
      useWalletStore.setState({ points: 150 });
    });
    expect(socket.sent).toEqual([
      { t: 'wallet', points: 140, permanentSpecialBoost: false },
    ]);

    await act(async () => {
      socket.open();
      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 2,
        view: makeView(),
      });
    });
    expect(socket.sent).toEqual([
      { t: 'wallet', points: 140, permanentSpecialBoost: false },
      { t: 'wallet', points: 150, permanentSpecialBoost: false },
    ]);

    await act(async () => {
      session.getState().leaveRoom();
    });
    await act(async () => {
      useWalletStore.setState({ points: 200 });
    });
    expect(socket.sent).toEqual([
      { t: 'wallet', points: 140, permanentSpecialBoost: false },
      { t: 'wallet', points: 150, permanentSpecialBoost: false },
      { t: 'leaveRoom' },
    ]);
  });

  it('does not throw when reportWallet returns false', async () => {
    const { session, sockets } = makeSession();
    useWalletStore.setState({ points: 120 });

    await render(<WalletReporter session={session} />);
    await act(async () => {
      session.getState().joinRoom('K7M2QX', 'Aya');
    });
    const socket = lastSocket(sockets);
    socket.allowSend = false;

    await act(async () => {
      socket.open();
      socket.emitMessage({
        t: 'joined',
        token: 'tok1',
        seq: 1,
        view: makeView(),
      });
    });

    expect(socket.sent).toEqual([
      { t: 'wallet', points: 120, permanentSpecialBoost: false },
    ]);
  });

  it('never reports during Training', async () => {
    const sendSpy = jest.spyOn(TrainingSocket.prototype, 'send');
    const training = createTrainingStore('Aya', { seed: () => 7 });
    openStores.push(training);
    useWalletStore.setState({ points: 120 });

    await render(<WalletReporter />);
    await act(async () => {
      useWalletStore.setState({ points: 300 });
    });

    expect(sendSpy).not.toHaveBeenCalled();
    expect(
      training
        .getState()
        .view?.players.every((player) => player.walletPoints === 0),
    ).toBe(true);
    expect(useWalletStore.getState().points).toBe(300);
  });

  it('renders with the default global session store', async () => {
    useWalletStore.setState({ points: 88 });

    await render(<WalletReporter />);
    expect(screen.toJSON()).toBeNull();

    await act(async () => {
      useWalletStore.setState({ points: 99 });
    });

    expect(useSession.getState().status).toBe('idle');
    expect(useWalletStore.getState().points).toBe(99);
  });
});

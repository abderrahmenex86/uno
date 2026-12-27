import * as Clipboard from 'expo-clipboard';
import type { ReactNode } from 'react';
import {
  BackHandler,
  Share,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type {
  ClientMessage,
  RoomPlayerInfo,
  RoomView,
  RulesConfig,
  ServerMessage,
} from '@uno/protocol';

import { OFFICIAL_RULES, officialRulesPatch } from '@/game/rules';
import type {
  ConnectionStatus,
  RoomSocketLike,
  RoomSocketOptions,
} from '@/net/RoomSocket';
import {
  LobbyScreen,
  LobbyView,
  type LobbyViewProps,
} from '@/screens/LobbyScreen';
import { createSessionStore } from '@/store/session';
import { lightTheme, palette } from '@/theme/tokens';

jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn().mockResolvedValue(true),
}));

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 360, height: 800 },
  insets: { top: 24, left: 0, right: 0, bottom: 16 },
};

function SafeAreaWrapper({ children }: { children: ReactNode }) {
  return (
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      {children}
    </SafeAreaProvider>
  );
}

function makePlayer(
  id: string,
  name: string,
  overrides: Partial<RoomPlayerInfo> = {},
): RoomPlayerInfo {
  return {
    id,
    name,
    isHost: false,
    online: true,
    cardCount: 0,
    score: 0,
    ...overrides,
  };
}

interface LobbyViewFixture {
  players?: RoomPlayerInfo[];
  settings?: RulesConfig;
  youId?: string;
  code?: string;
  phase?: RoomView['phase'];
}

function lobbyView({
  players = [
    makePlayer('p1', 'Aya', { isHost: true }),
    makePlayer('p2', 'Yacine'),
  ],
  settings = { ...OFFICIAL_RULES },
  youId = 'p1',
  code = 'K7M2QX',
  phase = 'lobby',
}: LobbyViewFixture = {}): RoomView {
  const host = players.find((player) => player.isHost) ?? players[0];
  const you = players.find((player) => player.id === youId) ?? players[0];
  if (host === undefined || you === undefined) {
    throw new Error('lobbyView requires at least one player');
  }
  return {
    code,
    phase,
    hostId: host.id,
    settings,
    players: players.map((player) => ({ ...player })),
    you: { id: you.id, name: you.name, isHost: you.isHost },
    game: null,
    autoPlayInMs: null,
  };
}

function makeProps(
  view: RoomView = lobbyView(),
  overrides: Partial<LobbyViewProps> = {},
): LobbyViewProps {
  return {
    view,
    onCopyCode: jest.fn(),
    onShare: jest.fn(),
    onUpdateSettings: jest.fn(),
    onResetRules: jest.fn(),
    onRemovePlayer: jest.fn(),
    onStartGame: jest.fn(),
    onLeave: jest.fn(),
    ...overrides,
  };
}

async function renderLobby(
  view: RoomView = lobbyView(),
  overrides: Partial<LobbyViewProps> = {},
) {
  const props = makeProps(view, overrides);
  const result = await render(<LobbyView {...props} />, {
    wrapper: SafeAreaWrapper,
  });
  return { props, ...result };
}

function styleOf(node: { props: { style?: StyleProp<ViewStyle> } }): ViewStyle {
  return StyleSheet.flatten(node.props.style) ?? {};
}

class FakeSocket implements RoomSocketLike {
  readonly options: RoomSocketOptions;
  readonly sent: ClientMessage[] = [];
  readonly log: string[] = [];
  disposed = 0;
  closed = 0;
  connectCalls = 0;

  constructor(options: RoomSocketOptions) {
    this.options = options;
  }

  connect(): void {
    this.connectCalls += 1;
  }

  send(message: ClientMessage): boolean {
    this.sent.push(message);
    this.log.push(`send:${message.t}`);
    return true;
  }

  close(): void {
    this.closed += 1;
  }

  dispose(): void {
    this.disposed += 1;
    this.closed += 1;
    this.log.push('dispose');
  }

  setForeground(_foreground: boolean): void {}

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

function createConnectedStore(view: RoomView) {
  const sockets: FakeSocket[] = [];
  const store = createSessionStore({
    createSocket: (options) => {
      const socket = new FakeSocket(options);
      sockets.push(socket);
      return socket;
    },
    generateCode: () => view.code,
    now: () => Date.now(),
    saveRecentRoom: jest.fn(),
    clearRecentRoom: jest.fn(),
  });

  store.getState().createRoom(view.you.name);
  const socket = sockets[sockets.length - 1];
  if (socket === undefined) {
    throw new Error('Expected a socket to be created');
  }
  socket.open();
  socket.emitMessage({ t: 'joined', token: 'tok-1', seq: 1, view });

  return { store, socket };
}

async function renderConnectedLobby(view: RoomView) {
  const harness = createConnectedStore(view);
  const result = await render(<LobbyScreen store={harness.store} />, {
    wrapper: SafeAreaWrapper,
  });
  return { ...harness, ...result };
}

describe('LobbyView', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows the room code with copy and share actions in the header', async () => {
    const { props } = await renderLobby(lobbyView({ code: 'K7M2QX' }));

    expect(screen.getByText('K7M2QX')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Back' })).toBeOnTheScreen();

    await fireEvent.press(
      screen.getByRole('button', { name: 'Copy room code K7M2QX' }),
    );
    expect(props.onCopyCode).toHaveBeenCalledTimes(1);

    await fireEvent.press(
      screen.getByRole('button', { name: 'Share room code' }),
    );
    expect(props.onShare).toHaveBeenCalledTimes(1);
  });

  it('renders player rows with avatars, host tag, presence, and empty slots', async () => {
    const players = [
      makePlayer('p1', 'Aya', { isHost: true }),
      makePlayer('p2', 'Yacine', { online: false }),
    ];
    await renderLobby(lobbyView({ players }));

    expect(screen.getByText('Aya')).toBeOnTheScreen();
    expect(screen.getByText('Yacine')).toBeOnTheScreen();
    expect(screen.getAllByText('Host')).toHaveLength(1);
    expect(screen.getAllByText('online')).toHaveLength(1);
    expect(screen.getByText('offline')).toBeOnTheScreen();
    expect(screen.getAllByText('Waiting for a player…')).toHaveLength(2);

    expect(screen.getAllByTestId('avatar-disc')).toHaveLength(2);
    expect(screen.getByText('A')).toBeOnTheScreen();
    expect(screen.getByText('Y')).toBeOnTheScreen();

    const presence = screen.getAllByTestId('avatar-presence');
    expect(presence).toHaveLength(2);
    expect(styleOf(presence[0]!)).toMatchObject({
      backgroundColor: palette.ink,
      borderColor: palette.cream,
    });
    expect(styleOf(presence[1]!)).toMatchObject({
      borderColor: lightTheme.inkMuted,
      borderStyle: 'dashed',
    });
    expect(styleOf(presence[1]!).backgroundColor).not.toBe(palette.ink);
  });

  it('lets the host remove another player after confirming, and ignores own row', async () => {
    const { props } = await renderLobby();

    expect(screen.queryByLabelText('Remove Aya')).toBeNull();
    await fireEvent.press(screen.getByText('Aya'));
    expect(screen.queryByText('Remove Aya?')).toBeNull();
    expect(props.onRemovePlayer).not.toHaveBeenCalled();

    await fireEvent.press(
      screen.getByRole('button', { name: 'Remove Yacine' }),
    );
    expect(screen.getByText('Remove Yacine?')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Remove Yacine?')).toBeNull();
    expect(props.onRemovePlayer).not.toHaveBeenCalled();

    await fireEvent.press(
      screen.getByRole('button', { name: 'Remove Yacine' }),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Remove' }));
    expect(props.onRemovePlayer).toHaveBeenCalledWith('p2');
    expect(props.onRemovePlayer).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Remove Yacine?')).toBeNull();
  });

  it('enables Start game for the host with two players', async () => {
    const { props } = await renderLobby();

    const start = screen.getByRole('button', { name: 'Start game' });
    expect(start).toBeEnabled();
    expect(screen.queryByText('Need 2–4 players')).toBeNull();

    await fireEvent.press(start);
    expect(props.onStartGame).toHaveBeenCalledTimes(1);
  });

  it('disables Start game and shows the hint for a host alone', async () => {
    const view = lobbyView({
      players: [makePlayer('p1', 'Aya', { isHost: true })],
    });
    const { props } = await renderLobby(view);

    expect(screen.getByRole('button', { name: 'Start game' })).toBeDisabled();
    expect(screen.getByText('Need 2–4 players')).toBeOnTheScreen();
    expect(screen.getAllByText('Waiting for a player…')).toHaveLength(3);

    await fireEvent.press(screen.getByRole('button', { name: 'Start game' }));
    expect(props.onStartGame).not.toHaveBeenCalled();
  });

  it('hides Start and locks the rules for non-hosts', async () => {
    const { props } = await renderLobby(lobbyView({ youId: 'p2' }));

    expect(screen.queryByRole('button', { name: 'Start game' })).toBeNull();
    expect(
      screen.getByText('Waiting for the host to start…'),
    ).toBeOnTheScreen();
    expect(
      screen.getByText('Only the host can change the rules'),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole('switch', { name: 'Stack +2 on +2' }),
    ).toBeDisabled();
    expect(screen.queryByLabelText('Remove Aya')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Leave room' }),
    ).toBeOnTheScreen();

    await fireEvent.press(
      screen.getByRole('switch', { name: 'Stack +2 on +2' }),
    );
    expect(props.onUpdateSettings).not.toHaveBeenCalled();
  });

  it('asks for confirmation before leaving from Leave room', async () => {
    const { props } = await renderLobby();

    await fireEvent.press(
      screen.getByRole('button', { name: 'Leave room' }),
    );
    expect(screen.getByText('Leave the room?')).toBeOnTheScreen();
    expect(
      screen.getByText(
        'You can rejoin with this code while your seat is still open.',
      ),
    ).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Leave the room?')).toBeNull();
    expect(props.onLeave).not.toHaveBeenCalled();

    await fireEvent.press(
      screen.getByRole('button', { name: 'Leave room' }),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));
    expect(props.onLeave).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Leave the room?')).toBeNull();
  });

  it('opens the leave confirmation from the back button without leaving', async () => {
    const { props } = await renderLobby();

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByText('Leave the room?')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Leave the room?')).toBeNull();
    expect(props.onLeave).not.toHaveBeenCalled();
  });

  it('opens the leave confirmation on Android hardware back and cleans up', async () => {
    const remove = jest.fn();
    let handler: Parameters<typeof BackHandler.addEventListener>[1] | null =
      null;
    const addSpy = jest
      .spyOn(BackHandler, 'addEventListener')
      .mockImplementation((_eventName, listener) => {
        handler = listener;
        return { remove };
      });

    try {
      const { props, unmount } = await renderLobby();

      expect(addSpy).toHaveBeenCalledWith(
        'hardwareBackPress',
        expect.any(Function),
      );
      expect(handler).not.toBeNull();

      let handled = false;
      await act(async () => {
        handled =
          handler?.({ type: 'hardwareBackPress', timeStamp: 0 }) === true;
      });
      expect(handled).toBe(true);
      expect(screen.getByText('Leave the room?')).toBeOnTheScreen();
      expect(props.onLeave).not.toHaveBeenCalled();

      await unmount();
      expect(remove).toHaveBeenCalledTimes(1);
    } finally {
      addSpy.mockRestore();
    }
  });

  it('shows no match-length control or scoring note for legacy settings', async () => {
    await renderLobby(
      lobbyView({
        settings: {
          ...OFFICIAL_RULES,
          sevenZero: true,
          matchMode: 'to500',
        },
      }),
    );

    expect(screen.queryByRole('button', { name: 'Single round' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'First to 500' })).toBeNull();
    expect(screen.queryByText('Single round')).toBeNull();
    expect(screen.queryByText('First to 500')).toBeNull();
    expect(screen.queryByRole('switch', { name: '7-0' })).toBeNull();
    expect(screen.queryByText(/winner of each round scores/)).toBeNull();
  });

  it('shows a reconnect banner and disables room controls while disconnected', async () => {
    const { props } = await renderLobby(lobbyView(), {
      disconnectedText: 'Reconnecting…',
    });

    expect(screen.getByTestId('lobby-reconnect-banner')).toBeOnTheScreen();
    expect(screen.getByText('Reconnecting…')).toBeOnTheScreen();

    const copy = screen.getByRole('button', {
      name: 'Copy room code K7M2QX',
    });
    const share = screen.getByRole('button', { name: 'Share room code' });
    const start = screen.getByRole('button', { name: 'Start game' });
    const remove = screen.getByRole('button', { name: 'Remove Yacine' });
    const toggle = screen.getByRole('switch', { name: 'Stack +2 on +2' });
    expect(copy).toBeDisabled();
    expect(share).toBeDisabled();
    expect(start).toBeDisabled();
    expect(remove).toBeDisabled();
    expect(toggle).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'First to 500' })).toBeNull();

    await fireEvent.press(copy);
    await fireEvent.press(share);
    await fireEvent.press(start);
    await fireEvent.press(remove);
    await fireEvent.press(toggle);
    expect(props.onCopyCode).not.toHaveBeenCalled();
    expect(props.onShare).not.toHaveBeenCalled();
    expect(props.onStartGame).not.toHaveBeenCalled();
    expect(props.onRemovePlayer).not.toHaveBeenCalled();
    expect(props.onUpdateSettings).not.toHaveBeenCalled();

    const leave = screen.getByRole('button', { name: 'Leave room' });
    expect(leave).toBeEnabled();
    await fireEvent.press(leave);
    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));
    expect(props.onLeave).toHaveBeenCalledTimes(1);
  });
});

describe('LobbyScreen (connected)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(Clipboard.setStringAsync).mockResolvedValue(true);
    jest.spyOn(Share, 'share').mockResolvedValue({
      action: Share.sharedAction,
      activityType: undefined,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('sends startGame when the host starts', async () => {
    const { socket } = await renderConnectedLobby(lobbyView());

    await fireEvent.press(screen.getByRole('button', { name: 'Start game' }));

    expect(socket.sent).toEqual([{ t: 'startGame' }]);
  });

  it('sends updateSettings when the host toggles a rule', async () => {
    const { socket } = await renderConnectedLobby(lobbyView());

    await fireEvent.press(
      screen.getByRole('switch', { name: 'Stack +2 on +2' }),
    );

    expect(socket.sent).toEqual([
      { t: 'updateSettings', patch: { stackDraw2: true } },
    ]);
  });

  it('sends the official reset patch when the host resets non-official rules', async () => {
    const { socket } = await renderConnectedLobby(
      lobbyView({ settings: { ...OFFICIAL_RULES, stackDraw2: true } }),
    );

    await fireEvent.press(
      screen.getByRole('button', { name: 'Reset to official' }),
    );

    expect(socket.sent).toEqual([
      { t: 'updateSettings', patch: officialRulesPatch() },
    ]);
  });

  it('sends removePlayer after confirming a player removal', async () => {
    const { socket } = await renderConnectedLobby(lobbyView());

    await fireEvent.press(
      screen.getByRole('button', { name: 'Remove Yacine' }),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Remove' }));

    expect(socket.sent).toEqual([{ t: 'removePlayer', playerId: 'p2' }]);
  });

  it('sends leaveRoom before disposing the socket after confirming leave', async () => {
    const { socket } = await renderConnectedLobby(lobbyView());

    await fireEvent.press(
      screen.getByRole('button', { name: 'Leave room' }),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));

    expect(socket.sent).toContainEqual({ t: 'leaveRoom' });
    expect(socket.disposed).toBeGreaterThanOrEqual(1);
    const sendIndex = socket.log.indexOf('send:leaveRoom');
    const disposeIndex = socket.log.indexOf('dispose');
    expect(sendIndex).toBeGreaterThanOrEqual(0);
    expect(disposeIndex).toBeGreaterThan(sendIndex);
  });

  it('copies the room code and confirms with a toast', async () => {
    const { store } = await renderConnectedLobby(lobbyView());

    await fireEvent.press(
      screen.getByRole('button', { name: 'Copy room code K7M2QX' }),
    );

    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('K7M2QX');
    await waitFor(() => {
      expect(store.getState().toasts.map((toast) => toast.message)).toContain(
        'Room code copied',
      );
    });
  });

  it('shares the room code with the invite message', async () => {
    await renderConnectedLobby(lobbyView());

    await fireEvent.press(
      screen.getByRole('button', { name: 'Share room code' }),
    );

    expect(Share.share).toHaveBeenCalledWith({
      message: 'Join my UNO table — code K7M2QX',
    });
  });

  it('shows the reconnect banner with ticking copy while disconnected', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(5_000);
    try {
      const { socket, unmount } = await renderConnectedLobby(lobbyView());

      await act(async () => {
        socket.emitStatus('reconnecting');
      });

      expect(screen.getByTestId('lobby-reconnect-banner')).toBeOnTheScreen();
      expect(screen.getByText('Reconnecting…')).toBeOnTheScreen();
      expect(
        screen.getByRole('button', { name: 'Copy room code K7M2QX' }),
      ).toBeDisabled();

      await act(async () => {
        jest.advanceTimersByTime(10_000);
      });
      expect(
        screen.getAllByText('Still reconnecting… retrying').length,
      ).toBeGreaterThanOrEqual(1);

      await act(async () => {
        socket.open();
        socket.emitMessage({
          t: 'joined',
          token: 'tok-1',
          seq: 2,
          view: lobbyView(),
        });
      });
      expect(screen.queryByTestId('lobby-reconnect-banner')).toBeNull();

      await unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('renders nothing unless the view is in the lobby phase', async () => {
    const emptyStore = createSessionStore({
      createSocket: () => {
        throw new Error('Socket should not be created');
      },
      generateCode: () => 'K7M2QX',
      now: () => 1_000,
      saveRecentRoom: jest.fn(),
      clearRecentRoom: jest.fn(),
    });
    const first = await render(<LobbyScreen store={emptyStore} />);
    expect(first.toJSON()).toBeNull();
    await first.unmount();

    const { store } = createConnectedStore(lobbyView({ phase: 'playing' }));
    const second = await render(<LobbyScreen store={store} />);
    expect(second.toJSON()).toBeNull();
  });
});

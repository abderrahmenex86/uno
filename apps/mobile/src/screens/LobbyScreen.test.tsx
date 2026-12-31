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
  within,
} from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type {
  ClientMessage,
  ItemId,
  PendingItemInfo,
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
import { useWalletStore } from '@/store/wallet';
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

const PENDING_ITEMS: PendingItemInfo[] = [
  {
    id: 'pi-1',
    itemId: 'dare',
    buyerId: 'p1',
    targetId: 'p2',
    prompt: 'Sing a song',
  },
  {
    id: 'pi-2',
    itemId: 'truth',
    buyerId: 'p2',
    targetId: 'p1',
    prompt: 'Favourite color?',
  },
];

interface LobbyViewFixture {
  players?: RoomPlayerInfo[];
  settings?: RulesConfig;
  youId?: string;
  code?: string;
  phase?: RoomView['phase'];
  pendingItems?: PendingItemInfo[];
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
  pendingItems = [],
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
    offlineWaitInMs: null,
    pendingItems,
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
    points: 120,
    inventory: { truth: 0, dare: 0, seer: 0, shield: 0, boost: 0 },
    permanentSpecialBoost: false,
    onBuyItem: jest.fn(),
    onActivateBoost: jest.fn(),
    onUseItem: jest.fn(),
    onRespondItem: jest.fn(),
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
  sendSucceeds = true;

  constructor(options: RoomSocketOptions) {
    this.options = options;
  }

  connect(): void {
    this.connectCalls += 1;
  }

  send(message: ClientMessage): boolean {
    if (!this.sendSucceeds) {
      return false;
    }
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

  it('shows wallet points and runs the buy and use flow from the lobby shop', async () => {
    const { props } = await renderLobby(lobbyView(), {
      points: 800,
      inventory: { truth: 1, dare: 0, seer: 0, shield: 0, boost: 0 },
    });

    expect(screen.getByTestId('wallet-points')).toHaveTextContent('800 pts');
    await fireEvent.press(screen.getByRole('button', { name: 'Shop' }));
    expect(screen.getByTestId('shop-item-truth')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Use Dare' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Buy Dare' }));
    expect(props.onBuyItem).toHaveBeenCalledWith('dare');

    await fireEvent.press(screen.getByRole('button', { name: 'Use Truth' }));
    expect(screen.queryByTestId('shop-item-truth')).toBeNull();
    expect(screen.getByText('Use Truth')).toBeOnTheScreen();

    await fireEvent.press(
      screen.getByRole('button', { name: 'Target Yacine' }),
    );
    await fireEvent.changeText(
      screen.getByLabelText('Prompt'),
      '  Share a secret  ',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));

    expect(props.onUseItem).toHaveBeenCalledWith(
      'truth',
      'p2',
      'Share a secret',
    );
    expect(screen.queryByText('Use Truth')).toBeNull();
  });

  it('activates Special Boost from the lobby shop without opening the use sheet', async () => {
    const { props } = await renderLobby(lobbyView(), {
      points: 1000,
      inventory: { truth: 0, dare: 0, seer: 0, shield: 0, boost: 1 },
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Shop' }));
    await fireEvent.press(
      screen.getByRole('button', { name: 'Use Special Boost' }),
    );

    expect(props.onActivateBoost).toHaveBeenCalledTimes(1);
    expect(props.onUseItem).not.toHaveBeenCalled();
    expect(screen.queryByTestId('shop-item-boost')).toBeNull();
    expect(screen.queryByTestId('use-item-modal')).toBeNull();
  });

  it.each(['specialBoost', 'permanentSpecialBoost'] as const)(
    'shows the active boost status and hides boost Use when a seat has %s',
    async (flag) => {
      const players = [
        makePlayer('p1', 'Aya', { isHost: true }),
        makePlayer(
          'p2',
          'Yacine',
          flag === 'specialBoost'
            ? { specialBoost: true }
            : { permanentSpecialBoost: true },
        ),
      ];
      await renderLobby(lobbyView({ players }), {
        points: 1000,
        inventory: { truth: 0, dare: 0, seer: 0, shield: 0, boost: 1 },
      });

      expect(screen.getByText('Special boost active')).toBeOnTheScreen();

      await fireEvent.press(screen.getByRole('button', { name: 'Shop' }));
      expect(
        screen.queryByRole('button', { name: 'Use Special Boost' }),
      ).toBeNull();
      expect(
        within(screen.getByTestId('shop-item-boost')).getByText(
          'Special boost active',
        ),
      ).toBeOnTheScreen();
    },
  );

  it('shows permanent boost ownership in the lobby shop and blocks Special Boost Use', async () => {
    await renderLobby(lobbyView(), {
      points: 5000,
      permanentSpecialBoost: true,
      inventory: { truth: 0, dare: 0, seer: 1, shield: 1, boost: 1 },
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Shop' }));

    expect(
      within(screen.getByTestId('shop-item-permanent_boost')).getByText(
        'Owned: Yes',
      ),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Buy Permanent Boost' }),
    ).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: 'Use Special Boost' }),
    ).toBeNull();
    expect(
      within(screen.getByTestId('shop-item-boost')).getByText(
        'Permanent boost active',
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Use Seer' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Use Shield' })).toBeNull();
  });

  it("renders pending item cards with buyer-only Done and Didn't do it actions", async () => {
    const { props } = await renderLobby(
      lobbyView({ pendingItems: PENDING_ITEMS }),
    );

    const buyerCard = screen.getByTestId('pending-item-pi-1');
    expect(
      within(buyerCard).getByText('Aya → Yacine · Dare'),
    ).toBeOnTheScreen();
    expect(within(buyerCard).getByText('Sing a song')).toBeOnTheScreen();

    await fireEvent.press(
      within(buyerCard).getByRole('button', { name: 'Done' }),
    );
    expect(props.onRespondItem).toHaveBeenLastCalledWith('pi-1', true);

    await fireEvent.press(
      within(buyerCard).getByRole('button', { name: "Didn't do it" }),
    );
    expect(props.onRespondItem).toHaveBeenLastCalledWith('pi-1', false);

    const otherCard = screen.getByTestId('pending-item-pi-2');
    expect(
      within(otherCard).getByText('Yacine → Aya · Truth'),
    ).toBeOnTheScreen();
    expect(
      within(otherCard).getByText('Favourite color?'),
    ).toBeOnTheScreen();
    expect(
      within(otherCard).queryByRole('button', { name: 'Done' }),
    ).toBeNull();
    expect(
      within(otherCard).queryByRole('button', { name: "Didn't do it" }),
    ).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Done' })).toHaveLength(1);
  });

  it('renders a pending item with an unknown id from a newer server without crashing', async () => {
    const futureItem: PendingItemInfo = {
      id: 'pi-future',
      itemId: 'mystery' as ItemId,
      buyerId: 'p1',
      targetId: 'p2',
      prompt: 'Surprise prompt',
    };
    const { props } = await renderLobby(
      lobbyView({ pendingItems: [futureItem] }),
    );

    const card = screen.getByTestId('pending-item-pi-future');
    expect(
      within(card).getByText('Aya → Yacine · Mystery'),
    ).toBeOnTheScreen();
    expect(within(card).getByText('Surprise prompt')).toBeOnTheScreen();

    await fireEvent.press(
      within(card).getByRole('button', { name: 'Done' }),
    );
    expect(props.onRespondItem).toHaveBeenLastCalledWith('pi-future', true);

    await fireEvent.press(
      within(card).getByRole('button', { name: "Didn't do it" }),
    );
    expect(props.onRespondItem).toHaveBeenLastCalledWith('pi-future', false);
  });

  it('shows pending cards without response buttons for non-buyers', async () => {
    await renderLobby(
      lobbyView({
        youId: 'p2',
        pendingItems: [PENDING_ITEMS[0]!],
      }),
    );

    expect(screen.getByTestId('pending-item-pi-1')).toBeOnTheScreen();
    expect(screen.getByText('Sing a song')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    expect(screen.queryByRole('button', { name: "Didn't do it" })).toBeNull();
  });

  it('shows the next round extra cards hint on penalized players', async () => {
    const players = [
      makePlayer('p1', 'Aya', { isHost: true }),
      makePlayer('p2', 'Yacine', { nextRoundExtraCards: 7 }),
      makePlayer('p3', 'Nora', { nextRoundExtraCards: 0 }),
    ];
    await renderLobby(lobbyView({ players }));

    expect(screen.getAllByText('Starts next round with 14 cards')).toHaveLength(
      1,
    );
  });

  it('disables shop and pending response controls while disconnected', async () => {
    const { props } = await renderLobby(
      lobbyView({ pendingItems: [PENDING_ITEMS[0]!] }),
      {
        points: 500,
        inventory: { truth: 1, dare: 0, seer: 0, shield: 0, boost: 0 },
        disconnectedText: 'Reconnecting…',
      },
    );

    const shop = screen.getByRole('button', { name: 'Shop' });
    const done = screen.getByRole('button', { name: 'Done' });
    const refused = screen.getByRole('button', { name: "Didn't do it" });
    expect(shop).toBeDisabled();
    expect(done).toBeDisabled();
    expect(refused).toBeDisabled();

    await fireEvent.press(shop);
    await fireEvent.press(done);
    await fireEvent.press(refused);

    expect(screen.queryByTestId('shop-item-truth')).toBeNull();
    expect(props.onBuyItem).not.toHaveBeenCalled();
    expect(props.onUseItem).not.toHaveBeenCalled();
    expect(props.onRespondItem).not.toHaveBeenCalled();
  });

  it('closes an open shop when the lobby connection drops', async () => {
    const view = lobbyView();
    const { props, rerender } = await renderLobby(view, {
      points: 500,
      inventory: { truth: 1, dare: 0, seer: 0, shield: 0, boost: 0 },
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Shop' }));
    expect(screen.getByTestId('shop-item-truth')).toBeOnTheScreen();

    await rerender(
      <LobbyView {...props} disconnectedText="Reconnecting…" />,
    );
    expect(screen.queryByTestId('shop-item-truth')).toBeNull();
  });

  it('opens the emote sheet from the wallet row, sends on success, and renders bubbles on player rows including self', async () => {
    const onSendEmote = jest.fn(() => true);
    const { props } = await renderLobby(lobbyView(), {
      emotes: [
        { id: 1, playerId: 'p1', emoteId: 'laugh' },
        { id: 2, playerId: 'p2', emoteId: 'clap' },
      ],
      onSendEmote,
    });

    const button = screen.getByTestId('lobby-emote-button');
    expect(button).toBe(screen.getByRole('button', { name: 'Emotes' }));
    expect(button).toBeEnabled();

    const selfBubble = within(
      screen.getByTestId('lobby-player-p1'),
    ).getByTestId('emote-bubble-p1');
    expect(selfBubble).toBe(screen.getByLabelText('Aya: Laugh'));
    const otherBubble = within(
      screen.getByTestId('lobby-player-p2'),
    ).getByTestId('emote-bubble-p2');
    expect(otherBubble).toBe(screen.getByLabelText('Yacine: Clap'));
    expect(
      within(
        screen.getByRole('button', { name: 'Remove Yacine' }),
      ).queryByTestId('emote-bubble-p2'),
    ).toBeNull();

    await fireEvent.press(button);
    expect(screen.getByTestId('emote-modal')).toBeOnTheScreen();
    expect(screen.getByText('Emote')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('emote-gg'));
    expect(onSendEmote).toHaveBeenCalledTimes(1);
    expect(onSendEmote).toHaveBeenCalledWith('gg');
    expect(screen.queryByTestId('emote-modal')).toBeNull();
    expect(props.onSendEmote).toBe(onSendEmote);
  });

  it('keeps the emote sheet open and does not crash when sending fails or the default handler is used', async () => {
    const onSendEmote = jest.fn(() => false);
    const first = await renderLobby(lobbyView(), { onSendEmote });

    await fireEvent.press(screen.getByTestId('lobby-emote-button'));
    await fireEvent.press(screen.getByTestId('emote-cry'));
    expect(onSendEmote).toHaveBeenCalledWith('cry');
    expect(screen.getByTestId('emote-modal')).toBeOnTheScreen();
    await first.unmount();

    await renderLobby();
    await fireEvent.press(screen.getByTestId('lobby-emote-button'));
    await fireEvent.press(screen.getByTestId('emote-laugh'));
    expect(screen.getByTestId('emote-modal')).toBeOnTheScreen();
  });

  it('disables the lobby emote button while disconnected and closes an open sheet', async () => {
    const onSendEmote = jest.fn(() => true);
    const { props, rerender } = await renderLobby(lobbyView(), {
      onSendEmote,
    });

    await fireEvent.press(screen.getByTestId('lobby-emote-button'));
    expect(screen.getByTestId('emote-modal')).toBeOnTheScreen();

    await rerender(
      <LobbyView {...props} disconnectedText="Reconnecting…" />,
    );

    expect(screen.queryByTestId('emote-modal')).toBeNull();
    const button = screen.getByTestId('lobby-emote-button');
    expect(button).toBeDisabled();
    await fireEvent.press(button);
    expect(screen.queryByTestId('emote-modal')).toBeNull();
    expect(onSendEmote).not.toHaveBeenCalled();
  });
});

describe('LobbyScreen (connected)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useWalletStore.getState().reset();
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

    expect(socket.sent).toEqual([
      { t: 'wallet', points: 0, permanentSpecialBoost: false },
      { t: 'startGame' },
    ]);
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

  it('buys items from the lobby shop and deducts points from the wallet', async () => {
    useWalletStore.setState({
      points: 300,
      inventory: { truth: 0, dare: 0, seer: 0, shield: 0, boost: 0 },
    });
    const { socket } = await renderConnectedLobby(lobbyView());

    expect(screen.getByTestId('wallet-points')).toHaveTextContent('300 pts');
    await fireEvent.press(screen.getByRole('button', { name: 'Shop' }));
    expect(screen.getByRole('button', { name: 'Buy Dare' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Buy Truth' }));

    expect(socket.sent).toEqual([]);
    expect(useWalletStore.getState()).toMatchObject({
      points: 100,
      inventory: { truth: 1, dare: 0, seer: 0, shield: 0, boost: 0 },
    });
    expect(screen.getByText('Owned: 1')).toBeOnTheScreen();
  });

  it('sends useItem from the use sheet and consumes the item on success', async () => {
    useWalletStore.setState({
      points: 0,
      inventory: { truth: 1, dare: 0, seer: 0, shield: 0, boost: 0 },
    });
    const { socket } = await renderConnectedLobby(lobbyView());

    await fireEvent.press(screen.getByRole('button', { name: 'Shop' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Use Truth' }));
    await fireEvent.press(
      screen.getByRole('button', { name: 'Target Yacine' }),
    );
    await fireEvent.changeText(
      screen.getByLabelText('Prompt'),
      '  What is your secret?  ',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));

    expect(socket.sent).toEqual([
      {
        t: 'useItem',
        itemId: 'truth',
        targetId: 'p2',
        prompt: 'What is your secret?',
      },
    ]);
    expect(useWalletStore.getState().inventory).toEqual({
      truth: 0,
      dare: 0,
      seer: 0,
      shield: 0,
      boost: 0,
    });
    expect(screen.queryByText('Use Truth')).toBeNull();
  });

  it('keeps the item when the useItem frame cannot be sent', async () => {
    useWalletStore.setState({
      points: 0,
      inventory: { truth: 1, dare: 0, seer: 0, shield: 0, boost: 0 },
    });
    const { socket } = await renderConnectedLobby(lobbyView());
    socket.sendSucceeds = false;

    await fireEvent.press(screen.getByRole('button', { name: 'Shop' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Use Truth' }));
    await fireEvent.press(
      screen.getByRole('button', { name: 'Target Yacine' }),
    );
    await fireEvent.changeText(screen.getByLabelText('Prompt'), 'Say hi');
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));

    expect(socket.sent).toEqual([]);
    expect(useWalletStore.getState().inventory).toEqual({
      truth: 1,
      dare: 0,
      seer: 0,
      shield: 0,
      boost: 0,
    });
  });

  it('sends activateBoost from the lobby shop and consumes only after server confirmation', async () => {
    useWalletStore.setState({
      points: 0,
      inventory: { truth: 0, dare: 0, seer: 0, shield: 0, boost: 1 },
      permanentSpecialBoost: false,
    });
    const { socket } = await renderConnectedLobby(lobbyView());

    await fireEvent.press(screen.getByRole('button', { name: 'Shop' }));
    await fireEvent.press(
      screen.getByRole('button', { name: 'Use Special Boost' }),
    );

    expect(socket.sent).toEqual([{ t: 'activateBoost' }]);
    expect(useWalletStore.getState().inventory.boost).toBe(1);
    expect(screen.queryByTestId('shop-item-boost')).toBeNull();

    const boostedView = lobbyView({
      players: [
        makePlayer('p1', 'Aya', { isHost: true, specialBoost: true }),
        makePlayer('p2', 'Yacine'),
      ],
    });
    await act(async () => {
      socket.emitMessage({ t: 'state', seq: 2, view: boostedView, events: [] });
    });

    expect(useWalletStore.getState().inventory.boost).toBe(0);
    expect(screen.getByText('Special boost active')).toBeOnTheScreen();
  });

  it('sends respondItem done and not done from pending cards', async () => {
    const { socket } = await renderConnectedLobby(
      lobbyView({ pendingItems: [PENDING_ITEMS[0]!] }),
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(socket.sent).toEqual([
      { t: 'respondItem', pendingItemId: 'pi-1', done: true },
    ]);

    await fireEvent.press(
      screen.getByRole('button', { name: "Didn't do it" }),
    );
    expect(socket.sent).toEqual([
      { t: 'respondItem', pendingItemId: 'pi-1', done: true },
      { t: 'respondItem', pendingItemId: 'pi-1', done: false },
    ]);
  });

  it('sends lobby emotes through the session with cooldown and renders incoming bubbles', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(10_000);
    try {
      const { socket } = await renderConnectedLobby(lobbyView());

      await fireEvent.press(screen.getByTestId('lobby-emote-button'));
      await fireEvent.press(screen.getByTestId('emote-middle_finger'));
      expect(socket.sent.filter((message) => message.t === 'emote')).toEqual([
        { t: 'emote', emoteId: 'middle_finger' },
      ]);
      expect(screen.queryByTestId('emote-modal')).toBeNull();

      await fireEvent.press(screen.getByTestId('lobby-emote-button'));
      await fireEvent.press(screen.getByTestId('emote-cry'));
      expect(socket.sent.filter((message) => message.t === 'emote')).toEqual([
        { t: 'emote', emoteId: 'middle_finger' },
      ]);
      expect(screen.getByTestId('emote-modal')).toBeOnTheScreen();

      await act(async () => {
        socket.emitMessage({ t: 'emote', playerId: 'p2', emoteId: 'laugh' });
      });
      expect(
        within(screen.getByTestId('lobby-player-p2')).getByTestId(
          'emote-bubble-p2',
        ),
      ).toBe(screen.getByLabelText('Yacine: Laugh'));

      await act(async () => {
        jest.advanceTimersByTime(2_000);
      });
      await fireEvent.press(screen.getByTestId('emote-cry'));
      expect(socket.sent.filter((message) => message.t === 'emote')).toEqual([
        { t: 'emote', emoteId: 'middle_finger' },
        { t: 'emote', emoteId: 'cry' },
      ]);
      expect(screen.queryByTestId('emote-modal')).toBeNull();

      await act(async () => {
        jest.advanceTimersByTime(500);
      });
      expect(screen.queryByTestId('emote-bubble-p2')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
});

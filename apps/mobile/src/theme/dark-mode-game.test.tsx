import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ReactNode } from 'react';
import {
  StyleSheet,
  View,
  type ColorSchemeName,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { TestInstance } from 'test-renderer';
import type {
  Card,
  ClientMessage,
  PlayerGameView,
  RoomPlayerInfo,
  RoomView,
  ServerMessage,
} from '@uno/protocol';

import { CardBack, CardView } from '@/components/CardView';
import { EmoteBubble } from '@/components/EmoteBubble';
import { Hand } from '@/components/Hand';
import { PenaltyBanner } from '@/components/PenaltyBanner';
import { PenaltyTray } from '@/components/PenaltyTray';
import { PromptBar } from '@/components/PromptBar';
import { Seat } from '@/components/Seat';
import { TableCenter } from '@/components/TableCenter';
import { UnoButton } from '@/components/UnoButton';
import { ChallengeRevealModal } from '@/components/sheets/ChallengeRevealModal';
import { ColorPickerSheet } from '@/components/sheets/ColorPickerSheet';
import { EmoteSheet } from '@/components/sheets/EmoteSheet';
import { MatchResultSheet } from '@/components/sheets/MatchResultSheet';
import { MenuSheet } from '@/components/sheets/MenuSheet';
import { SeerRevealModal } from '@/components/sheets/SeerRevealModal';
import { OFFICIAL_RULES } from '@/game/rules';
import type { ResultRow, ResultSummary } from '@/game/results';
import type { RoomSocketLike, RoomSocketOptions } from '@/net/RoomSocket';
import { GameScreen } from '@/screens/GameScreen';
import {
  createSessionStore,
  type ChallengeReveal,
  type SessionStore,
} from '@/store/session';
import { useSoundStore } from '@/store/sound';
import { useThemeStore } from '@/store/theme';
import { useWalletStore } from '@/store/wallet';
import { emptyWallet } from '@/storage/wallet';

let mockScheme: ColorSchemeName | null = 'light';

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockScheme,
}));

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

const noop = () => {};

function styleOf(node: {
  props: { style?: StyleProp<ViewStyle> };
}): ViewStyle & TextStyle {
  return (StyleSheet.flatten(node.props.style) ?? {}) as ViewStyle &
    TextStyle;
}

function childElements(node: TestInstance): TestInstance[] {
  return node.children.filter(
    (child): child is TestInstance => typeof child !== 'string',
  );
}

function walk(node: TestInstance, visit: (node: TestInstance) => void): void {
  visit(node);
  for (const child of childElements(node)) {
    walk(child, visit);
  }
}

function containsBackground(root: TestInstance, color: string): boolean {
  let found = false;
  walk(root, (node) => {
    if (styleOf(node).backgroundColor === color) {
      found = true;
    }
  });
  return found;
}

function findAncestor(
  node: TestInstance,
  predicate: (candidate: TestInstance) => boolean,
): TestInstance | null {
  let current: TestInstance | null = node.parent;
  while (current !== null) {
    if (predicate(current)) {
      return current;
    }
    current = current.parent;
  }
  return null;
}

const red5: Card = { id: 'red5', kind: 'number', color: 'red', value: 5 };
const red7: Card = { id: 'red7', kind: 'number', color: 'red', value: 7 };
const wild: Card = { id: 'wild', kind: 'wild', color: null, value: null };

const aya: RoomPlayerInfo = {
  id: 'p2',
  name: 'Aya',
  isHost: false,
  online: true,
  cardCount: 4,
  score: 0,
  walletPoints: 120,
};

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

function makeView(overrides: Partial<RoomView> = {}): RoomView {
  const players = overrides.players ?? [
    makePlayer('p1', 'A', { isHost: true, cardCount: 3 }),
    makePlayer('p2', 'Aya', { cardCount: 4 }),
  ];
  const game: PlayerGameView = {
    phase: 'playing',
    round: 1,
    dealerId: 'p1',
    currentPlayerId: 'p1',
    direction: 1,
    activeColor: 'red',
    topCard: red5,
    drawPileCount: 80,
    discardCount: 1,
    players: [
      { id: 'p1', name: 'A', cardCount: 3, score: 0 },
      { id: 'p2', name: 'Aya', cardCount: 4, score: 0 },
    ],
    you: {
      id: 'p1',
      hand: [red5, wild],
      playableCardIds: ['red5', 'wild'],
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
  };
  return {
    code: 'K7M2QX',
    phase: 'playing',
    hostId: 'p1',
    settings: { ...OFFICIAL_RULES },
    players,
    you: { id: 'p1', name: 'A', isHost: true },
    game,
    offlineWaitInMs: null,
    ...overrides,
  };
}

class FakeSocket implements RoomSocketLike {
  readonly options: RoomSocketOptions;
  readonly sent: ClientMessage[] = [];

  constructor(options: RoomSocketOptions) {
    this.options = options;
  }

  connect(): void {}

  send(message: ClientMessage): boolean {
    this.sent.push(message);
    return true;
  }

  close(): void {}

  dispose(): void {}

  setForeground(_foreground: boolean): void {}

  emitMessage(message: ServerMessage): void {
    this.options.onMessage(message);
  }

  emitStatus(status: 'open' | 'connecting' | 'reconnecting' | 'closed'): void {
    this.options.onStatus(status);
  }

  open(): void {
    this.options.onStatus('open');
  }
}

interface GameHarness {
  store: SessionStore;
  socket: FakeSocket;
}

function createConnectedStore(view: RoomView): GameHarness {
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

async function renderGame(view: RoomView) {
  const harness = createConnectedStore(view);
  const result = await render(<GameScreen store={harness.store} />, {
    wrapper: SafeAreaWrapper,
  });
  return { ...harness, ...result };
}

function makeSummary(overrides: Partial<ResultSummary> = {}): ResultSummary {
  const rows: ResultRow[] = [
    {
      playerId: 'p1',
      name: 'Aya',
      isWinner: true,
      remainingCards: [],
      handPoints: 0,
      totalScore: 55,
    },
    {
      playerId: 'p2',
      name: 'Yacine',
      isWinner: false,
      remainingCards: [red5, wild],
      handPoints: 55,
      totalScore: 0,
    },
  ];
  return {
    winnerId: 'p1',
    winnerName: 'Aya',
    roundPoints: 55,
    rows,
    ...overrides,
  };
}

function menuView(overrides: Partial<RoomView> = {}): RoomView {
  const players = overrides.players ?? [
    makePlayer('p1', 'Aya', { isHost: true }),
    makePlayer('p2', 'Yacine'),
  ];
  const youId = overrides.you?.id ?? 'p1';
  const youPlayer =
    players.find((player) => player.id === youId) ?? players[0];
  const host = players.find((player) => player.isHost) ?? players[0];
  if (youPlayer === undefined || host === undefined) {
    throw new Error('menuView requires at least one player');
  }
  return {
    code: 'K7M2QX',
    phase: 'playing',
    hostId: host.id,
    settings: { ...OFFICIAL_RULES },
    players,
    you: {
      id: youPlayer.id,
      name: youPlayer.name,
      isHost: youPlayer.isHost,
    },
    game: null,
    offlineWaitInMs: null,
    ...overrides,
  };
}

describe('dark mode game table, sheets, and GameScreen', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.clearAllMocks();
    mockScheme = 'light';
    useThemeStore.setState({ preference: 'system', hydrated: false });
    useWalletStore.setState({ points: 0, inventory: emptyWallet().inventory });
    useSoundStore.setState({ muted: false, hydrated: false });
  });

  afterEach(async () => {
    await act(async () => {
      useThemeStore.setState({ preference: 'system', hydrated: false });
    });
    await act(async () => {
      useWalletStore.setState({
        points: 0,
        inventory: emptyWallet().inventory,
      });
    });
    await act(async () => {
      useSoundStore.setState({ muted: false, hydrated: false });
    });
    await AsyncStorage.clear();
    mockScheme = 'light';
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('keeps card faces fixed while swapping the hard shadow to the dark shadow token', async () => {
    useThemeStore.setState({ preference: 'dark' });

    await render(
      <View>
        <CardView card={red7} testID="dark-card" />
        <CardBack testID="dark-back" />
      </View>,
    );

    const [cardShadow, cardFace] = childElements(
      screen.getByTestId('dark-card'),
    );
    expect(styleOf(cardShadow!)).toMatchObject({ backgroundColor: '#000000' });
    expect(styleOf(cardFace!)).toMatchObject({
      backgroundColor: '#E33D4A',
      borderColor: '#171717',
    });

    const [backShadow, backFace] = childElements(
      screen.getByTestId('dark-back'),
    );
    expect(styleOf(backShadow!)).toMatchObject({ backgroundColor: '#000000' });
    expect(styleOf(backFace!)).toMatchObject({
      backgroundColor: '#171717',
      borderColor: '#171717',
    });
  });

  it('themes TableCenter surfaces and counts in dark while keeping the Draw pill yellow', async () => {
    useThemeStore.setState({ preference: 'dark' });

    await render(
      <TableCenter
        topCard={red7}
        drawPileCount={42}
        activeColor="red"
        canDraw
        onDraw={noop}
      />,
    );

    expect(styleOf(screen.getByTestId('active-color-chip'))).toMatchObject({
      backgroundColor: '#24211C',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('Red'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(styleOf(screen.getByTestId('active-color-dot'))).toMatchObject({
      backgroundColor: '#E33D4A',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('42 cards'))).toMatchObject({
      color: 'rgba(242,235,221,0.62)',
    });

    expect(styleOf(screen.getByText('Draw'))).toMatchObject({
      backgroundColor: '#FFC71F',
      borderColor: '#171717',
      color: '#171717',
    });
  });

  it('keeps UNO button on-yellow contrast in arm mode and the fixed armed sticker in dark', async () => {
    useThemeStore.setState({ preference: 'dark' });

    const armView = await render(<UnoButton mode="arm" onPress={noop} />);
    const armButton = screen.getByTestId('uno-button');
    expect(styleOf(armButton)).toMatchObject({
      backgroundColor: '#FFC71F',
      borderColor: '#171717',
    });
    expect(styleOf(screen.getByText('UNO!'))).toMatchObject({
      color: '#171717',
    });
    expect(containsBackground(armButton.parent!, '#F0A000')).toBe(true);
    await armView.unmount();

    await render(<UnoButton mode="armed" onPress={noop} />);
    const armed = screen.getByTestId('uno-button');
    expect(styleOf(armed)).toMatchObject({
      backgroundColor: '#171717',
      borderColor: '#171717',
    });
    expect(styleOf(screen.getByText('UNO! called'))).toMatchObject({
      color: '#FFC71F',
    });
  });

  it('themes Seat labels in dark while keeping UNO sticker contrast and a primary Catch UNO button', async () => {
    useThemeStore.setState({ preference: 'dark' });

    const first = await render(
      <Seat
        player={aya}
        tintIndex={1}
        isCurrent={false}
        unoWindowOpen={false}
        canCatchUno={false}
        offlineWaitInMs={null}
        onCatchUno={noop}
      />,
    );
    expect(styleOf(screen.getByText('Aya'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('4'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(styleOf(screen.getByTestId('seat-points-p2'))).toMatchObject({
      backgroundColor: '#24211C',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('120 pts'))).toMatchObject({
      color: '#F2EBDD',
    });
    await first.unmount();

    const sticker = await render(
      <Seat
        player={{ ...aya, cardCount: 1 }}
        tintIndex={1}
        isCurrent={false}
        unoWindowOpen={false}
        canCatchUno={false}
        offlineWaitInMs={null}
        onCatchUno={noop}
      />,
    );
    expect(styleOf(screen.getByTestId('uno-sticker'))).toMatchObject({
      backgroundColor: '#FFC71F',
      borderColor: '#171717',
    });
    expect(styleOf(screen.getByText('UNO!'))).toMatchObject({
      color: '#171717',
    });
    await sticker.unmount();

    await render(
      <Seat
        player={{ ...aya, cardCount: 1 }}
        tintIndex={1}
        isCurrent={false}
        unoWindowOpen
        canCatchUno
        offlineWaitInMs={null}
        onCatchUno={noop}
      />,
    );
    const catchButton = screen.getByRole('button', {
      name: 'Catch UNO, Aya',
    });
    expect(styleOf(catchButton)).toMatchObject({
      backgroundColor: '#F2EBDD',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('Catch UNO!'))).toMatchObject({
      color: '#171717',
    });
    expect(catchButton.parent).not.toBeNull();
    expect(containsBackground(catchButton.parent!, '#F0A000')).toBe(true);
  });

  it('keeps the muted offline label on the current seat in light mode', async () => {
    await render(
      <Seat
        player={{ ...aya, online: false }}
        tintIndex={1}
        isCurrent
        unoWindowOpen={false}
        canCatchUno={false}
        offlineWaitInMs={null}
        onCatchUno={noop}
      />,
    );

    expect(styleOf(screen.getByText('offline'))).toMatchObject({
      color: 'rgba(23,23,23,0.55)',
    });
  });

  it('keeps the current-seat text in themed ink without a yellow highlight in dark', async () => {
    useThemeStore.setState({ preference: 'dark' });

    await render(
      <Seat
        player={{ ...aya, isHost: true, online: false }}
        tintIndex={1}
        isCurrent
        unoWindowOpen={false}
        canCatchUno={false}
        offlineWaitInMs={null}
        onCatchUno={noop}
      />,
    );

    expect(screen.queryByTestId('seat-highlight')).toBeNull();
    expect(styleOf(screen.getByText('Aya'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(styleOf(screen.getByTestId('host-star'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('offline'))).toMatchObject({
      color: 'rgba(242,235,221,0.62)',
    });
  });

  it('keeps PromptBar fixed yellow with dark ink in dark mode', async () => {
    useThemeStore.setState({ preference: 'dark' });

    await render(<PromptBar text="Your turn" />);

    const bar = screen.getByTestId('prompt-bar');
    expect(styleOf(bar)).toMatchObject({
      backgroundColor: '#FFC71F',
      borderColor: '#171717',
    });
    expect(styleOf(screen.getByText('Your turn'))).toMatchObject({
      color: '#171717',
    });
    expect(containsBackground(bar.parent!, '#171717')).toBe(true);
  });

  it('themes PenaltyBanner, PenaltyTray and Hand in dark without inverting yellow accents', async () => {
    useThemeStore.setState({ preference: 'dark' });

    const banner = await render(
      <PenaltyBanner text="+6 to Aya — stack or take" />,
    );
    const bannerNode = screen.getByTestId('penalty-banner');
    expect(styleOf(bannerNode)).toMatchObject({
      backgroundColor: '#24211C',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('+6 to Aya — stack or take'))).toMatchObject(
      { color: '#F2EBDD' },
    );
    const [accent] = childElements(bannerNode);
    expect(styleOf(accent!)).toMatchObject({
      backgroundColor: '#FFC71F',
      borderRightColor: '#171717',
    });
    expect(containsBackground(bannerNode.parent!, '#000000')).toBe(true);
    await banner.unmount();

    const tray = await render(
      <PenaltyTray
        count={6}
        challengeable
        canStack
        shieldCount={1}
        onAccept={noop}
        onChallenge={noop}
        onShield={noop}
      />,
    );
    const take = screen.getByTestId('take-penalty-button');
    expect(styleOf(take)).toMatchObject({
      backgroundColor: '#F2EBDD',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('Take +6'))).toMatchObject({
      color: '#171717',
    });
    expect(containsBackground(take.parent!, '#F0A000')).toBe(true);
    expect(containsBackground(screen.getByTestId('penalty-tray'), '#24211C')).toBe(
      true,
    );
    const challenge = screen.getByRole('button', { name: 'Challenge' });
    expect(styleOf(challenge)).toMatchObject({
      backgroundColor: '#24211C',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('Challenge'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('or stack a +2 / +4'))).toMatchObject({
      color: 'rgba(242,235,221,0.62)',
    });
    const shield = screen.getByRole('button', { name: 'Use Shield' });
    expect(styleOf(shield)).toMatchObject({
      backgroundColor: '#24211C',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('Shield (1)'))).toMatchObject({
      color: '#F2EBDD',
    });
    await tray.unmount();

    await render(
      <Hand
        hand={[red5]}
        playableIds={['red5']}
        selectedCardId={null}
        drawnCardId="red5"
        canPass
        disabled={false}
        onTapCard={noop}
        onPassTurn={noop}
      />,
    );
    expect(styleOf(screen.getByTestId('drawn-marker'))).toMatchObject({
      backgroundColor: '#FFC71F',
      borderColor: '#171717',
    });
    expect(styleOf(screen.getByText('+'))).toMatchObject({
      color: '#171717',
    });
    const pass = screen.getByTestId('pass-turn-button');
    expect(styleOf(pass)).toMatchObject({
      backgroundColor: '#24211C',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('Keep & pass'))).toMatchObject({
      color: '#F2EBDD',
    });
  });

  it('keeps yellow Catch UNO, Take +N and banner shadow in light mode', async () => {
    await render(
      <View>
        <Seat
          player={{ ...aya, cardCount: 1 }}
          tintIndex={1}
          isCurrent={false}
          unoWindowOpen
          canCatchUno
          offlineWaitInMs={null}
          onCatchUno={noop}
        />
        <PenaltyTray
          count={6}
          challengeable={false}
          canStack={false}
          shieldCount={0}
          onAccept={noop}
          onChallenge={noop}
          onShield={noop}
        />
        <PenaltyBanner text="+6 to Aya — stack or take" />
      </View>,
    );

    const catchButton = screen.getByRole('button', {
      name: 'Catch UNO, Aya',
    });
    expect(styleOf(catchButton)).toMatchObject({
      backgroundColor: '#FFC71F',
      borderColor: '#171717',
    });
    expect(styleOf(screen.getByText('Catch UNO!'))).toMatchObject({
      color: '#171717',
    });
    expect(containsBackground(catchButton.parent!, '#171717')).toBe(true);

    const take = screen.getByTestId('take-penalty-button');
    expect(styleOf(take)).toMatchObject({
      backgroundColor: '#FFC71F',
      borderColor: '#171717',
    });
    expect(styleOf(screen.getByText('Take +6'))).toMatchObject({
      color: '#171717',
    });
    expect(containsBackground(take.parent!, '#171717')).toBe(true);

    const bannerNode = screen.getByTestId('penalty-banner');
    expect(containsBackground(bannerNode.parent!, '#F0A000')).toBe(true);
  });

  it('themes ColorPickerSheet in dark while keeping suit dots fixed', async () => {
    useThemeStore.setState({ preference: 'dark' });

    const picker = await render(
      <ColorPickerSheet visible onPick={noop} onDismiss={noop} />,
    );
    const pickerTitle = screen.getByText('Choose a color');
    expect(styleOf(pickerTitle)).toMatchObject({ color: '#F2EBDD' });
    expect(
      findAncestor(
        pickerTitle,
        (node) => styleOf(node).backgroundColor === 'rgba(0,0,0,0.6)',
      ),
    ).not.toBeNull();
    expect(
      findAncestor(
        pickerTitle,
        (node) =>
          styleOf(node).backgroundColor === '#24211C' &&
          styleOf(node).borderColor === '#F2EBDD' &&
          styleOf(node).borderWidth === 2,
      ),
    ).not.toBeNull();
    const redButton = screen.getByRole('button', { name: 'Red' });
    expect(styleOf(redButton)).toMatchObject({
      backgroundColor: '#161513',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('Red'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(styleOf(screen.getByTestId('color-dot-red'))).toMatchObject({
      backgroundColor: '#E33D4A',
      borderColor: '#F2EBDD',
    });
    expect(containsBackground(redButton.parent!, '#000000')).toBe(true);
    await picker.unmount();
  });

  it('themes EmoteSheet and EmoteBubble in dark', async () => {
    useThemeStore.setState({ preference: 'dark' });

    const sheet = await render(
      <EmoteSheet visible onPick={noop} onClose={noop} />,
    );
    const title = screen.getByText('Emote');
    expect(styleOf(title)).toMatchObject({ color: '#F2EBDD' });
    expect(
      findAncestor(
        title,
        (node) => styleOf(node).backgroundColor === 'rgba(0,0,0,0.6)',
      ),
    ).not.toBeNull();
    expect(
      findAncestor(
        title,
        (node) =>
          styleOf(node).backgroundColor === '#24211C' &&
          styleOf(node).borderColor === '#F2EBDD' &&
          styleOf(node).borderWidth === 2,
      ),
    ).not.toBeNull();
    const middleFinger = screen.getByTestId('emote-middle_finger');
    expect(styleOf(middleFinger)).toMatchObject({
      backgroundColor: '#161513',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('🖕'))).toMatchObject({
      color: '#F2EBDD',
    });
    await sheet.unmount();

    await render(
      <EmoteBubble playerId="p2" playerName="Aya" emoteId="laugh" />,
    );
    const bubble = screen.getByTestId('emote-bubble-p2');
    expect(styleOf(screen.getByText('😂'))).toMatchObject({
      color: '#F2EBDD',
    });
    const pill = findAncestor(
      screen.getByText('😂'),
      (node) =>
        styleOf(node).backgroundColor === '#24211C' &&
        styleOf(node).borderColor === '#F2EBDD' &&
        styleOf(node).borderWidth === 2,
    );
    expect(pill).not.toBeNull();
    expect(pill).not.toBe(bubble);
    expect(containsBackground(bubble, '#000000')).toBe(true);
  });

  it('themes ChallengeRevealModal and match result sheet in dark', async () => {
    useThemeStore.setState({ preference: 'dark' });

    const reveal: ChallengeReveal = {
      challengerId: 'p1',
      sourceId: 'p2',
      guilty: true,
      drawn: 4,
    };
    const revealView = await render(
      <ChallengeRevealModal
        reveal={reveal}
        sourceName="Aya"
        onClose={noop}
      />,
    );
    const revealTitle = screen.getByText('Challenge!');
    expect(styleOf(revealTitle)).toMatchObject({ color: '#F2EBDD' });
    expect(
      findAncestor(
        revealTitle,
        (node) => styleOf(node).backgroundColor === 'rgba(0,0,0,0.6)',
      ),
    ).not.toBeNull();
    expect(styleOf(screen.getByText('Guilty — Aya draws 4'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(screen.queryByTestId('reveal-card-red2')).toBeNull();
    await revealView.unmount();

    const summary = makeSummary();
    await render(
      <MatchResultSheet
        summary={summary}
        emotes={[{ id: 1, playerId: 'p2', emoteId: 'laugh' }]}
        onSendEmote={() => true}
        onMenu={noop}
        onRequestLeave={noop}
        onRematch={noop}
        onBackToLobby={noop}
      />,
    );
    expect(styleOf(screen.getByTestId('sheet-backdrop'))).toMatchObject({
      backgroundColor: 'rgba(0,0,0,0.6)',
    });
    expect(styleOf(screen.getByText('Aya wins!'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(styleOf(screen.getByTestId('match-row-p1'))).toMatchObject({
      backgroundColor: '#24211C',
      borderColor: '#F0A000',
    });
    expect(styleOf(screen.getByTestId('match-row-p2'))).toMatchObject({
      backgroundColor: '#161513',
      borderColor: '#F2EBDD',
    });
    const resultEmoteButton = screen.getByTestId('result-emote-button');
    expect(styleOf(resultEmoteButton)).toMatchObject({
      backgroundColor: '#24211C',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(within(resultEmoteButton).getByText('☺'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(
      styleOf(
        within(screen.getByTestId('match-row-p2')).getByText('😂'),
      ),
    ).toMatchObject({ color: '#F2EBDD' });
  });

  it('themes MenuSheet in dark and toggles appearance live without dismissing the sheet', async () => {
    useThemeStore.setState({ preference: 'dark' });
    const onDismiss = jest.fn();

    await render(
      <MenuSheet
        visible
        view={menuView()}
        onCopyCode={noop}
        onRemovePlayer={noop}
        onBackToLobby={noop}
        onForfeit={noop}
        onLeave={noop}
        onCloseRoom={noop}
        onDismiss={onDismiss}
        seerCount={0}
        onUseSeer={noop}
      />,
    );

    const isDarkPanel = (node: TestInstance): boolean =>
      styleOf(node).backgroundColor === '#24211C' &&
      styleOf(node).borderColor === '#F2EBDD' &&
      styleOf(node).borderWidth === 2;
    const isLightPanel = (node: TestInstance): boolean =>
      styleOf(node).backgroundColor === '#FFFDF6' &&
      styleOf(node).borderColor === '#171717' &&
      styleOf(node).borderWidth === 2;

    const title = screen.getByText('Menu');
    expect(findAncestor(title, isDarkPanel)).not.toBeNull();
    expect(
      findAncestor(
        title,
        (node) => styleOf(node).backgroundColor === 'rgba(0,0,0,0.6)',
      ),
    ).not.toBeNull();
    expect(screen.getByText('Rules in play')).toBeOnTheScreen();
    expect(screen.getByText('Appearance')).toBeOnTheScreen();
    const forfeit = screen.getByRole('button', { name: 'Forfeit' });
    expect(styleOf(forfeit)).toMatchObject({
      backgroundColor: '#24211C',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('Forfeit'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(screen.getByRole('button', { name: 'System' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Light' })).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Dark' }).props.accessibilityState,
    ).toMatchObject({ selected: true });
    expect(screen.getByTestId('sound-toggle')).toBeOnTheScreen();
    expect(styleOf(screen.getByTestId('sound-toggle'))).toMatchObject({
      backgroundColor: '#24211C',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('Sound'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(
      styleOf(screen.getByRole('button', { name: 'Sound on' })),
    ).toMatchObject({ backgroundColor: '#F2EBDD' });
    expect(styleOf(screen.getByText('On'))).toMatchObject({
      color: '#171717',
    });
    expect(styleOf(screen.getByText('Off'))).toMatchObject({
      color: '#F2EBDD',
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Light' }));
    await act(async () => {});
    expect(useThemeStore.getState().preference).toBe('light');
    expect(onDismiss).not.toHaveBeenCalled();
    const lightTitle = screen.getByText('Menu');
    expect(lightTitle).toBeOnTheScreen();
    expect(screen.getByText('Rules in play')).toBeOnTheScreen();
    expect(findAncestor(lightTitle, isLightPanel)).not.toBeNull();
    expect(findAncestor(lightTitle, isDarkPanel)).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Light' }).props.accessibilityState,
    ).toMatchObject({ selected: true });

    await fireEvent.press(screen.getByRole('button', { name: 'Dark' }));
    await act(async () => {});
    expect(useThemeStore.getState().preference).toBe('dark');
    expect(onDismiss).not.toHaveBeenCalled();
    expect(findAncestor(screen.getByText('Menu'), isDarkPanel)).not.toBeNull();
  });

  it('themes MenuSheet Items and SeerRevealModal in dark', async () => {
    useThemeStore.setState({ preference: 'dark' });

    const menu = await render(
      <MenuSheet
        visible
        view={menuView()}
        onCopyCode={noop}
        onRemovePlayer={noop}
        onBackToLobby={noop}
        onForfeit={noop}
        onLeave={noop}
        onCloseRoom={noop}
        onDismiss={noop}
        seerCount={2}
        onUseSeer={noop}
      />,
    );
    expect(styleOf(screen.getByText('Items'))).toMatchObject({
      color: '#F2EBDD',
    });
    const useSeer = screen.getByRole('button', { name: 'Use Seer' });
    expect(styleOf(useSeer)).toMatchObject({
      backgroundColor: '#24211C',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('Use Seer (2)'))).toMatchObject({
      color: '#F2EBDD',
    });
    await menu.unmount();

    await render(
      <SeerRevealModal
        players={[
          { playerId: 'p2', name: 'Aya', cards: [red5, wild] },
        ]}
        onClose={noop}
      />,
    );
    const title = screen.getByText('Seer');
    expect(styleOf(title)).toMatchObject({ color: '#F2EBDD' });
    expect(
      findAncestor(
        title,
        (node) => styleOf(node).backgroundColor === 'rgba(0,0,0,0.6)',
      ),
    ).not.toBeNull();
    expect(
      findAncestor(
        title,
        (node) =>
          styleOf(node).backgroundColor === '#24211C' &&
          styleOf(node).borderColor === '#F2EBDD' &&
          styleOf(node).borderWidth === 2,
      ),
    ).not.toBeNull();
    expect(styleOf(screen.getByText('Aya'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(screen.getByLabelText('Red 5')).toBeOnTheScreen();
    expect(screen.getByLabelText('Wild')).toBeOnTheScreen();
  });

  it('themes GameScreen surfaces in dark and keeps gameplay interactions working', async () => {
    useThemeStore.setState({ preference: 'dark' });
    useWalletStore.setState({ points: 250 });
    const { socket } = await renderGame(makeView());

    const paper = screen.getByTestId('paper-dots').parent;
    expect(paper).not.toBeNull();
    expect(styleOf(paper!)).toMatchObject({ backgroundColor: '#161513' });
    expect(styleOf(screen.getByText('Aya'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('You'))).toMatchObject({
      color: '#F2EBDD',
    });
    expect(styleOf(screen.getByTestId('self-card-count'))).toMatchObject({
      color: '#F2EBDD',
    });
    const selfWallet = screen.getByTestId('self-wallet-points');
    expect(styleOf(selfWallet)).toMatchObject({ color: '#F2EBDD' });
    expect(
      findAncestor(
        selfWallet,
        (node) =>
          styleOf(node).backgroundColor === '#24211C' &&
          styleOf(node).borderColor === '#F2EBDD',
      ),
    ).not.toBeNull();
    expect(styleOf(screen.getByTestId('active-color-chip'))).toMatchObject({
      backgroundColor: '#24211C',
      borderColor: '#F2EBDD',
    });

    const menuButton = screen.getByRole('button', { name: 'Menu' });
    expect(styleOf(menuButton)).toMatchObject({
      backgroundColor: '#F2EBDD',
      borderColor: '#F2EBDD',
    });
    expect(styleOf(screen.getByText('⋯'))).toMatchObject({
      color: '#171717',
    });
    expect(containsBackground(menuButton.parent!, '#F0A000')).toBe(true);

    const emoteButton = screen.getByRole('button', { name: 'Emotes' });
    expect(styleOf(emoteButton)).toMatchObject({
      backgroundColor: '#F2EBDD',
      borderColor: '#F2EBDD',
    });
    expect(containsBackground(emoteButton.parent!, '#F0A000')).toBe(true);

    const prompt = screen.getByTestId('prompt-bar');
    expect(styleOf(prompt)).toMatchObject({
      backgroundColor: '#FFC71F',
      borderColor: '#171717',
    });
    expect(styleOf(screen.getByText('Your turn — play a card or draw'))).toMatchObject({
      color: '#171717',
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Draw a card' }));
    expect(socket.sent).toEqual([
      { t: 'action', action: { type: 'drawCard' } },
    ]);

    const redCard = screen.getByTestId('hand-card-red5');
    await fireEvent.press(redCard);
    await fireEvent.press(redCard);
    expect(socket.sent).toEqual([
      { t: 'action', action: { type: 'drawCard' } },
      { t: 'action', action: { type: 'playCard', cardId: 'red5' } },
    ]);
  });

  it('paints the GameScreen reconnect scrim with the dark scrim token', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(10_000);
    useThemeStore.setState({ preference: 'dark' });
    const rendered = await renderGame(makeView());
    try {
      await act(async () => {
        rendered.socket.emitStatus('reconnecting');
      });
      expect(screen.queryByTestId('reconnect-scrim')).toBeNull();

      await act(async () => {
        jest.advanceTimersByTime(3_000);
      });

      const scrim = screen.getByTestId('reconnect-scrim');
      expect(styleOf(scrim)).toMatchObject({
        backgroundColor: 'rgba(0,0,0,0.6)',
      });
      expect(containsBackground(scrim, '#24211C')).toBe(true);
      expect(
        styleOf(within(scrim).getByText('Reconnecting…')),
      ).toMatchObject({ color: '#F2EBDD' });
    } finally {
      await rendered.unmount();
      jest.useRealTimers();
    }
  });
});

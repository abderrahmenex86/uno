import * as Clipboard from 'expo-clipboard';
import * as ExpoAudio from 'expo-audio';
import type { AudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import {
  AccessibilityInfo,
  AppState,
  BackHandler,
  type AppStateStatus,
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
  Card,
  ClientMessage,
  PlayerGameView,
  PublicEvent,
  RoomPlayerInfo,
  RoomView,
  ServerMessage,
} from '@uno/protocol';

import type { RoomSocketLike, RoomSocketOptions } from '@/net/RoomSocket';
import { GameScreen } from '@/screens/GameScreen';
import { OFFICIAL_RULES } from '@/game/rules';
import { createSessionStore, type SessionStore } from '@/store/session';
import { useSoundStore } from '@/store/sound';
import { useWalletStore } from '@/store/wallet';
import { emptyWallet } from '@/storage/wallet';

jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn().mockResolvedValue(true),
}));

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn().mockResolvedValue(undefined),
  notificationAsync: jest.fn().mockResolvedValue(undefined),
  selectionAsync: jest.fn().mockResolvedValue(undefined),
  ImpactFeedbackStyle: { Light: 'Light' },
  NotificationFeedbackType: { Success: 'Success', Warning: 'Warning' },
}));

jest.mock('@/assets/sounds/select.wav', () => 'select');
jest.mock('@/assets/sounds/play.wav', () => 'play');
jest.mock('@/assets/sounds/draw.wav', () => 'draw');
jest.mock('@/assets/sounds/turn.wav', () => 'turn');
jest.mock('@/assets/sounds/uno.wav', () => 'uno');
jest.mock('@/assets/sounds/win.wav', () => 'win');
jest.mock('@/assets/sounds/warning.wav', () => 'warning');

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

const red5: Card = { id: 'red5', kind: 'number', color: 'red', value: 5 };
const wild: Card = { id: 'wild', kind: 'wild', color: null, value: null };
const blueSkip: Card = {
  id: 'blueSkip',
  kind: 'skip',
  color: 'blue',
  value: null,
};
const red2: Card = { id: 'red2', kind: 'number', color: 'red', value: 2 };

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

type YouView = PlayerGameView['you'];

function makeYou(overrides: Partial<YouView> = {}): YouView {
  return {
    id: 'p1',
    hand: [red5, wild, blueSkip],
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
    topCard: red5,
    drawPileCount: 80,
    discardCount: 1,
    players: [
      { id: 'p1', name: 'A', cardCount: 3, score: 0 },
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

interface ViewOverrides extends Partial<RoomView> {
  gameOverride?: Partial<PlayerGameView>;
}

function makeView({
  gameOverride,
  players,
  ...overrides
}: ViewOverrides = {}): RoomView {
  const playerList = players ?? [
    makePlayer('p1', 'A', { isHost: true, cardCount: 3 }),
    makePlayer('p2', 'Aya', { cardCount: 4 }),
  ];
  const youId = overrides.you?.id ?? 'p1';
  const youPlayer =
    playerList.find((player) => player.id === youId) ?? playerList[0];
  const host = playerList.find((player) => player.isHost) ?? playerList[0];
  if (youPlayer === undefined || host === undefined) {
    throw new Error('makeView requires at least one player');
  }
  const game =
    overrides.game === undefined
      ? makeGame(gameOverride)
      : overrides.game;
  return {
    code: 'K7M2QX',
    phase: 'playing',
    hostId: host.id,
    settings: { ...OFFICIAL_RULES },
    players: playerList.map((player) => ({ ...player })),
    you: {
      id: youPlayer.id,
      name: youPlayer.name,
      isHost: youPlayer.isHost,
    },
    game,
    offlineWaitInMs: null,
    ...overrides,
  };
}

function drawOnlyView(): RoomView {
  return makeView({
    gameOverride: {
      you: makeYou({ hand: [blueSkip], playableCardIds: [], canDraw: true }),
    },
  });
}

function matchOverView(matchWinnerId: 'p1' | 'p2' = 'p1'): RoomView {
  const p1Wins = matchWinnerId === 'p1';
  return makeView({
    phase: 'matchOver',
    gameOverride: {
      phase: 'matchOver',
      roundResult: {
        round: 1,
        winnerId: matchWinnerId,
        roundPoints: 55,
        scores: p1Wins ? { p1: 55, p2: 0 } : { p1: 0, p2: 55 },
        hands: {
          p1: p1Wins ? [] : [red5, wild],
          p2: p1Wins ? [red5, wild] : [],
        },
        matchWinnerId,
      },
    },
  });
}

function makeSoundPlayerStub(cue: string) {
  return {
    seekTo: jest.fn(async (_seconds: number) => {}),
    play: jest.fn(() => {
      playedSoundCues.push(cue);
    }),
    pause: jest.fn(),
    remove: jest.fn(),
  };
}

type SoundPlayerStub = ReturnType<typeof makeSoundPlayerStub>;
const soundPlayers = new Map<string, SoundPlayerStub>();
const playedSoundCues: string[] = [];

function getSoundPlayer(cue: string): SoundPlayerStub {
  const existing = soundPlayers.get(cue);
  if (existing !== undefined) {
    return existing;
  }
  const created = makeSoundPlayerStub(cue);
  soundPlayers.set(cue, created);
  return created;
}

function clearSoundCalls(): void {
  playedSoundCues.length = 0;
  for (const player of soundPlayers.values()) {
    player.seekTo.mockClear();
    player.play.mockClear();
    player.pause.mockClear();
    player.remove.mockClear();
  }
  jest.mocked(ExpoAudio.createAudioPlayer).mockClear();
}

class FakeSocket implements RoomSocketLike {
  readonly options: RoomSocketOptions;
  readonly sent: ClientMessage[] = [];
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
    return true;
  }

  close(): void {
    this.closed += 1;
  }

  dispose(): void {
    this.disposed += 1;
    this.closed += 1;
  }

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

interface Harness {
  store: SessionStore;
  socket: FakeSocket;
  seq(): number;
}

function createConnectedStore(view: RoomView): Harness {
  const sockets: FakeSocket[] = [];
  let seq = 1;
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
  socket.emitMessage({ t: 'joined', token: 'tok-1', seq, view });
  return {
    store,
    socket,
    seq: () => {
      seq += 1;
      return seq;
    },
  };
}

async function renderGame(
  view: RoomView,
  options: { training?: boolean } = {},
) {
  const harness = createConnectedStore(view);
  const result = await render(
    <GameScreen store={harness.store} training={options.training} />,
    {
      wrapper: SafeAreaWrapper,
    },
  );
  return { ...harness, ...result };
}

async function deliverState(
  harness: Pick<Harness, 'socket' | 'seq'>,
  view: RoomView,
  events: PublicEvent[] = [],
) {
  const seq = harness.seq();
  await act(async () => {
    harness.socket.emitMessage({ t: 'state', seq, view, events });
  });
}

function promptLabel(): string | undefined {
  return screen.getByTestId('prompt-bar').props.accessibilityLabel as
    | string
    | undefined;
}

function setWalletInventory(
  items: Partial<Record<'seer' | 'shield', number>>,
): void {
  useWalletStore.setState({
    inventory: { ...emptyWallet().inventory, ...items },
  });
}

type AppStateChangeListener = (state: AppStateStatus) => void;
let appStateListeners: AppStateChangeListener[] = [];

function mockAppState(initial: AppStateStatus = 'active'): void {
  appStateListeners = [];
  AppState.currentState = initial;
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_type, handler) => {
      const listener: AppStateChangeListener = handler;
      appStateListeners.push(listener);
      return {
        remove: jest.fn(() => {
          const index = appStateListeners.indexOf(listener);
          if (index >= 0) {
            appStateListeners.splice(index, 1);
          }
        }),
      } as unknown as ReturnType<typeof AppState.addEventListener>;
    });
}

async function emitAppState(next: AppStateStatus): Promise<void> {
  AppState.currentState = next;
  await act(async () => {
    for (const listener of [...appStateListeners]) {
      listener(next);
    }
  });
}

describe('GameScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(Clipboard.setStringAsync).mockResolvedValue(true);
    jest.mocked(AccessibilityInfo.isReduceMotionEnabled).mockResolvedValue(false);
    mockAppState('active');
    useWalletStore.setState({ points: 0, inventory: emptyWallet().inventory });
    useSoundStore.setState({ muted: false, hydrated: false });
    playedSoundCues.length = 0;
    jest.mocked(ExpoAudio.createAudioPlayer).mockImplementation((source) => {
      const cue = typeof source === 'string' ? source : String(source);
      return getSoundPlayer(cue) as unknown as AudioPlayer;
    });
    for (const player of soundPlayers.values()) {
      player.seekTo.mockClear();
      player.play.mockClear();
      player.pause.mockClear();
      player.remove.mockClear();
    }
  });

  afterEach(async () => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    appStateListeners = [];
    AppState.currentState = 'active';
    await act(async () => {
      useWalletStore.setState({
        points: 0,
        inventory: emptyWallet().inventory,
      });
      useSoundStore.setState({ muted: false, hydrated: false });
    });
  });

  it('nudges haptics every 2 seconds while a draw is required and clears on unmount', async () => {
    jest.useFakeTimers();
    const selectionAsync = jest.mocked(Haptics.selectionAsync);
    try {
      const { unmount } = await renderGame(drawOnlyView());

      await act(async () => {
        jest.advanceTimersByTime(1_999);
      });
      expect(selectionAsync).not.toHaveBeenCalled();

      await act(async () => {
        jest.advanceTimersByTime(1);
      });
      expect(selectionAsync).toHaveBeenCalledTimes(1);

      await act(async () => {
        jest.advanceTimersByTime(2_000);
      });
      expect(selectionAsync).toHaveBeenCalledTimes(2);

      await act(async () => {
        jest.advanceTimersByTime(2_000);
      });
      expect(selectionAsync).toHaveBeenCalledTimes(3);

      await unmount();
      await act(async () => {
        jest.advanceTimersByTime(4_000);
      });
      expect(selectionAsync).toHaveBeenCalledTimes(3);
    } finally {
      jest.useRealTimers();
    }
  });

  it('starts and stops the draw nudge as playable cards and phase change', async () => {
    jest.useFakeTimers();
    const selectionAsync = jest.mocked(Haptics.selectionAsync);
    try {
      const { socket, seq, unmount } = await renderGame(drawOnlyView());

      await act(async () => {
        jest.advanceTimersByTime(2_000);
      });
      expect(selectionAsync).toHaveBeenCalledTimes(1);

      await deliverState(
        { socket, seq },
        makeView({
          gameOverride: {
            you: makeYou({
              hand: [red5],
              playableCardIds: ['red5'],
              canDraw: true,
            }),
          },
        }),
      );
      await act(async () => {
        jest.advanceTimersByTime(4_000);
      });
      expect(selectionAsync).toHaveBeenCalledTimes(1);

      await deliverState({ socket, seq }, drawOnlyView());
      await act(async () => {
        jest.advanceTimersByTime(2_000);
      });
      expect(selectionAsync).toHaveBeenCalledTimes(2);

      await deliverState(
        { socket, seq },
        makeView({
          gameOverride: {
            you: makeYou({
              hand: [blueSkip],
              playableCardIds: [],
              canDraw: false,
            }),
          },
        }),
      );
      await act(async () => {
        jest.advanceTimersByTime(4_000);
      });
      expect(selectionAsync).toHaveBeenCalledTimes(2);

      await deliverState({ socket, seq }, drawOnlyView());
      await act(async () => {
        jest.advanceTimersByTime(2_000);
      });
      expect(selectionAsync).toHaveBeenCalledTimes(3);

      await deliverState(
        { socket, seq },
        makeView({
          phase: 'roundOver',
          gameOverride: {
            phase: 'roundOver',
            you: makeYou({
              hand: [blueSkip],
              playableCardIds: [],
              canDraw: true,
            }),
          },
        }),
      );
      await act(async () => {
        jest.advanceTimersByTime(4_000);
      });
      expect(selectionAsync).toHaveBeenCalledTimes(3);

      await unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not nudge when playable cards exist or canDraw is false', async () => {
    jest.useFakeTimers();
    const selectionAsync = jest.mocked(Haptics.selectionAsync);
    try {
      const playable = await renderGame(makeView());
      await act(async () => {
        jest.advanceTimersByTime(6_000);
      });
      expect(selectionAsync).not.toHaveBeenCalled();
      await playable.unmount();

      const cannotDraw = await renderGame(
        makeView({
          gameOverride: {
            you: makeYou({ playableCardIds: [], canDraw: false }),
          },
        }),
      );
      await act(async () => {
        jest.advanceTimersByTime(6_000);
      });
      expect(selectionAsync).not.toHaveBeenCalled();
      await cannotDraw.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not nudge while disconnected and resumes after reconnecting', async () => {
    jest.useFakeTimers();
    const selectionAsync = jest.mocked(Haptics.selectionAsync);
    try {
      const { socket, seq, unmount } = await renderGame(drawOnlyView());

      await act(async () => {
        jest.advanceTimersByTime(2_000);
      });
      expect(selectionAsync).toHaveBeenCalledTimes(1);

      await act(async () => {
        socket.emitStatus('reconnecting');
      });
      await act(async () => {
        jest.advanceTimersByTime(4_000);
      });
      expect(selectionAsync).toHaveBeenCalledTimes(1);

      await act(async () => {
        socket.emitStatus('open');
        socket.emitMessage({
          t: 'joined',
          token: 'tok-1',
          seq: seq(),
          view: drawOnlyView(),
        });
      });
      await act(async () => {
        jest.advanceTimersByTime(2_000);
      });
      expect(selectionAsync).toHaveBeenCalledTimes(2);

      await act(async () => {
        socket.emitStatus('reconnecting');
      });
      await unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not nudge when reduce motion is enabled', async () => {
    jest.useFakeTimers();
    const selectionAsync = jest.mocked(Haptics.selectionAsync);
    jest
      .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
      .mockResolvedValue(true);
    try {
      const { unmount } = await renderGame(drawOnlyView());
      await act(async () => {
        await Promise.resolve();
      });
      await act(async () => {
        jest.advanceTimersByTime(6_000);
      });
      expect(selectionAsync).not.toHaveBeenCalled();
      await unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('pauses the draw nudge while backgrounded and resumes on foreground', async () => {
    jest.useFakeTimers();
    AppState.currentState = 'background';
    const selectionAsync = jest.mocked(Haptics.selectionAsync);
    try {
      const { unmount } = await renderGame(drawOnlyView());

      await act(async () => {
        jest.advanceTimersByTime(6_000);
      });
      expect(selectionAsync).not.toHaveBeenCalled();

      await emitAppState('active');
      await act(async () => {
        jest.advanceTimersByTime(1_999);
      });
      expect(selectionAsync).not.toHaveBeenCalled();
      await act(async () => {
        jest.advanceTimersByTime(1);
      });
      expect(selectionAsync).toHaveBeenCalledTimes(1);

      await emitAppState('background');
      await act(async () => {
        jest.advanceTimersByTime(6_000);
      });
      expect(selectionAsync).toHaveBeenCalledTimes(1);

      await emitAppState('active');
      await act(async () => {
        jest.advanceTimersByTime(2_000);
      });
      expect(selectionAsync).toHaveBeenCalledTimes(2);
      await unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('plays select on first card tap and play only when the server event arrives', async () => {
    const { socket, seq } = await renderGame(makeView());
    clearSoundCalls();

    const redCard = screen.getByTestId('hand-card-red5');
    await fireEvent.press(redCard);
    expect(playedSoundCues).toEqual(['select']);

    clearSoundCalls();
    await fireEvent.press(redCard);
    expect(socket.sent).toEqual([
      { t: 'action', action: { type: 'playCard', cardId: 'red5' } },
    ]);
    expect(playedSoundCues).toEqual([]);

    await deliverState(
      { socket, seq },
      makeView({ gameOverride: { currentPlayerId: 'p2' } }),
      [{ type: 'cardPlayed', playerId: 'p1', card: red5 }],
    );
    expect(playedSoundCues).toEqual(['play']);
  });

  it('plays play, draw, and uno once per event frame and skips cues while disconnected', async () => {
    const { socket, seq } = await renderGame(makeView());
    clearSoundCalls();

    await deliverState(
      { socket, seq },
      makeView({ gameOverride: { currentPlayerId: 'p2' } }),
      [
        { type: 'cardPlayed', playerId: 'p2', card: red5 },
        { type: 'cardPlayed', playerId: 'p1', card: red5 },
        {
          type: 'cardStacked',
          playerId: 'p2',
          card: blueSkip,
          count: 2,
          topKind: 'draw2',
        },
        { type: 'cardsDrawn', playerId: 'p2', count: 2 },
        { type: 'penaltyAccepted', playerId: 'p2', count: 2 },
        { type: 'unoCalled', playerId: 'p2' },
        { type: 'unoCaught', targetId: 'p2', catcherId: 'p1', count: 2 },
      ],
    );
    expect(playedSoundCues).toEqual(['play', 'draw', 'uno']);

    await act(async () => {
      socket.emitStatus('reconnecting');
    });
    clearSoundCalls();
    await deliverState(
      { socket, seq },
      makeView({ gameOverride: { currentPlayerId: 'p2' } }),
      [{ type: 'cardPlayed', playerId: 'p2', card: red5 }],
    );
    expect(playedSoundCues).toEqual([]);
  });

  it('plays turn after initial mount when a new local decision arrives, not on mount, repeated frames, or in-turn action flags', async () => {
    const { socket, seq } = await renderGame(makeView());
    expect(playedSoundCues).toEqual([]);

    await deliverState({ socket, seq }, makeView());
    expect(playedSoundCues).toEqual([]);

    await deliverState(
      { socket, seq },
      makeView({ gameOverride: { currentPlayerId: 'p2' } }),
    );
    expect(playedSoundCues).toEqual([]);

    await deliverState({ socket, seq }, makeView());
    expect(playedSoundCues).toEqual(['turn']);

    await deliverState({ socket, seq }, makeView());
    expect(playedSoundCues).toEqual(['turn']);

    await deliverState(
      { socket, seq },
      makeView({
        gameOverride: {
          you: makeYou({
            drawnCardId: 'red5',
            canPass: true,
            playableCardIds: ['wild'],
          }),
        },
      }),
    );
    expect(playedSoundCues).toEqual(['turn']);
  });

  it('does not replay the turn cue when drawing on your own turn', async () => {
    const { socket, seq } = await renderGame(makeView());
    await deliverState(
      { socket, seq },
      makeView({ gameOverride: { currentPlayerId: 'p2' } }),
    );
    await deliverState({ socket, seq }, makeView());
    expect(playedSoundCues).toEqual(['turn']);
    clearSoundCalls();

    await deliverState(
      { socket, seq },
      makeView({
        gameOverride: {
          you: makeYou({
            hand: [red5, red2],
            playableCardIds: ['red5'],
            canDraw: false,
            canPass: true,
            drawnCardId: 'red2',
          }),
        },
      }),
      [{ type: 'cardsDrawn', playerId: 'p1', count: 1 }],
    );
    expect(playedSoundCues).toEqual(['draw']);
  });

  it('suppresses event, turn, and warning cues while backgrounded and does not replay them on foreground', async () => {
    const { socket, seq } = await renderGame(makeView());
    clearSoundCalls();
    jest.mocked(Haptics.notificationAsync).mockClear();

    await emitAppState('background');
    await deliverState(
      { socket, seq },
      makeView({ gameOverride: { currentPlayerId: 'p2' } }),
      [
        { type: 'cardPlayed', playerId: 'p2', card: red5 },
        {
          type: 'challengeResolved',
          challengerId: 'p1',
          sourceId: 'p2',
          guilty: false,
          drawn: 4,
        },
      ],
    );
    expect(playedSoundCues).toEqual([]);
    expect(jest.mocked(Haptics.notificationAsync)).not.toHaveBeenCalled();

    await deliverState({ socket, seq }, makeView());
    expect(playedSoundCues).toEqual([]);

    await emitAppState('active');
    expect(playedSoundCues).toEqual([]);
    expect(jest.mocked(Haptics.notificationAsync)).not.toHaveBeenCalled();

    clearSoundCalls();
    await deliverState(
      { socket, seq },
      makeView({ gameOverride: { currentPlayerId: 'p2' } }),
      [{ type: 'cardPlayed', playerId: 'p2', card: red5 }],
    );
    expect(playedSoundCues).toEqual(['play']);

    await deliverState({ socket, seq }, makeView());
    expect(playedSoundCues).toEqual(['play', 'turn']);
  });

  it('suppresses the win cue while backgrounded and does not replay it on foreground', async () => {
    const { socket, seq } = await renderGame(makeView());
    clearSoundCalls();
    jest.mocked(Haptics.notificationAsync).mockClear();

    await emitAppState('background');
    await deliverState({ socket, seq }, matchOverView('p1'));
    expect(playedSoundCues).toEqual([]);
    expect(jest.mocked(Haptics.notificationAsync)).not.toHaveBeenCalled();

    await emitAppState('active');
    expect(playedSoundCues).toEqual([]);
    expect(jest.mocked(Haptics.notificationAsync)).not.toHaveBeenCalled();
  });

  it('does not play turn while disconnected', async () => {
    const { socket, seq } = await renderGame(makeView());
    await act(async () => {
      socket.emitStatus('reconnecting');
    });
    await deliverState(
      { socket, seq },
      makeView({ gameOverride: { currentPlayerId: 'p2' } }),
    );
    await deliverState({ socket, seq }, makeView());
    expect(playedSoundCues).toEqual([]);
  });

  it('plays win once when the local player wins the match, including under reduced motion', async () => {
    jest
      .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
      .mockResolvedValue(true);
    const { socket, seq } = await renderGame(makeView());
    await act(async () => {
      await Promise.resolve();
    });
    clearSoundCalls();
    jest.mocked(Haptics.notificationAsync).mockClear();

    await deliverState({ socket, seq }, matchOverView('p1'));
    expect(playedSoundCues).toEqual(['win']);
    expect(jest.mocked(Haptics.notificationAsync)).not.toHaveBeenCalled();

    await deliverState({ socket, seq }, matchOverView('p1'));
    expect(playedSoundCues).toEqual(['win']);
  });

  it('does not play win when another player wins the match', async () => {
    const first = await renderGame(matchOverView('p1'));
    expect(playedSoundCues).toEqual(['win']);
    clearSoundCalls();
    await first.unmount();
    await renderGame(matchOverView('p2'));
    expect(playedSoundCues).not.toContain('win');
  });

  it('plays warning alongside the warning haptic for a failed challenge', async () => {
    const { socket, seq } = await renderGame(makeView());
    clearSoundCalls();
    jest.mocked(Haptics.notificationAsync).mockClear();

    await deliverState({ socket, seq }, makeView(), [
      {
        type: 'challengeResolved',
        challengerId: 'p1',
        sourceId: 'p2',
        guilty: false,
        drawn: 4,
      },
    ]);
    expect(playedSoundCues).toEqual(['warning']);
    expect(jest.mocked(Haptics.notificationAsync)).toHaveBeenCalledWith(
      Haptics.NotificationFeedbackType.Warning,
    );
  });

  it('plays warning under reduced motion while skipping the warning haptic', async () => {
    jest
      .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
      .mockResolvedValue(true);
    const { socket, seq } = await renderGame(makeView());
    await act(async () => {
      await Promise.resolve();
    });
    clearSoundCalls();
    jest.mocked(Haptics.notificationAsync).mockClear();

    await deliverState({ socket, seq }, makeView(), [
      {
        type: 'challengeResolved',
        challengerId: 'p1',
        sourceId: 'p2',
        guilty: false,
        drawn: 4,
      },
    ]);
    expect(playedSoundCues).toEqual(['warning']);
    expect(jest.mocked(Haptics.notificationAsync)).not.toHaveBeenCalled();
  });

  it('suppresses cues immediately when muted and resumes after unmuting', async () => {
    const { socket, seq } = await renderGame(makeView());
    clearSoundCalls();
    useSoundStore.setState({ muted: true });
    jest.mocked(ExpoAudio.createAudioPlayer).mockClear();

    await fireEvent.press(screen.getByTestId('hand-card-red5'));
    await deliverState(
      { socket, seq },
      makeView({ gameOverride: { currentPlayerId: 'p2' } }),
      [
        { type: 'cardPlayed', playerId: 'p2', card: red5 },
        { type: 'cardsDrawn', playerId: 'p2', count: 2 },
      ],
    );
    expect(playedSoundCues).toEqual([]);
    expect(ExpoAudio.createAudioPlayer).not.toHaveBeenCalled();
    for (const player of soundPlayers.values()) {
      expect(player.seekTo).not.toHaveBeenCalled();
      expect(player.play).not.toHaveBeenCalled();
    }

    clearSoundCalls();
    useSoundStore.setState({ muted: false });
    await fireEvent.press(screen.getByTestId('hand-card-wild'));
    expect(playedSoundCues).toEqual(['select']);

    clearSoundCalls();
    useSoundStore.setState({ muted: true });
    await deliverState({ socket, seq }, matchOverView('p1'));
    expect(playedSoundCues).toEqual([]);
    for (const player of soundPlayers.values()) {
      expect(player.play).not.toHaveBeenCalled();
    }
  });

  it('plays select and event cues in training through the same GameScreen path', async () => {
    const trainingView = makeView({
      players: [
        makePlayer('p1', 'A', { isHost: true, cardCount: 3 }),
        makePlayer('p2', 'Bot', { cardCount: 4 }),
      ],
    });
    const { socket, seq } = await renderGame(trainingView, { training: true });
    clearSoundCalls();

    await fireEvent.press(screen.getByTestId('hand-card-red5'));
    expect(playedSoundCues).toEqual(['select']);

    clearSoundCalls();
    await deliverState({ socket, seq }, trainingView, [
      { type: 'cardPlayed', playerId: 'p1', card: red5 },
    ]);
    expect(playedSoundCues).toEqual(['play']);
  });

  it('renders the game table without direction arrows or a seat highlight banner', async () => {
    await renderGame(makeView({ gameOverride: { currentPlayerId: 'p2' } }));

    expect(screen.queryByTestId('direction-indicator')).toBeNull();
    expect(screen.queryByTestId('seat-highlight')).toBeNull();
  });

  it('shows the self status row with hand count and local wallet points', async () => {
    useWalletStore.setState({ points: 250 });
    await renderGame(makeView());

    const selfStatus = screen.getByTestId('self-status');
    expect(selfStatus).toBeOnTheScreen();
    expect(within(selfStatus).getByText('You')).toBeOnTheScreen();
    expect(screen.getByTestId('self-card-count')).toHaveTextContent('3');
    expect(screen.getByTestId('self-wallet-points')).toHaveTextContent(
      '250 pts',
    );
  });

  it('updates the self summary when the hand count and wallet points change', async () => {
    useWalletStore.setState({ points: 250 });
    const { socket } = await renderGame(makeView());

    await deliverState(
      { socket, seq: () => 2 },
      makeView({
        gameOverride: {
          you: makeYou({
            hand: [red5],
            playableCardIds: ['red5'],
          }),
        },
      }),
    );

    expect(screen.getByTestId('self-card-count')).toHaveTextContent('1');
    await act(async () => {
      useWalletStore.setState({ points: 320 });
    });
    expect(screen.getByTestId('self-wallet-points')).toHaveTextContent(
      '320 pts',
    );
  });

  it('shows opponent wallet points from the room view on their seat', async () => {
    const view = makeView({
      players: [
        makePlayer('p1', 'A', { isHost: true, cardCount: 3 }),
        makePlayer('p2', 'Aya', { cardCount: 4, walletPoints: 180 }),
      ],
    });
    await renderGame(view);

    expect(screen.getByTestId('seat-points-p2')).toHaveTextContent('180 pts');
    expect(
      screen.getByLabelText('Aya, 4 cards, 180 points, online'),
    ).toBeOnTheScreen();
  });

  it('shows the local wallet balance in training and 0 pts on the bot seat', async () => {
    useWalletStore.setState({ points: 250 });
    const view = makeView({
      players: [
        makePlayer('p1', 'A', { isHost: true, cardCount: 3 }),
        makePlayer('p2', 'Bot', { cardCount: 4, walletPoints: 0 }),
      ],
    });
    await renderGame(view, { training: true });

    expect(screen.getByTestId('self-wallet-points')).toHaveTextContent(
      '250 pts',
    );
    expect(screen.getByTestId('seat-points-p2')).toHaveTextContent('0 pts');
    expect(
      screen.getByLabelText('Bot, 4 cards, 0 points, online'),
    ).toBeOnTheScreen();
  });

  it('renders the prompt and hand labels, and double-tap plays a red 5 exactly once', async () => {
    const { socket } = await renderGame(makeView());

    expect(promptLabel()).toBe('Your turn — play a card or draw');
    expect(screen.getByLabelText('Red 5, playable')).toBeOnTheScreen();
    expect(screen.getByLabelText('Wild, playable')).toBeOnTheScreen();
    expect(screen.getByLabelText('Blue Skip')).toBeOnTheScreen();

    const redCard = screen.getByTestId('hand-card-red5');
    await fireEvent.press(redCard);
    await fireEvent.press(redCard);

    expect(socket.sent).toEqual([
      { t: 'action', action: { type: 'playCard', cardId: 'red5' } },
    ]);

    await fireEvent.press(redCard);
    expect(socket.sent).toHaveLength(1);
  });

  it('opens the color sheet on double-tap wild and sends the chosen color', async () => {
    const { socket } = await renderGame(makeView());

    const wildCard = screen.getByTestId('hand-card-wild');
    await fireEvent.press(wildCard);
    await fireEvent.press(wildCard);

    expect(screen.getByText('Choose a color')).toBeOnTheScreen();
    expect(socket.sent).toEqual([]);

    await fireEvent.press(screen.getByRole('button', { name: 'Blue' }));

    expect(socket.sent).toEqual([
      {
        t: 'action',
        action: { type: 'playCard', cardId: 'wild', chosenColor: 'blue' },
      },
    ]);
    expect(screen.queryByText('Choose a color')).toBeNull();
  });

  it('dismissing the color sheet sends nothing', async () => {
    const { socket } = await renderGame(makeView());

    const wildCard = screen.getByTestId('hand-card-wild');
    await fireEvent.press(wildCard);
    await fireEvent.press(wildCard);
    expect(screen.getByText('Choose a color')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Choose a color')).toBeNull();

    await fireEvent.press(wildCard);
    await fireEvent.press(wildCard);
    await fireEvent.press(screen.getByTestId('sheet-backdrop'));
    expect(screen.queryByText('Choose a color')).toBeNull();

    expect(socket.sent).toEqual([]);
  });

  it('draws from the pile and passes after a post-draw decision', async () => {
    const { socket } = await renderGame(makeView());

    await fireEvent.press(screen.getByRole('button', { name: 'Draw a card' }));
    expect(socket.sent).toEqual([
      { t: 'action', action: { type: 'drawCard' } },
    ]);

    const postDrawView = makeView({
      gameOverride: {
        you: makeYou({
          drawnCardId: 'red5',
          canPass: true,
          canDraw: false,
          playableCardIds: ['wild'],
        }),
      },
    });
    await deliverState({ socket, seq: () => 2 }, postDrawView);

    expect(promptLabel()).toBe('You drew a Red 5 — play it or keep it');
    await fireEvent.press(
      screen.getByRole('button', { name: 'Keep and pass' }),
    );
    expect(socket.sent).toEqual([
      { t: 'action', action: { type: 'drawCard' } },
      { t: 'action', action: { type: 'passTurn' } },
    ]);
  });

  it('offers accept, challenge and stack hint for a penalty responder', async () => {
    const view = makeView({
      gameOverride: {
        pending: {
          kind: 'penalty',
          responderId: 'p1',
          count: 6,
          topKind: 'wild4',
          challengeable: true,
          youAreResponder: true,
        },
        you: makeYou({ stackableCardIds: ['d2'] }),
      },
    });
    const { socket } = await renderGame(view);

    expect(screen.getByText('or stack a +2 / +4')).toBeOnTheScreen();
    expect(screen.getByText('+6 to A — stack or take')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Take +6' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Challenge' }));

    expect(socket.sent).toEqual([
      { t: 'action', action: { type: 'acceptPenalty' } },
      { t: 'action', action: { type: 'challengeWild4' } },
    ]);
  });

  it('shows Shield count in the penalty tray and sends useShield without consuming locally', async () => {
    setWalletInventory({ shield: 2 });
    const view = makeView({
      gameOverride: {
        pending: {
          kind: 'penalty',
          responderId: 'p1',
          count: 6,
          topKind: 'wild4',
          challengeable: true,
          youAreResponder: true,
        },
        you: makeYou({ stackableCardIds: ['d2'] }),
      },
    });
    const { socket } = await renderGame(view);

    expect(screen.getByText('Shield (2)')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Use Shield' }));

    expect(socket.sent).toEqual([
      { t: 'action', action: { type: 'useShield' } },
    ]);
    expect(useWalletStore.getState().inventory.shield).toBe(2);
  });

  it('consumes one Shield only when a delivered shieldUsed event confirms it for you', async () => {
    setWalletInventory({ shield: 2 });
    const view = makeView({
      gameOverride: {
        pending: {
          kind: 'penalty',
          responderId: 'p1',
          count: 4,
          topKind: 'draw2',
          challengeable: true,
          youAreResponder: true,
        },
      },
    });
    const { socket, seq } = await renderGame(view);

    await deliverState({ socket, seq }, makeView(), [
      {
        type: 'shieldUsed',
        playerId: 'p2',
        count: 4,
        topKind: 'draw2',
      },
    ]);
    expect(useWalletStore.getState().inventory.shield).toBe(2);

    await deliverState({ socket, seq }, makeView(), [
      {
        type: 'shieldUsed',
        playerId: 'p1',
        count: 4,
        topKind: 'draw2',
      },
    ]);
    expect(useWalletStore.getState().inventory.shield).toBe(1);
  });

  it('Use Seer closes the menu, sends useSeer, consumes on private seer message, and opens the reveal modal', async () => {
    setWalletInventory({ seer: 1 });
    const { socket, store } = await renderGame(makeView());

    await fireEvent.press(screen.getByRole('button', { name: 'Menu' }));
    expect(screen.getByText('Items')).toBeOnTheScreen();
    expect(screen.getByText('Use Seer (1)')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Use Seer' }));
    expect(screen.queryByText('Rules in play')).toBeNull();
    expect(socket.sent).toEqual([{ t: 'useSeer' }]);
    expect(useWalletStore.getState().inventory.seer).toBe(1);

    await act(async () => {
      socket.emitMessage({
        t: 'seer',
        players: [
          { playerId: 'p2', name: 'Aya', cards: [red5, wild] },
          { playerId: 'p3', name: 'Yacine', cards: [blueSkip] },
        ],
      });
    });

    expect(useWalletStore.getState().inventory.seer).toBe(0);
    expect(store.getState().seerReveal).not.toBeNull();
    const modal = screen.getByTestId('seer-reveal-modal');
    expect(within(modal).getByText('Seer')).toBeOnTheScreen();
    expect(within(modal).getByText('Aya')).toBeOnTheScreen();
    expect(within(modal).getByLabelText('Red 5')).toBeOnTheScreen();
    expect(within(modal).getByLabelText('Wild')).toBeOnTheScreen();
    expect(within(modal).getByText('Yacine')).toBeOnTheScreen();
    expect(within(modal).getByLabelText('Blue Skip')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('seer-reveal-modal')).toBeNull();
    expect(store.getState().seerReveal).toBeNull();
  });

  it('does not reveal opponent cards or consume a Seer for non-requesters', async () => {
    setWalletInventory({ seer: 2 });
    const p2View = makeView({
      players: [
        makePlayer('p1', 'A', { isHost: true, cardCount: 3 }),
        makePlayer('p2', 'Aya', { cardCount: 4 }),
      ],
      you: { id: 'p2', name: 'Aya', isHost: false },
      gameOverride: {
        topCard: blueSkip,
        activeColor: 'blue',
        you: makeYou({
          id: 'p2',
          hand: [blueSkip],
          playableCardIds: [blueSkip.id],
        }),
      },
    });
    const { socket, seq, store } = await renderGame(p2View);

    await deliverState({ socket, seq }, p2View, []);

    expect(screen.queryByTestId('seer-reveal-modal')).toBeNull();
    expect(screen.queryByLabelText('Red 5')).toBeNull();
    expect(store.getState().seerReveal).toBeNull();
    expect(useWalletStore.getState().inventory.seer).toBe(2);
  });

  it('hides in-game Seer and Shield controls in training', async () => {
    setWalletInventory({ seer: 2, shield: 2 });
    const view = makeView({
      gameOverride: {
        pending: {
          kind: 'penalty',
          responderId: 'p1',
          count: 4,
          topKind: 'draw2',
          challengeable: false,
          youAreResponder: true,
        },
      },
    });
    await renderGame(view, { training: true });

    expect(screen.getByRole('button', { name: 'Take +4' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Use Shield' })).toBeNull();
    expect(screen.queryByText('Shield (2)')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Menu' }));
    expect(screen.queryByText('Items')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Use Seer' })).toBeNull();
    expect(screen.queryByText('Use Seer (2)')).toBeNull();
  });

  it('calls UNO from arm mode', async () => {
    const view = makeView({
      gameOverride: {
        you: makeYou({
          hand: [red5, wild],
          playableCardIds: ['red5', 'wild'],
          canArmUno: true,
        }),
      },
    });
    const { socket } = await renderGame(view);

    await fireEvent.press(screen.getByRole('button', { name: 'Call UNO' }));
    expect(socket.sent).toEqual([
      { t: 'action', action: { type: 'callUno' } },
    ]);
  });

  it('calls UNO from the call window mode', async () => {
    const view = makeView({
      gameOverride: {
        you: makeYou({ canCallUnoNow: true }),
      },
    });
    const { socket } = await renderGame(view);

    await fireEvent.press(
      screen.getByRole('button', { name: 'Call UNO now' }),
    );
    expect(socket.sent).toEqual([
      { t: 'action', action: { type: 'callUno' } },
    ]);
  });

  it('catches an opponent through their seat button', async () => {
    const view = makeView({
      players: [
        makePlayer('p1', 'A', { isHost: true, cardCount: 3 }),
        makePlayer('p2', 'Aya', { cardCount: 1 }),
      ],
      gameOverride: {
        unoWindow: { playerId: 'p2' },
        you: makeYou({ canCatchUno: true }),
      },
    });
    const { socket } = await renderGame(view);

    const catchButton = screen.getByRole('button', {
      name: 'Catch UNO, Aya',
    });
    await fireEvent.press(catchButton);
    expect(socket.sent).toEqual([
      { t: 'action', action: { type: 'catchUno' } },
    ]);
  });

  it('shows the offline waiting prompt and seat stop countdown', async () => {
    const view = makeView({
      players: [
        makePlayer('p1', 'A', { isHost: true, cardCount: 3 }),
        makePlayer('p2', 'Aya', { cardCount: 4, online: false }),
      ],
      gameOverride: { currentPlayerId: 'p2' },
      offlineWaitInMs: 12_000,
    });
    await renderGame(view);

    expect(promptLabel()).toBe(
      'Aya is offline — waiting for them (stops in 12s)',
    );
    expect(screen.getByTestId('offline-stop-countdown')).toBeOnTheScreen();
    expect(screen.getByText('stops in 12s')).toBeOnTheScreen();
  });

  it('shows the offline waiting prompt without countdown when no wait is set', async () => {
    const view = makeView({
      players: [
        makePlayer('p1', 'A', { isHost: true, cardCount: 3 }),
        makePlayer('p2', 'Aya', { cardCount: 4, online: false }),
      ],
      gameOverride: { currentPlayerId: 'p2' },
      offlineWaitInMs: null,
    });
    await renderGame(view);

    expect(promptLabel()).toBe('Aya is offline — waiting for them');
    expect(screen.queryByTestId('offline-stop-countdown')).toBeNull();
    expect(screen.queryByText(/stops in/)).toBeNull();
  });

  it('ticks the offline waiting prompt and seat countdown down to zero and clears it', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(50_000);
    try {
      const players = [
        makePlayer('p1', 'A', { isHost: true, cardCount: 3 }),
        makePlayer('p2', 'Aya', { cardCount: 4, online: false }),
      ];
      const view = makeView({
        players,
        gameOverride: { currentPlayerId: 'p2' },
        offlineWaitInMs: 12_000,
      });
      const { socket } = await renderGame(view);

      expect(promptLabel()).toBe(
        'Aya is offline — waiting for them (stops in 12s)',
      );
      expect(screen.getByText('stops in 12s')).toBeOnTheScreen();

      await act(async () => {
        jest.advanceTimersByTime(1_000);
      });
      expect(promptLabel()).toBe(
        'Aya is offline — waiting for them (stops in 11s)',
      );
      expect(screen.getByText('stops in 11s')).toBeOnTheScreen();

      await act(async () => {
        jest.advanceTimersByTime(11_000);
      });
      expect(promptLabel()).toBe(
        'Aya is offline — waiting for them (stops in 0s)',
      );
      expect(screen.getByText('stops in 0s')).toBeOnTheScreen();

      await deliverState(
        { socket, seq: () => 2 },
        makeView({
          players,
          gameOverride: { currentPlayerId: 'p2' },
          offlineWaitInMs: null,
        }),
      );
      expect(screen.queryByText(/stops in/)).toBeNull();
      expect(screen.queryByTestId('offline-stop-countdown')).toBeNull();
      expect(promptLabel()).toBe('Aya is offline — waiting for them');
    } finally {
      jest.useRealTimers();
    }
  });

  it('shows a fresh offline countdown immediately when a new wait arrives after time passed', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(50_000);
    const players = [
      makePlayer('p1', 'A', { isHost: true, cardCount: 3 }),
      makePlayer('p2', 'Aya', { cardCount: 4, online: false }),
    ];
    try {
      const { socket, seq } = await renderGame(
        makeView({
          players,
          gameOverride: { currentPlayerId: 'p2' },
          offlineWaitInMs: 12_000,
        }),
      );
      expect(promptLabel()).toBe(
        'Aya is offline — waiting for them (stops in 12s)',
      );

      jest.setSystemTime(80_000);
      await deliverState(
        { socket, seq },
        makeView({
          players,
          gameOverride: { currentPlayerId: 'p2' },
          offlineWaitInMs: 12_000,
        }),
      );
      expect(promptLabel()).toBe(
        'Aya is offline — waiting for them (stops in 12s)',
      );
      expect(screen.getByText('stops in 12s')).toBeOnTheScreen();
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps ticking the offline waiting text when reduce motion is enabled', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(50_000);
    jest
      .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
      .mockResolvedValue(true);
    try {
      const view = makeView({
        players: [
          makePlayer('p1', 'A', { isHost: true, cardCount: 3 }),
          makePlayer('p2', 'Aya', { cardCount: 4, online: false }),
        ],
        gameOverride: { currentPlayerId: 'p2' },
        offlineWaitInMs: 12_000,
      });
      await renderGame(view);
      await act(async () => {
        await Promise.resolve();
      });

      await act(async () => {
        jest.advanceTimersByTime(1_000);
      });
      expect(promptLabel()).toBe(
        'Aya is offline — waiting for them (stops in 11s)',
      );
      expect(screen.getByText('stops in 11s')).toBeOnTheScreen();
    } finally {
      jest.useRealTimers();
    }
  });

  it('prompts for and sends chooseColor when the flipped Wild is yours', async () => {
    const view = makeView({
      gameOverride: {
        pending: { kind: 'chooseColor', playerId: 'p1' },
        you: makeYou({ playableCardIds: [] }),
      },
    });
    const { socket } = await renderGame(view);

    expect(promptLabel()).toBe('Choose a color');
    expect(screen.getByRole('header', { name: 'Choose a color' })).toBeOnTheScreen();
    expect(screen.queryByLabelText('Red 5, playable')).toBeNull();
    expect(screen.getByTestId('hand-card-red5')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();

    await fireEvent.press(screen.getByTestId('sheet-backdrop'));
    expect(
      screen.getByRole('header', { name: 'Choose a color' }),
    ).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Blue' }));
    expect(socket.sent).toEqual([
      { t: 'action', action: { type: 'chooseColor', color: 'blue' } },
    ]);
  });

  it('hides the chooseColor sheet while disconnected and when waiting for another player', async () => {
    const yours = makeView({
      gameOverride: {
        pending: { kind: 'chooseColor', playerId: 'p1' },
        you: makeYou({ playableCardIds: [] }),
      },
    });
    const first = await renderGame(yours);
    await act(async () => {
      first.socket.emitStatus('reconnecting');
    });
    expect(screen.queryByRole('header', { name: 'Choose a color' })).toBeNull();
    expect(promptLabel()).toBe('Reconnecting…');
    await first.unmount();

    const theirs = makeView({
      gameOverride: {
        pending: { kind: 'chooseColor', playerId: 'p2' },
        you: makeYou({ playableCardIds: [] }),
      },
    });
    await renderGame(theirs);
    expect(promptLabel()).toBe('Waiting for Aya to choose a color');
    expect(screen.queryByRole('header', { name: 'Choose a color' })).toBeNull();
  });

  it('gates interaction while disconnected and reveals the scrim and retry copy over time', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(10_000);
    const view = makeView({
      players: [
        makePlayer('p1', 'A', { isHost: true, cardCount: 3 }),
        makePlayer('p2', 'Aya', { cardCount: 1 }),
      ],
      gameOverride: {
        unoWindow: { playerId: 'p2' },
        you: makeYou({
          canPass: true,
          canDraw: true,
          canArmUno: true,
          canCatchUno: true,
        }),
      },
    });
    const { socket } = await renderGame(view);

    await act(async () => {
      socket.emitStatus('reconnecting');
    });

    expect(promptLabel()).toBe('Reconnecting…');
    expect(screen.queryByTestId('reconnect-scrim')).toBeNull();

    await fireEvent.press(screen.getByTestId('hand-card-red5'));
    await fireEvent.press(screen.getByTestId('hand-card-red5'));
    await fireEvent.press(screen.getByRole('button', { name: 'Draw a card' }));
    await fireEvent.press(
      screen.getByRole('button', { name: 'Keep and pass' }),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Call UNO' }));
    await fireEvent.press(
      screen.getByRole('button', { name: 'Catch UNO, Aya' }),
    );
    expect(socket.sent).toEqual([]);

    await act(async () => {
      jest.advanceTimersByTime(3_000);
    });
    expect(screen.getByTestId('reconnect-scrim')).toBeOnTheScreen();
    expect(screen.getAllByText('Reconnecting…').length).toBeGreaterThanOrEqual(
      1,
    );

    await act(async () => {
      jest.advanceTimersByTime(7_000);
    });
    expect(promptLabel()).toBe('Still reconnecting… retrying');
    expect(
      screen.getAllByText('Still reconnecting… retrying').length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByTestId('reconnect-scrim')).toBeOnTheScreen();
  });

  it('renders a legacy roundOver view without a result sheet or next-round action', async () => {
    const view = makeView({
      phase: 'roundOver',
      gameOverride: {
        phase: 'roundOver',
        roundResult: {
          round: 1,
          winnerId: 'p1',
          roundPoints: 55,
          scores: { p1: 55, p2: 0 },
          hands: { p1: [], p2: [red5, wild] },
        },
      },
    });
    await renderGame(view);

    expect(screen.getByTestId('table-center')).toBeOnTheScreen();
    expect(screen.queryByTestId('round-result-modal')).toBeNull();
    expect(screen.queryByTestId('match-result-modal')).toBeNull();
    expect(screen.queryByText('A wins the round')).toBeNull();
    expect(screen.queryByText('A wins!')).toBeNull();
    expect(screen.queryByText('Next round')).toBeNull();
  });

  it('shows the match result sheet with rematch and back to lobby', async () => {
    const view = makeView({
      phase: 'matchOver',
      gameOverride: {
        phase: 'matchOver',
        roundResult: {
          round: 1,
          winnerId: 'p1',
          roundPoints: 55,
          scores: { p1: 55, p2: 0 },
          hands: { p1: [], p2: [red5, wild] },
          matchWinnerId: 'p1',
        },
      },
    });
    const { socket } = await renderGame(view);

    expect(screen.getByText('A wins!')).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('match-row-p1')).getByText('55 pts'),
    ).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('match-row-p2')).getByText('0 pts'),
    ).toBeOnTheScreen();
    expect(screen.getAllByText('55 pts')).toHaveLength(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Rematch' }));
    await fireEvent.press(
      screen.getByRole('button', { name: 'Back to lobby' }),
    );
    expect(socket.sent).toEqual([
      { t: 'wallet', points: 0, permanentSpecialBoost: false },
      { t: 'rematch' },
      { t: 'backToLobby' },
    ]);
  });

  it('shows Back to lobby to non-host players at matchOver from the result sheet and menu', async () => {
    const view = makeView({
      phase: 'matchOver',
      players: [
        makePlayer('p1', 'A', { isHost: true, cardCount: 0 }),
        makePlayer('p2', 'Aya', { cardCount: 2 }),
      ],
      you: { id: 'p2', name: 'Aya', isHost: false },
      gameOverride: {
        phase: 'matchOver',
        roundResult: {
          round: 1,
          winnerId: 'p1',
          roundPoints: 55,
          scores: { p1: 55, p2: 0 },
          hands: { p1: [], p2: [red5, wild] },
          matchWinnerId: 'p1',
        },
      },
    });
    const { socket } = await renderGame(view);

    await fireEvent.press(
      screen.getByRole('button', { name: 'Back to lobby' }),
    );
    expect(socket.sent).toEqual([{ t: 'backToLobby' }]);

    await fireEvent.press(screen.getByTestId('result-menu-button'));
    expect(screen.queryByRole('button', { name: 'Close room' })).toBeNull();
    const lobbyButtons = screen.getAllByRole('button', {
      name: 'Back to lobby',
    });
    expect(lobbyButtons.length).toBeGreaterThanOrEqual(2);
    await fireEvent.press(lobbyButtons[lobbyButtons.length - 1]!);
    expect(socket.sent).toEqual([
      { t: 'backToLobby' },
      { t: 'backToLobby' },
    ]);
  });

  it('shows Forfeit while playing online and confirms with the named 2P opponent message', async () => {
    const view = makeView({
      players: [
        makePlayer('p1', 'A', { isHost: true, cardCount: 3 }),
        makePlayer('p2', 'Aya', { cardCount: 4 }),
      ],
    });
    const { socket } = await renderGame(view);

    await fireEvent.press(screen.getByRole('button', { name: 'Menu' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Forfeit' }));

    expect(screen.queryByText('Rules in play')).toBeNull();
    expect(screen.getByText('Forfeit match?')).toBeOnTheScreen();
    expect(
      screen.getByText(
        'You concede the match. Aya gets your hand points + 100.',
      ),
    ).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Forfeit' }));
    expect(socket.sent).toEqual([{ t: 'forfeit' }]);
    expect(screen.queryByText('Forfeit match?')).toBeNull();
  });

  it('cancels the forfeit confirmation without sending anything', async () => {
    const { socket } = await renderGame(makeView());

    await fireEvent.press(screen.getByRole('button', { name: 'Menu' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Forfeit' }));
    expect(screen.getByText('Forfeit match?')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Forfeit match?')).toBeNull();
    expect(socket.sent).toEqual([]);
  });

  it('clears an open forfeit confirm when the phase leaves playing so it does not reopen next round', async () => {
    const { socket, seq } = await renderGame(makeView());

    await fireEvent.press(screen.getByRole('button', { name: 'Menu' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Forfeit' }));
    expect(screen.getByText('Forfeit match?')).toBeOnTheScreen();

    await deliverState(
      { socket, seq },
      makeView({
        phase: 'roundOver',
        gameOverride: {
          phase: 'roundOver',
          roundResult: {
            round: 1,
            winnerId: 'p1',
            roundPoints: 55,
            scores: { p1: 55, p2: 0 },
            hands: { p1: [], p2: [red5, wild] },
          },
        },
      }),
    );
    expect(screen.queryByText('Forfeit match?')).toBeNull();

    await deliverState({ socket, seq }, makeView());
    expect(screen.queryByText('Forfeit match?')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Forfeit' })).toBeNull();
  });

  it('clears an open forfeit confirm when disconnected so it does not reopen after reconnecting', async () => {
    const { socket, seq } = await renderGame(makeView());

    await fireEvent.press(screen.getByRole('button', { name: 'Menu' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Forfeit' }));
    expect(screen.getByText('Forfeit match?')).toBeOnTheScreen();

    await act(async () => {
      socket.emitStatus('reconnecting');
    });
    expect(screen.queryByText('Forfeit match?')).toBeNull();

    await act(async () => {
      socket.emitStatus('open');
      socket.emitMessage({
        t: 'joined',
        token: 'tok-1',
        seq: seq(),
        view: makeView(),
      });
    });
    expect(screen.queryByText('Forfeit match?')).toBeNull();
    expect(socket.sent).not.toContainEqual({ t: 'forfeit' });
  });

  it('uses the leave-room forfeit message with three or more players', async () => {
    const view = makeView({
      players: [
        makePlayer('p1', 'A', { isHost: true, cardCount: 3 }),
        makePlayer('p2', 'Aya', { cardCount: 4 }),
        makePlayer('p3', 'Yacine', { cardCount: 2 }),
      ],
    });
    const { socket } = await renderGame(view);

    await fireEvent.press(screen.getByRole('button', { name: 'Menu' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Forfeit' }));

    expect(screen.getByText('Forfeit match?')).toBeOnTheScreen();
    expect(
      screen.getByText(
        'You concede and leave the room. Every other player gets your hand points + 100.',
      ),
    ).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Forfeit' }));
    expect(socket.sent).toEqual([{ t: 'forfeit' }]);
  });

  it('hides Forfeit at matchOver and roundOver', async () => {
    const matchOverView = makeView({
      phase: 'matchOver',
      gameOverride: {
        phase: 'matchOver',
        roundResult: {
          round: 1,
          winnerId: 'p1',
          roundPoints: 55,
          scores: { p1: 55, p2: 0 },
          hands: { p1: [], p2: [red5, wild] },
          matchWinnerId: 'p1',
        },
      },
    });
    const first = await renderGame(matchOverView);
    await fireEvent.press(screen.getByTestId('result-menu-button'));
    expect(screen.queryByRole('button', { name: 'Forfeit' })).toBeNull();
    await first.unmount();

    const roundOverView = makeView({
      phase: 'roundOver',
      gameOverride: {
        phase: 'roundOver',
        roundResult: {
          round: 1,
          winnerId: 'p1',
          roundPoints: 55,
          scores: { p1: 55, p2: 0 },
          hands: { p1: [], p2: [red5, wild] },
        },
      },
    });
    await renderGame(roundOverView);
    await fireEvent.press(screen.getByRole('button', { name: 'Menu' }));
    expect(screen.queryByRole('button', { name: 'Forfeit' })).toBeNull();
  });

  it('hides Forfeit in training while playing', async () => {
    await renderGame(makeView(), { training: true });

    await fireEvent.press(screen.getByRole('button', { name: 'Menu' }));
    expect(screen.queryByRole('button', { name: 'Forfeit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back to lobby' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Leave training' }),
    ).toBeOnTheScreen();
  });

  it('confirms leaving mid-round from the menu', async () => {
    const { socket } = await renderGame(makeView());

    await fireEvent.press(screen.getByRole('button', { name: 'Menu' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Leave room' }));

    expect(screen.getByText('Leave the room?')).toBeOnTheScreen();
    expect(
      screen.getByText('Leaving mid-round returns your cards to the draw pile.'),
    ).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));
    expect(socket.sent).toEqual([{ t: 'leaveRoom' }]);
  });

  it('confirms closing the room as host', async () => {
    const { socket } = await renderGame(makeView());

    await fireEvent.press(screen.getByRole('button', { name: 'Menu' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Close room' }));

    expect(screen.getByText('Close the room?')).toBeOnTheScreen();
    expect(
      screen.getByText(
        'Everyone will be disconnected and the room code is freed.',
      ),
    ).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Close room' }));
    expect(socket.sent).toEqual([{ t: 'closeRoom' }]);
  });

  it('copies the room code from the menu and confirms with a toast', async () => {
    const { store } = await renderGame(makeView());

    await fireEvent.press(screen.getByRole('button', { name: 'Menu' }));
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

  it('opens the legacy roundOver menu from the top bar and lets a non-host leave after confirming', async () => {
    const view = makeView({
      phase: 'roundOver',
      players: [
        makePlayer('p1', 'A', { isHost: true, cardCount: 0 }),
        makePlayer('p2', 'Aya', { cardCount: 2 }),
      ],
      you: { id: 'p2', name: 'Aya', isHost: false },
      gameOverride: {
        phase: 'roundOver',
        roundResult: {
          round: 1,
          winnerId: 'p1',
          roundPoints: 55,
          scores: { p1: 55, p2: 0 },
          hands: { p1: [], p2: [red5, wild] },
        },
      },
    });
    const { socket } = await renderGame(view);

    await fireEvent.press(screen.getByRole('button', { name: 'Menu' }));
    expect(screen.getByText('Rules in play')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Close room' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Back to lobby' }),
    ).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Leave room' }));
    expect(screen.getByText('Leave the room?')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));
    expect(socket.sent).toEqual([{ t: 'leaveRoom' }]);
  });

  it('opens the results menu at matchOver for host close, back to lobby, and offline remove', async () => {
    const makeOfflineResultView = () =>
      makeView({
        phase: 'matchOver',
        players: [
          makePlayer('p1', 'A', { isHost: true, cardCount: 0 }),
          makePlayer('p2', 'Aya', { cardCount: 2, online: false }),
        ],
        gameOverride: {
          phase: 'matchOver',
          roundResult: {
            round: 1,
            winnerId: 'p1',
            roundPoints: 55,
            scores: { p1: 55, p2: 0 },
            hands: { p1: [], p2: [red5, wild] },
            matchWinnerId: 'p1',
          },
        },
      });

    const first = await renderGame(makeOfflineResultView());
    await fireEvent.press(screen.getByTestId('result-menu-button'));
    expect(screen.getByText('Rules in play')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Close room' }));
    expect(screen.getByText('Close the room?')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Close room' }));
    expect(first.socket.sent).toEqual([{ t: 'closeRoom' }]);
    await first.unmount();

    const second = await renderGame(makeOfflineResultView());
    await fireEvent.press(screen.getByTestId('result-menu-button'));
    const lobbyButtons = screen.getAllByRole('button', {
      name: 'Back to lobby',
    });
    await fireEvent.press(lobbyButtons[lobbyButtons.length - 1]!);
    expect(second.socket.sent).toEqual([{ t: 'backToLobby' }]);
    await second.unmount();

    const third = await renderGame(makeOfflineResultView());
    await fireEvent.press(screen.getByTestId('result-menu-button'));
    await fireEvent.press(screen.getByRole('button', { name: 'Remove Aya' }));
    expect(screen.getByText('Remove Aya?')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Remove' }));
    expect(third.socket.sent).toEqual([
      { t: 'removePlayer', playerId: 'p2' },
    ]);
  });

  it('uses training menu, leave-confirm, and result copy without online controls', async () => {
    const view = makeView({
      phase: 'matchOver',
      players: [
        makePlayer('p1', 'A', { isHost: true, cardCount: 0 }),
        makePlayer('p2', 'Bot', { cardCount: 2 }),
      ],
      gameOverride: {
        phase: 'matchOver',
        roundResult: {
          round: 1,
          winnerId: 'p1',
          roundPoints: 55,
          scores: { p1: 55, p2: 0 },
          hands: { p1: [], p2: [red5, wild] },
          matchWinnerId: 'p1',
        },
      },
    });
    const { socket } = await renderGame(view, { training: true });

    expect(
      screen.getByText('Training match — no points are earned.'),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Back to lobby' })).toBeNull();

    await fireEvent.press(screen.getByTestId('result-menu-button'));
    expect(screen.getByText('Rules in play')).toBeOnTheScreen();
    expect(screen.queryByText('K7M2QX')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close room' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back to lobby' })).toBeNull();

    await fireEvent.press(
      screen.getByRole('button', { name: 'Leave training' }),
    );
    expect(screen.getByText('Leave training?')).toBeOnTheScreen();
    expect(
      screen.getByText('Return to Home? Training progress is not saved.'),
    ).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));
    expect(socket.sent).toEqual([{ t: 'leaveRoom' }]);
  });

  it('opens the results menu at matchOver and confirms leave via requestClose', async () => {
    const view = makeView({
      phase: 'matchOver',
      players: [
        makePlayer('p1', 'A', { isHost: true, cardCount: 0 }),
        makePlayer('p2', 'Aya', { cardCount: 2 }),
      ],
      gameOverride: {
        phase: 'matchOver',
        roundResult: {
          round: 1,
          winnerId: 'p1',
          roundPoints: 55,
          scores: { p1: 55, p2: 0 },
          hands: { p1: [], p2: [red5, wild] },
          matchWinnerId: 'p1',
        },
      },
    });
    const { socket } = await renderGame(view);

    await fireEvent(screen.getByTestId('match-result-modal'), 'requestClose');
    expect(screen.getByText('Leave the room?')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

    await fireEvent.press(screen.getByTestId('result-menu-button'));
    expect(screen.getByText('Rules in play')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Leave room' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));
    expect(socket.sent).toEqual([{ t: 'leaveRoom' }]);
  });

  it('shows reconnect text inside the match result sheet while disconnected', async () => {
    const matchView = makeView({
      phase: 'matchOver',
      gameOverride: {
        phase: 'matchOver',
        roundResult: {
          round: 1,
          winnerId: 'p1',
          roundPoints: 55,
          scores: { p1: 55, p2: 0 },
          hands: { p1: [], p2: [red5, wild] },
          matchWinnerId: 'p1',
        },
      },
    });
    const match = await renderGame(matchView);
    await act(async () => {
      match.socket.emitStatus('reconnecting');
    });
    expect(
      within(screen.getByTestId('result-reconnect-banner')).getByText(
        'Reconnecting…',
      ),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Rematch' })).toBeDisabled();
  });

  it('plays a 7 directly without a swap target sheet', async () => {
    const red7: Card = { id: 'red7', kind: 'number', color: 'red', value: 7 };
    const view = makeView({
      players: [
        makePlayer('p1', 'A', { isHost: true, cardCount: 3 }),
        makePlayer('p2', 'Aya', { cardCount: 4 }),
        makePlayer('p3', 'Yacine', { cardCount: 2 }),
      ],
      gameOverride: {
        you: makeYou({
          hand: [red7, wild],
          playableCardIds: ['red7', 'wild'],
        }),
      },
    });
    const { socket } = await renderGame(view);

    const seven = screen.getByTestId('hand-card-red7');
    await fireEvent.press(seven);
    await fireEvent.press(seven);

    expect(screen.queryByText('Swap hands with…')).toBeNull();
    expect(socket.sent).toEqual([
      {
        t: 'action',
        action: { type: 'playCard', cardId: 'red7' },
      },
    ]);
  });

  it('confirms removing an offline player as host', async () => {
    const view = makeView({
      players: [
        makePlayer('p1', 'A', { isHost: true, cardCount: 3 }),
        makePlayer('p2', 'Aya', { cardCount: 4, online: false }),
      ],
    });
    const { socket } = await renderGame(view);

    await fireEvent.press(screen.getByRole('button', { name: 'Menu' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Remove Aya' }));

    expect(screen.getByText('Remove Aya?')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Remove' }));
    expect(socket.sent).toEqual([{ t: 'removePlayer', playerId: 'p2' }]);
  });

  it('shows the hand-free challenge verdict modal and dismisses it with Continue', async () => {
    const { socket, store } = await renderGame(makeView());

    await deliverState(
      { socket, seq: () => 2 },
      makeView(),
      [
        {
          type: 'challengeResolved',
          challengerId: 'p1',
          sourceId: 'p2',
          guilty: true,
          drawn: 4,
        },
      ],
    );

    expect(screen.getByText('Challenge!')).toBeOnTheScreen();
    expect(screen.getByText('Guilty — Aya draws 4')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Red 2')).toBeNull();
    expect(screen.queryByTestId('reveal-card-red2')).toBeNull();
    expect(store.getState().reveal).not.toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    expect(store.getState().reveal).toBeNull();
    expect(screen.queryByText('Challenge!')).toBeNull();
  });

  it('closes an open color sheet when the phase changes to matchOver', async () => {
    const { socket } = await renderGame(makeView());

    const wildCard = screen.getByTestId('hand-card-wild');
    await fireEvent.press(wildCard);
    await fireEvent.press(wildCard);
    expect(screen.getByText('Choose a color')).toBeOnTheScreen();

    await deliverState(
      { socket, seq: () => 2 },
      makeView({
        phase: 'matchOver',
        gameOverride: {
          phase: 'matchOver',
          roundResult: {
            round: 1,
            winnerId: 'p1',
            roundPoints: 55,
            scores: { p1: 55, p2: 0 },
            hands: { p1: [], p2: [red5, wild] },
            matchWinnerId: 'p1',
          },
        },
      }),
    );

    expect(screen.queryByText('Choose a color')).toBeNull();
    expect(screen.getByText('A wins!')).toBeOnTheScreen();
  });

  it('renders null and sets the notice when removed from the room', async () => {
    const { socket, store, unmount } = await renderGame(makeView());

    await act(async () => {
      socket.emitMessage({
        t: 'closed',
        reason: 'removed',
      });
    });

    expect(store.getState().view).toBeNull();
    expect(store.getState().notice).toBe('You were removed from the room');
    expect(screen.queryByTestId('table-center')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull();
    await unmount();

    const rerendered = await render(<GameScreen store={store} />);
    expect(rerendered.toJSON()).toBeNull();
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

    const rendered = await renderGame(makeView());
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

    await rendered.unmount();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('renders nothing when the view is null or still in the lobby', async () => {
    const emptyStore = createSessionStore({
      createSocket: () => {
        throw new Error('Socket should not be created');
      },
      generateCode: () => 'K7M2QX',
      now: () => 1_000,
      saveRecentRoom: jest.fn(),
      clearRecentRoom: jest.fn(),
    });
    const first = await render(<GameScreen store={emptyStore} />);
    expect(first.toJSON()).toBeNull();
    await first.unmount();

    const { store } = createConnectedStore(makeView({ phase: 'lobby' }));
    const second = await render(<GameScreen store={store} />);
    expect(second.toJSON()).toBeNull();
  });

  it('shows the top-bar emote button online, opens the sheet, sends an emote, and closes on success', async () => {
    const { socket } = await renderGame(makeView());

    const button = screen.getByTestId('emote-button');
    expect(button).toBe(screen.getByRole('button', { name: 'Emotes' }));
    expect(button).toBeEnabled();

    await fireEvent.press(button);
    expect(screen.getByTestId('emote-modal')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Emote' })).toBeOnTheScreen();
    expect(screen.getByTestId('emote-middle_finger')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('emote-laugh'));
    expect(socket.sent).toEqual([{ t: 'emote', emoteId: 'laugh' }]);
    expect(screen.queryByTestId('emote-modal')).toBeNull();
  });

  it('enforces the local cooldown before sending a second emote and keeps the sheet open on failure', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(10_000);
    try {
      const { socket } = await renderGame(makeView());

      await fireEvent.press(screen.getByTestId('emote-button'));
      await fireEvent.press(screen.getByTestId('emote-laugh'));
      expect(socket.sent).toEqual([{ t: 'emote', emoteId: 'laugh' }]);
      expect(screen.queryByTestId('emote-modal')).toBeNull();

      await fireEvent.press(screen.getByTestId('emote-button'));
      await fireEvent.press(screen.getByTestId('emote-cry'));
      expect(socket.sent).toEqual([{ t: 'emote', emoteId: 'laugh' }]);
      expect(screen.getByTestId('emote-modal')).toBeOnTheScreen();

      await act(async () => {
        jest.advanceTimersByTime(2_000);
      });
      await fireEvent.press(screen.getByTestId('emote-cry'));
      expect(socket.sent).toEqual([
        { t: 'emote', emoteId: 'laugh' },
        { t: 'emote', emoteId: 'cry' },
      ]);
      expect(screen.queryByTestId('emote-modal')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('renders opponent and self bubbles after incoming emotes and clears them after 2.5s', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(10_000);
    try {
      const { socket } = await renderGame(makeView());

      await act(async () => {
        socket.emitMessage({ t: 'emote', playerId: 'p2', emoteId: 'laugh' });
      });
      const opponentBubble = within(
        screen.getByTestId('seat-p2'),
      ).getByTestId('emote-bubble-p2');
      expect(opponentBubble).toBeOnTheScreen();
      expect(opponentBubble).toBe(screen.getByLabelText('Aya: Laugh'));
      expect(within(opponentBubble).getByText('😂')).toBeOnTheScreen();

      await act(async () => {
        socket.emitMessage({
          t: 'emote',
          playerId: 'p1',
          emoteId: 'middle_finger',
        });
      });
      const selfBubble = screen.getByTestId('emote-bubble-p1');
      expect(selfBubble).toBeOnTheScreen();
      expect(selfBubble).toBe(screen.getByLabelText('A: Middle finger'));
      expect(within(selfBubble).getByText('🖕')).toBeOnTheScreen();

      await act(async () => {
        jest.advanceTimersByTime(2_500);
      });
      expect(screen.queryByTestId('emote-bubble-p2')).toBeNull();
      expect(screen.queryByTestId('emote-bubble-p1')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('disables the emote button while disconnected and blocks opening the sheet', async () => {
    const { socket } = await renderGame(makeView());

    await act(async () => {
      socket.emitStatus('reconnecting');
    });

    const button = screen.getByTestId('emote-button');
    expect(button).toBeDisabled();
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.press(button);
    expect(screen.queryByTestId('emote-modal')).toBeNull();
  });

  it('closes an open emote sheet when the connection drops', async () => {
    const { socket } = await renderGame(makeView());

    await fireEvent.press(screen.getByTestId('emote-button'));
    expect(screen.getByTestId('emote-modal')).toBeOnTheScreen();

    await act(async () => {
      socket.emitStatus('reconnecting');
    });
    expect(screen.queryByTestId('emote-modal')).toBeNull();
  });

  it('hides all emote controls, sheet, and bubbles in training', async () => {
    const { store } = await renderGame(makeView(), { training: true });

    expect(screen.queryByTestId('emote-button')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Emotes' })).toBeNull();
    expect(screen.queryByTestId('emote-modal')).toBeNull();

    await act(async () => {
      store.setState({
        emotes: [
          { id: 1, playerId: 'p2', emoteId: 'laugh' },
          { id: 2, playerId: 'p1', emoteId: 'cry' },
        ],
      });
    });
    expect(screen.queryByTestId('emote-bubble-p2')).toBeNull();
    expect(screen.queryByTestId('emote-bubble-p1')).toBeNull();
  });

  it('sends an emote from the match result sheet and shows result-row bubbles at matchOver', async () => {
    const { socket } = await renderGame(matchOverView());

    expect(screen.getByTestId('match-result-modal')).toBeOnTheScreen();
    const button = screen.getByTestId('result-emote-button');
    expect(button.props.accessibilityLabel).toBe('Emotes');
    expect(button).toBeEnabled();

    await fireEvent.press(button);
    expect(screen.getByTestId('emote-modal')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('emote-laugh'));
    expect(socket.sent).toEqual([{ t: 'emote', emoteId: 'laugh' }]);
    expect(screen.queryByTestId('emote-modal')).toBeNull();

    await act(async () => {
      socket.emitMessage({ t: 'emote', playerId: 'p1', emoteId: 'laugh' });
      socket.emitMessage({ t: 'emote', playerId: 'p2', emoteId: 'cry' });
    });
    const p1Row = screen.getByTestId('match-row-p1');
    const p1Bubble = within(p1Row).getByTestId('emote-bubble-p1');
    expect(within(p1Row).getByLabelText('A: Laugh')).toBe(p1Bubble);
    const p2Row = screen.getByTestId('match-row-p2');
    const p2Bubble = within(p2Row).getByTestId('emote-bubble-p2');
    expect(within(p2Row).getByLabelText('Aya: Cry')).toBe(p2Bubble);
  });

  it('keeps table emotes working at roundOver', async () => {
    const view = makeView({
      phase: 'roundOver',
      gameOverride: {
        phase: 'roundOver',
        roundResult: {
          round: 1,
          winnerId: 'p1',
          roundPoints: 55,
          scores: { p1: 55, p2: 0 },
          hands: { p1: [], p2: [red5, wild] },
        },
      },
    });
    const { socket } = await renderGame(view);

    expect(screen.queryByTestId('match-result-modal')).toBeNull();
    await fireEvent.press(screen.getByTestId('emote-button'));
    await fireEvent.press(screen.getByTestId('emote-clap'));
    expect(socket.sent).toEqual([{ t: 'emote', emoteId: 'clap' }]);

    await act(async () => {
      socket.emitMessage({ t: 'emote', playerId: 'p2', emoteId: 'clap' });
    });
    expect(
      within(screen.getByTestId('seat-p2')).getByTestId('emote-bubble-p2'),
    ).toBe(screen.getByLabelText('Aya: Clap'));
  });
});

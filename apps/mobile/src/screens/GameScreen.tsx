import * as Clipboard from 'expo-clipboard';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type HostInstance,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Card, RoomPlayerInfo } from '@uno/protocol';
import { useStore } from 'zustand';

import { CardBack, CardView } from '@/components/CardView';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmoteBubble } from '@/components/EmoteBubble';
import { Hand } from '@/components/Hand';
import { PaperPanel } from '@/components/PaperPanel';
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
import {
  derivePenaltyBanner,
  derivePrompt,
  deriveSeatSlots,
  deriveUnoButton,
  reconnectPrompt,
  shouldShowReconnectScrim,
  type SeatPosition,
} from '@/game/derive';
import {
  DRAW_FLIGHT_MS,
  DRAW_FLIGHT_STAGGER_MS,
  PLAY_FLIGHT_MS,
  drawFlightTiming,
  findDrawEvent,
  findPlayEvent,
  resolvePlayOriginRect,
  shouldDeferTopCardSwap,
  type Point,
  type Rect,
} from '@/game/animation';
import {
  initialHandUi,
  nextHandUi,
  reconcileHandUi,
  type HandEvent,
  type HandUiState,
} from '@/game/handInteraction';
import { haptic } from '@/game/haptics';
import { summarizeResult } from '@/game/results';
import { playSound, SOUND_CUES, type SoundCue } from '@/game/sounds';
import { turnDemandKey } from '@/game/turn';
import { useAppActive } from '@/net/useAppActive';
import {
  useSession,
  type ActiveEmote,
  type SessionStore,
} from '@/store/session';
import { useWalletStore } from '@/store/wallet';
import { durations } from '@/theme/motion';
import { PaperBackground } from '@/theme/PaperBackground';
import {
  cardSizes,
  fonts,
  fontSizes,
  radii,
  shadows,
  type ThemeColors,
} from '@/theme/tokens';
import { useReducedMotion } from '@/theme/useReducedMotion';
import { useThemedStyles } from '@/theme/useTheme';

export interface GameScreenProps {
  store?: SessionStore;
  training?: boolean;
}

const SEAT_SLOT_STYLES: Record<SeatPosition, ViewStyle> = {
  topCenter: {
    top: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  topLeft: {
    top: 16,
    left: 8,
  },
  topRight: {
    top: 16,
    right: 8,
  },
  left: {
    top: 96,
    left: 4,
  },
  right: {
    top: 96,
    right: 4,
  },
};

interface RootMetrics {
  originX: number;
  originY: number;
  width: number;
  height: number;
}

const INITIAL_ROOT_METRICS: RootMetrics = {
  originX: 0,
  originY: 0,
  width: 0,
  height: 0,
};

interface PlayFlightInfo {
  id: number;
  playerId: string;
  card: Card;
  from: Point;
  to: Point;
}

interface CardFlightInfo {
  id: number;
  playerId: string;
  count: number;
  from: Point;
  to: Point;
}

interface SeatRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function latestEmoteFor(
  emotes: readonly ActiveEmote[],
  playerId: string,
): ActiveEmote | null {
  let active: ActiveEmote | null = null;
  for (const emote of emotes) {
    if (emote.playerId === playerId) {
      active = emote;
    }
  }
  return active;
}

function sameRect(a: SeatRect | null, b: SeatRect | null): boolean {
  if (a === b) {
    return true;
  }
  if (a === null || b === null) {
    return false;
  }
  return (
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height
  );
}

function centerOf(rect: Rect): Point {
  return {
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height / 2,
  };
}

function flightTargetForSeat(
  position: SeatPosition | null,
  width: number,
  height: number,
): { x: number; y: number } {
  const { width: miniWidth, height: miniHeight } = cardSizes.mini;
  let centerX = width / 2;
  let centerY = height - 190;
  if (position === 'topCenter') {
    centerX = width / 2;
    centerY = 120;
  } else if (position === 'topLeft') {
    centerX = 72;
    centerY = 112;
  } else if (position === 'topRight') {
    centerX = width - 72;
    centerY = 112;
  } else if (position === 'left') {
    centerX = 64;
    centerY = 292;
  } else if (position === 'right') {
    centerX = width - 64;
    centerY = 292;
  }
  return { x: centerX - miniWidth / 2, y: centerY - miniHeight / 2 };
}

function PlayFlight({
  flight,
  reducedMotion,
  onDone,
}: {
  flight: PlayFlightInfo;
  reducedMotion: boolean;
  onDone(id: number): void;
}) {
  const styles = useThemedStyles(createStyles);
  const progress = useSharedValue(0);
  const { id } = flight;
  const { width, height } = cardSizes.discard;
  const fromX = flight.from.x;
  const fromY = flight.from.y;
  const deltaX = flight.to.x - fromX;
  const deltaY = flight.to.y - fromY;

  useEffect(() => {
    progress.value = 0;
    if (reducedMotion) {
      onDone(id);
      return undefined;
    }
    let finished = false;
    progress.value = withTiming(
      1,
      { duration: PLAY_FLIGHT_MS, easing: Easing.out(Easing.cubic) },
      (done) => {
        if (done === true) {
          finished = true;
          runOnJS(onDone)(id);
        }
      },
    );
    return () => {
      cancelAnimation(progress);
      if (!finished) {
        onDone(id);
      }
    };
  }, [id, onDone, progress, reducedMotion]);

  const style = useAnimatedStyle(() => {
    const p = progress.value;
    const centerX = fromX + deltaX * p;
    const centerY = fromY + deltaY * p - 36 * 4 * p * (1 - p);
    return {
      transform: [
        { translateX: centerX - width / 2 },
        { translateY: centerY - height / 2 },
        { rotate: `${8 - 12 * p}deg` },
        { scale: 0.84 + 0.16 * p },
      ],
    };
  });

  return (
    <Animated.View
      pointerEvents="none"
      testID="play-flight"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.playFlight, style]}
    >
      <CardView card={flight.card} size="discard" accessible={false} />
    </Animated.View>
  );
}

function DrawFlightCard({
  clock,
  index,
  totalDurationMs,
  from,
  to,
}: {
  clock: SharedValue<number>;
  index: number;
  totalDurationMs: number;
  from: Point;
  to: Point;
}) {
  const styles = useThemedStyles(createStyles);
  const { width: miniWidth, height: miniHeight } = cardSizes.mini;
  const fromX = from.x;
  const fromY = from.y;
  const deltaX = to.x - fromX;
  const deltaY = to.y - fromY;
  const delayMs = index * DRAW_FLIGHT_STAGGER_MS;

  const style = useAnimatedStyle(() => {
    const elapsed = clock.value * totalDurationMs;
    const raw = (elapsed - delayMs) / DRAW_FLIGHT_MS;
    const clamped = raw < 0 ? 0 : raw > 1 ? 1 : raw;
    // Ease-out quad per card; keeps the stagger worklet-only via the clock.
    const p = 1 - (1 - clamped) * (1 - clamped);
    const centerX = fromX + deltaX * p;
    const centerY = fromY + deltaY * p - 22 * 4 * p * (1 - p);
    return {
      transform: [
        { translateX: centerX - miniWidth / 2 },
        { translateY: centerY - miniHeight / 2 },
        { rotate: `${-14 + p * 28}deg` },
        { scale: 1 - p * 0.25 },
      ],
      opacity: p < 0.1 ? p * 10 : p > 0.85 ? (1 - p) * 6.67 : 1,
    };
  });

  return (
    <Animated.View style={[styles.flightCard, style]}>
      <CardBack size="mini" accessible={false} />
    </Animated.View>
  );
}

function CardFlight({
  flight,
  reducedMotion,
  onDone,
}: {
  flight: CardFlightInfo;
  reducedMotion: boolean;
  onDone(id: number): void;
}) {
  const styles = useThemedStyles(createStyles);
  const clock = useSharedValue(0);
  const { id } = flight;
  const timing = drawFlightTiming(flight.count);

  useEffect(() => {
    clock.value = 0;
    if (reducedMotion || timing.cards === 0) {
      onDone(id);
      return undefined;
    }
    let finished = false;
    clock.value = withTiming(
      1,
      { duration: timing.durationMs, easing: Easing.linear },
      (done) => {
        if (done === true) {
          finished = true;
          runOnJS(onDone)(id);
        }
      },
    );
    return () => {
      cancelAnimation(clock);
      if (!finished) {
        onDone(id);
      }
    };
  }, [clock, id, onDone, reducedMotion, timing.cards, timing.durationMs]);

  return (
    <View
      pointerEvents="none"
      testID="card-flight"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.flight}
    >
      {Array.from({ length: timing.cards }, (_, index) => (
        <DrawFlightCard
          key={index}
          clock={clock}
          index={index}
          totalDurationMs={timing.durationMs}
          from={flight.from}
          to={flight.to}
        />
      ))}
    </View>
  );
}

function SeatSlotView({
  playerId,
  style,
  onMeasure,
  children,
}: {
  playerId: string;
  style: StyleProp<ViewStyle>;
  onMeasure(playerId: string, rect: Rect | null): void;
  children: ReactNode;
}) {
  const ref = useRef<HostInstance>(null);
  const onMeasureRef = useRef(onMeasure);
  const generationRef = useRef(0);

  useEffect(() => {
    onMeasureRef.current = onMeasure;
  }, [onMeasure]);

  const measure = useCallback(() => {
    const node = ref.current;
    if (node === null || typeof node.measureInWindow !== 'function') {
      return;
    }
    const generation = generationRef.current;
    try {
      node.measureInWindow((x, y, width, height) => {
        if (generationRef.current !== generation) {
          return;
        }
        if (width > 0 && height > 0) {
          onMeasureRef.current(playerId, { x, y, width, height });
        }
      });
    } catch {
      // Measurement is best-effort; flights fall back to instant updates.
    }
  }, [playerId]);

  useEffect(() => {
    return () => {
      generationRef.current += 1;
      onMeasureRef.current(playerId, null);
    };
  }, [playerId]);

  return (
    <View ref={ref} collapsable={false} style={style} onLayout={measure}>
      {children}
    </View>
  );
}

export function GameScreen({
  store = useSession,
  training = false,
}: GameScreenProps) {
  const view = useStore(store, (state) => state.view);
  const status = useStore(store, (state) => state.status);
  const statusSince = useStore(store, (state) => state.statusSince);
  const synced = useStore(store, (state) => state.synced);
  const eventKey = useStore(store, (state) => state.eventKey);
  const events = useStore(store, (state) => state.events);
  const reveal = useStore(store, (state) => state.reveal);
  const terminal = useStore(store, (state) => state.terminal);
  const seerReveal = useStore(store, (state) => state.seerReveal);
  const emotes = useStore(store, (state) => state.emotes);
  const walletPoints = useWalletStore((state) => state.points);
  const seerCount = useWalletStore((state) => state.inventory.seer);
  const shieldCount = useWalletStore((state) => state.inventory.shield);
  const reducedMotion = useReducedMotion();
  const appActive = useAppActive();
  const styles = useThemedStyles(createStyles);
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  const [handUi, setHandUi] = useState<HandUiState>(initialHandUi);
  const [menuOpen, setMenuOpen] = useState(false);
  const [emoteSheetOpen, setEmoteSheetOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [confirmForfeit, setConfirmForfeit] = useState(false);
  const [pendingRemove, setPendingRemove] = useState<RoomPlayerInfo | null>(
    null,
  );
  const [now, setNow] = useState(() => Date.now());
  const [offlineDeadline, setOfflineDeadline] = useState<number | null>(null);
  const [flight, setFlight] = useState<CardFlightInfo | null>(null);
  const [playFlight, setPlayFlight] = useState<PlayFlightInfo | null>(null);
  const [seatRects, setSeatRects] = useState<Record<string, SeatRect>>({});
  const [rootMetrics, setRootMetrics] =
    useState<RootMetrics>(INITIAL_ROOT_METRICS);
  const [, setTopCardRevision] = useState(0);
  const handUiRef = useRef<HandUiState>(initialHandUi());
  const flightIdRef = useRef(0);
  const playFlightIdRef = useRef(0);
  const animationEventKeyRef = useRef(0);
  const warningEventKeyRef = useRef(0);
  const soundEventKeyRef = useRef(0);
  const turnSoundKeyRef = useRef<string | null>(null);
  const turnSoundMountedRef = useRef(false);
  const celebratedWinRef = useRef(false);
  const rootRef = useRef<HostInstance>(null);
  const rootMetricsRef = useRef<RootMetrics>(INITIAL_ROOT_METRICS);
  const seatRectsRef = useRef<Record<string, SeatRect>>({});
  const discardRectRef = useRef<Rect | null>(null);
  const drawPileRectRef = useRef<Rect | null>(null);
  const cardRectsRef = useRef<Record<string, Rect>>({});
  const pendingSelfPlayRef = useRef<{
    cardId: string;
    rect: Rect | null;
  } | null>(null);
  const roundKeyRef = useRef<string | null>(null);
  const displayedTopCardRef = useRef<Card | null>(null);
  const deferredTopCardRef = useRef(false);

  const latestTopCard = view?.game?.topCard ?? null;
  const isUnhandledFrame = eventKey !== animationEventKeyRef.current;
  const pendingPlayEvent =
    isUnhandledFrame &&
    view !== null &&
    view.phase !== 'lobby' &&
    view.game !== null
      ? findPlayEvent(events)
      : null;
  const pendingPlayOrigin =
    pendingPlayEvent !== null && view !== null
      ? resolvePlayOriginRect(
          pendingPlayEvent,
          view.you.id,
          pendingSelfPlayRef.current,
          cardRectsRef.current,
          seatRectsRef.current,
        )
      : null;
  const deferTopCardSwap = shouldDeferTopCardSwap({
    hasActiveFlight: playFlight !== null,
    isNewFrame: isUnhandledFrame,
    hasPlayEvent: pendingPlayEvent !== null,
    reducedMotion,
    hasDiscardRect: discardRectRef.current !== null,
    hasOriginRect: pendingPlayOrigin !== null,
  });
  const displayedTopCard = deferTopCardSwap
    ? displayedTopCardRef.current
    : latestTopCard;
  deferredTopCardRef.current = deferTopCardSwap;

  const connected = status === 'open' && synced;
  const active = view !== null && view.phase !== 'lobby';
  const gameForCue = view?.game ?? null;
  const needsDraw =
    connected &&
    appActive &&
    gameForCue !== null &&
    gameForCue.phase === 'playing' &&
    gameForCue.you.canDraw &&
    gameForCue.you.playableCardIds.length === 0;

  useEffect(() => {
    if (!needsDraw || reducedMotion) {
      return undefined;
    }
    const interval = setInterval(() => {
      void haptic('nudge', reducedMotion);
    }, 2000);
    return () => {
      clearInterval(interval);
    };
  }, [needsDraw, reducedMotion]);

  useEffect(() => {
    if (!active) {
      return undefined;
    }
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        setConfirmLeave(true);
        return true;
      },
    );
    return () => {
      subscription.remove();
    };
  }, [active]);

  useEffect(() => {
    if (
      view === null ||
      view.phase !== 'playing' ||
      view.offlineWaitInMs === null
    ) {
      setOfflineDeadline(null);
      return;
    }
    const current = Date.now();
    setNow(current);
    setOfflineDeadline(current + view.offlineWaitInMs);
  }, [eventKey, view]);

  const shouldTick =
    (!connected && statusSince !== null && terminal === null) ||
    offlineDeadline !== null;

  useEffect(() => {
    if (!shouldTick) {
      return undefined;
    }
    setNow(Date.now());
    const interval = setInterval(() => {
      setNow(Date.now());
    }, 500);
    return () => {
      clearInterval(interval);
    };
  }, [shouldTick]);

  useEffect(() => {
    if (view === null || view.phase !== 'matchOver') {
      celebratedWinRef.current = false;
      return;
    }
    const matchWinnerId = view.game?.roundResult?.matchWinnerId ?? null;
    if (matchWinnerId !== view.you.id || celebratedWinRef.current) {
      return;
    }
    celebratedWinRef.current = true;
    if (connected && appActive) {
      playSound('win');
      if (!reducedMotion) {
        void haptic('win', reducedMotion);
      }
    }
  }, [appActive, connected, reducedMotion, view]);

  useEffect(() => {
    if (view === null || eventKey === soundEventKeyRef.current) {
      return;
    }
    soundEventKeyRef.current = eventKey;
    if (!connected || !appActive) {
      return;
    }
    const cues = new Set<SoundCue>();
    for (const event of events) {
      if (event.type === 'cardPlayed' || event.type === 'cardStacked') {
        cues.add('play');
      } else if (
        event.type === 'cardsDrawn' ||
        event.type === 'penaltyAccepted'
      ) {
        cues.add('draw');
      } else if (event.type === 'unoCalled' || event.type === 'unoCaught') {
        cues.add('uno');
      }
    }
    for (const cue of SOUND_CUES) {
      if (cues.has(cue)) {
        playSound(cue);
      }
    }
  }, [appActive, connected, eventKey, events, view]);

  useEffect(() => {
    const key = turnDemandKey(view);
    if (!turnSoundMountedRef.current) {
      turnSoundMountedRef.current = true;
      turnSoundKeyRef.current = key;
      return;
    }
    const previousKey = turnSoundKeyRef.current;
    turnSoundKeyRef.current = key;
    if (connected && appActive && key !== null && key !== previousKey) {
      playSound('turn');
    }
  }, [appActive, connected, eventKey, view]);

  useEffect(() => {
    if (view === null || eventKey === warningEventKeyRef.current) {
      return;
    }
    warningEventKeyRef.current = eventKey;
    if (!connected || !appActive || terminal !== null) {
      return;
    }
    const viewerId = view.you.id;
    const shouldWarn = events.some((event) => {
      if (event.type === 'unoCaught') {
        return event.targetId === viewerId;
      }
      if (event.type === 'challengeResolved') {
        if (event.challengerId === viewerId && !event.guilty) {
          return true;
        }
        if (event.sourceId === viewerId && event.guilty) {
          return true;
        }
      }
      return false;
    });
    if (shouldWarn) {
      playSound('warning');
      if (!reducedMotion) {
        void haptic('warning', reducedMotion);
      }
    }
  }, [appActive, connected, eventKey, events, reducedMotion, terminal, view]);

  useEffect(() => {
    const nextKey =
      view !== null && view.phase === 'playing' && view.game !== null
        ? `${view.code}:${view.game.round}`
        : null;
    if (nextKey === null || nextKey !== roundKeyRef.current) {
      cardRectsRef.current = {};
      pendingSelfPlayRef.current = null;
    }
    roundKeyRef.current = nextKey;
  }, [view]);

  useEffect(() => {
    if (view === null || view.phase === 'lobby' || view.game === null) {
      setPlayFlight(null);
      setFlight(null);
      pendingSelfPlayRef.current = null;
      cardRectsRef.current = {};
      return;
    }
    if (eventKey === animationEventKeyRef.current) {
      return;
    }
    animationEventKeyRef.current = eventKey;
    const pendingOrigin = pendingSelfPlayRef.current;
    pendingSelfPlayRef.current = null;

    if (reducedMotion) {
      setPlayFlight(null);
      setFlight(null);
      return;
    }

    const metrics = rootMetricsRef.current;
    const canvasWidth = metrics.width > 0 ? metrics.width : windowWidth;
    const canvasHeight = metrics.height > 0 ? metrics.height : windowHeight;
    const toLocal = (rect: Rect): Rect => ({
      x: rect.x - metrics.originX,
      y: rect.y - metrics.originY,
      width: rect.width,
      height: rect.height,
    });

    let nextPlay: PlayFlightInfo | null = null;
    const playEvent = findPlayEvent(events);
    if (playEvent !== null) {
      const discardRect = discardRectRef.current;
      const isSelf = playEvent.playerId === view.you.id;
      const originRect = resolvePlayOriginRect(
        playEvent,
        view.you.id,
        pendingOrigin,
        cardRectsRef.current,
        seatRectsRef.current,
      );
      if (isSelf) {
        delete cardRectsRef.current[playEvent.card.id];
      }
      if (discardRect !== null && originRect !== null) {
        playFlightIdRef.current += 1;
        nextPlay = {
          id: playFlightIdRef.current,
          playerId: playEvent.playerId,
          card: playEvent.card,
          from: centerOf(toLocal(originRect)),
          to: centerOf(toLocal(discardRect)),
        };
      }
    }
    setPlayFlight(nextPlay);
    if (nextPlay === null && deferredTopCardRef.current) {
      deferredTopCardRef.current = false;
      setTopCardRevision((value) => value + 1);
    }

    let nextDraw: CardFlightInfo | null = null;
    const drawEvent = findDrawEvent(events);
    if (drawEvent !== null && drawEvent.count > 0) {
      const drawRect = drawPileRectRef.current;
      const from =
        drawRect !== null
          ? centerOf(toLocal(drawRect))
          : { x: canvasWidth * 0.3, y: canvasHeight * 0.48 };
      let to: Point;
      if (drawEvent.playerId === view.you.id) {
        to = { x: canvasWidth / 2, y: canvasHeight - 110 };
      } else {
        const seatRect = seatRectsRef.current[drawEvent.playerId] ?? null;
        if (seatRect !== null) {
          to = centerOf(toLocal(seatRect));
        } else {
          const slotPosition =
            deriveSeatSlots(view).find(
              (slot) => slot.player.id === drawEvent.playerId,
            )?.position ?? null;
          const fallback = flightTargetForSeat(
            slotPosition,
            canvasWidth,
            canvasHeight,
          );
          to = {
            x: fallback.x + cardSizes.mini.width / 2,
            y: fallback.y + cardSizes.mini.height / 2,
          };
        }
      }
      flightIdRef.current += 1;
      nextDraw = {
        id: flightIdRef.current,
        playerId: drawEvent.playerId,
        count: drawEvent.count,
        from,
        to,
      };
    }
    setFlight(nextDraw);
  }, [eventKey, events, reducedMotion, view, windowHeight, windowWidth]);

  useEffect(() => {
    if (reducedMotion) {
      setFlight(null);
      setPlayFlight(null);
      pendingSelfPlayRef.current = null;
      cardRectsRef.current = {};
    }
  }, [reducedMotion]);

  useEffect(() => {
    if (!deferTopCardSwap) {
      displayedTopCardRef.current = latestTopCard;
    }
  }, [deferTopCardSwap, latestTopCard]);

  useEffect(() => {
    return () => {
      pendingSelfPlayRef.current = null;
    };
  }, []);

  const handleFlightDone = useCallback((id: number) => {
    setFlight((current) =>
      current !== null && current.id === id ? null : current,
    );
  }, []);

  const handlePlayFlightDone = useCallback((id: number) => {
    setPlayFlight((current) =>
      current !== null && current.id === id ? null : current,
    );
  }, []);

  const handleDiscardRect = useCallback((rect: Rect | null) => {
    discardRectRef.current = rect;
  }, []);

  const handleDrawPileRect = useCallback((rect: Rect | null) => {
    drawPileRectRef.current = rect;
  }, []);

  const handleCardPlayStart = useCallback(
    (cardId: string, rect: Rect | null) => {
      if (rect !== null) {
        cardRectsRef.current[cardId] = rect;
      }
      const pending = pendingSelfPlayRef.current;
      if (pending !== null && pending.cardId === cardId && rect !== null) {
        pendingSelfPlayRef.current = { cardId, rect };
      }
    },
    [],
  );

  const handleSeatRect = useCallback((playerId: string, rect: Rect | null) => {
    const current = seatRectsRef.current[playerId] ?? null;
    if (rect === null) {
      if (current === null) {
        return;
      }
      const next = { ...seatRectsRef.current };
      delete next[playerId];
      seatRectsRef.current = next;
      setSeatRects(next);
      return;
    }
    if (sameRect(current, rect)) {
      return;
    }
    const next = { ...seatRectsRef.current, [playerId]: rect };
    seatRectsRef.current = next;
    setSeatRects(next);
  }, []);

  const handleRootLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    const base: RootMetrics = {
      ...rootMetricsRef.current,
      width,
      height,
    };
    rootMetricsRef.current = base;
    setRootMetrics((current) =>
      current.originX === base.originX &&
      current.originY === base.originY &&
      current.width === base.width &&
      current.height === base.height
        ? current
        : base,
    );
    const node = rootRef.current;
    if (node === null || typeof node.measureInWindow !== 'function') {
      return;
    }
    try {
      node.measureInWindow((x, y, measuredWidth, measuredHeight) => {
        const next: RootMetrics = {
          originX: x,
          originY: y,
          width: measuredWidth > 0 ? measuredWidth : width,
          height: measuredHeight > 0 ? measuredHeight : height,
        };
        rootMetricsRef.current = next;
        setRootMetrics((current) =>
          current.originX === next.originX &&
          current.originY === next.originY &&
          current.width === next.width &&
          current.height === next.height
            ? current
            : next,
        );
      });
    } catch {
      // Keep the layout dimensions as a fallback origin.
    }
  }, []);

  useEffect(() => {
    const current = handUiRef.current;
    const next =
      view === null || view.phase !== 'playing' || view.game === null
        ? initialHandUi()
        : reconcileHandUi(current, {
            hand: view.game.you.hand,
            playableIds: view.game.you.playableCardIds,
          });
    handUiRef.current = next;
    setHandUi(next);
  }, [view, eventKey]);

  useEffect(() => {
    if (!active || !connected || terminal !== null) {
      setMenuOpen(false);
      setEmoteSheetOpen(false);
      setConfirmLeave(false);
      setConfirmClose(false);
      setConfirmForfeit(false);
      setPendingRemove(null);
    }
  }, [active, connected, terminal]);

  useEffect(() => {
    if (training) {
      setEmoteSheetOpen(false);
    }
  }, [training]);

  useEffect(() => {
    if (view === null || training || view.phase !== 'playing') {
      setConfirmForfeit(false);
    }
  }, [training, view?.phase]);

  if (view === null || view.phase === 'lobby') {
    return null;
  }

  const game = view.game;
  const elapsed =
    statusSince === null ? 0 : Math.max(0, now - statusSince);
  const offlineWaitActive =
    view.phase === 'playing' && view.offlineWaitInMs !== null;
  const rawRemainingOfflineMs =
    offlineWaitActive && offlineDeadline !== null
      ? Math.max(0, offlineDeadline - now)
      : null;
  const remainingOfflineMs =
    rawRemainingOfflineMs === null
      ? null
      : view.offlineWaitInMs === null
        ? rawRemainingOfflineMs
        : Math.min(rawRemainingOfflineMs, view.offlineWaitInMs);
  const promptText = connected
    ? derivePrompt({ ...view, offlineWaitInMs: remainingOfflineMs })
    : reconnectPrompt(elapsed);
  const penaltyBanner = derivePenaltyBanner(view);
  const seatSlots = deriveSeatSlots(view);
  const summary = summarizeResult(view);
  const selfEmote = training ? null : latestEmoteFor(emotes, view.you.id);
  const hand = game?.you.hand ?? [];
  const playableIds = game?.you.playableCardIds ?? [];
  const canPass = game?.you.canPass ?? false;
  const unoMode =
    game === null ? 'hidden' : deriveUnoButton(game, view.settings.callUno);
  const pending = game?.pending ?? null;
  const pendingPenalty =
    pending !== null &&
    pending.kind === 'penalty' &&
    pending.youAreResponder
      ? pending
      : null;
  const sheet = handUi.sheet;
  const revealSourceName =
    reveal === null
      ? 'Player'
      : (view.players.find((player) => player.id === reveal.sourceId)?.name ??
        game?.players.find((player) => player.id === reveal.sourceId)?.name ??
        'Player');

  const handContext = {
    hand,
    playableIds,
  };

  const dispatchHandEvent = (event: HandEvent) => {
    if (!connected || view.phase !== 'playing' || game === null) {
      return;
    }
    const current = handUiRef.current;
    const transition = nextHandUi(current, event, handContext);
    handUiRef.current = transition.state;
    setHandUi(transition.state);
    if (
      event.type === 'tapCard' &&
      transition.command === null &&
      transition.state.selectedCardId !== null &&
      transition.state.selectedCardId !== current.selectedCardId
    ) {
      playSound('select');
      void haptic('select', reducedMotion);
    }
    if (transition.command !== null) {
      void haptic('play', reducedMotion);
      const command = transition.command;
      pendingSelfPlayRef.current = {
        cardId: command.cardId,
        rect: cardRectsRef.current[command.cardId] ?? null,
      };
      store.getState().sendAction({
        type: 'playCard',
        cardId: command.cardId,
        ...(command.chosenColor !== undefined
          ? { chosenColor: command.chosenColor }
          : {}),
      });
    }
  };

  const handleDismissSheet = () => {
    const transition = nextHandUi(
      handUiRef.current,
      { type: 'dismissSheet' },
      handContext,
    );
    handUiRef.current = transition.state;
    setHandUi(transition.state);
  };

  const handleDraw = () => {
    if (connected) {
      void haptic('draw', reducedMotion);
      store.getState().sendAction({ type: 'drawCard' });
    }
  };

  const handlePassTurn = () => {
    if (connected) {
      store.getState().sendAction({ type: 'passTurn' });
    }
  };

  const handleUno = () => {
    if (connected) {
      store.getState().sendAction({ type: 'callUno' });
    }
  };

  const handleCatchUno = (_playerId: string) => {
    if (connected) {
      store.getState().sendAction({ type: 'catchUno' });
    }
  };

  const handleAcceptPenalty = () => {
    if (connected) {
      store.getState().sendAction({ type: 'acceptPenalty' });
    }
  };

  const handleChallenge = () => {
    if (connected) {
      store.getState().sendAction({ type: 'challengeWild4' });
    }
  };

  const handleUseShield = () => {
    if (connected) {
      store.getState().sendAction({ type: 'useShield' });
    }
  };

  const handleUseSeer = () => {
    setMenuOpen(false);
    if (connected) {
      store.getState().useSeer();
    }
  };

  const handleCopyCode = () => {
    Clipboard.setStringAsync(view.code)
      .then(() => {
        store.getState().toast('Room code copied');
      })
      .catch(() => {});
  };

  const handleMenuRemove = (playerId: string) => {
    const player = view.players.find((item) => item.id === playerId);
    if (player === undefined) {
      return;
    }
    setMenuOpen(false);
    setPendingRemove(player);
  };

  const handleMenuForfeit = () => {
    setMenuOpen(false);
    setConfirmForfeit(true);
  };

  const handleConfirmForfeit = () => {
    setConfirmForfeit(false);
    if (!connected) {
      return;
    }
    store.getState().forfeit();
  };

  const handleConfirmLeave = () => {
    setConfirmLeave(false);
    store.getState().leaveRoom();
  };

  const handleConfirmClose = () => {
    setConfirmClose(false);
    store.getState().closeRoom();
  };

  const handleConfirmRemove = () => {
    if (pendingRemove === null) {
      return;
    }
    const playerId = pendingRemove.id;
    setPendingRemove(null);
    store.getState().removePlayer(playerId);
  };

  const leaveMessage = training
    ? 'Return to Home? Training progress is not saved.'
    : view.phase === 'playing'
      ? 'Leaving mid-round returns your cards to the draw pile.'
      : 'You can rejoin with this code while your seat is still open.';

  const opponentName =
    view.players.find((player) => player.id !== view.you.id)?.name ?? 'Player';
  const forfeitMessage =
    view.players.length === 2
      ? `You concede the match. ${opponentName} gets your hand points + 100.`
      : 'You concede and leave the room. Every other player gets your hand points + 100.';

  return (
    <PaperBackground>
      <View
        ref={rootRef}
        collapsable={false}
        onLayout={handleRootLayout}
        style={styles.root}
      >
        <SafeAreaView
          edges={['top', 'bottom', 'left', 'right']}
          style={styles.safeArea}
        >
          <View style={styles.topBar}>
            {!training ? (
              <View style={styles.menuWrap}>
                <View
                  pointerEvents="none"
                  style={[
                    styles.menuShadow,
                    {
                      transform: [
                        { translateX: shadows.button.dx },
                        { translateY: shadows.button.dy },
                      ],
                    },
                  ]}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Emotes"
                  accessibilityState={{ disabled: !connected }}
                  disabled={!connected}
                  onPress={() => {
                    if (connected) {
                      setEmoteSheetOpen(true);
                    }
                  }}
                  testID="emote-button"
                  style={({ pressed }) => [
                    styles.menuButton,
                    !connected && styles.disabledButton,
                    pressed && connected
                      ? {
                          transform: [
                            { translateX: shadows.button.dx },
                            { translateY: shadows.button.dy },
                          ],
                        }
                      : null,
                  ]}
                >
                  <Text style={styles.menuGlyph}>☺</Text>
                </Pressable>
              </View>
            ) : null}
            <View style={styles.menuWrap}>
              <View
                pointerEvents="none"
                style={[
                  styles.menuShadow,
                  {
                    transform: [
                      { translateX: shadows.button.dx },
                      { translateY: shadows.button.dy },
                    ],
                  },
                ]}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Menu"
                onPress={() => setMenuOpen(true)}
                style={({ pressed }) => [
                  styles.menuButton,
                  pressed
                    ? {
                        transform: [
                          { translateX: shadows.button.dx },
                          { translateY: shadows.button.dy },
                        ],
                      }
                    : null,
                ]}
              >
                <Text style={styles.menuGlyph}>⋯</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.seatArea}>
            {seatSlots.map((slot) => (
              <SeatSlotView
                key={slot.player.id}
                playerId={slot.player.id}
                onMeasure={handleSeatRect}
                style={[styles.seatSlot, SEAT_SLOT_STYLES[slot.position]]}
              >
                <Seat
                  player={slot.player}
                  tintIndex={slot.tintIndex}
                  isCurrent={game?.currentPlayerId === slot.player.id}
                  unoWindowOpen={game?.unoWindow?.playerId === slot.player.id}
                  canCatchUno={game?.you.canCatchUno ?? false}
                  offlineWaitInMs={remainingOfflineMs}
                  disabled={!connected}
                  countPulseKey={
                    flight !== null && flight.playerId === slot.player.id
                      ? flight.id
                      : null
                  }
                  activeEmote={
                    training
                      ? null
                      : latestEmoteFor(emotes, slot.player.id)
                  }
                  onCatchUno={handleCatchUno}
                />
              </SeatSlotView>
            ))}
          </View>

          {penaltyBanner !== null ? (
            <View style={styles.bannerWrap}>
              <PenaltyBanner text={penaltyBanner} />
            </View>
          ) : null}

          <View style={styles.tableArea}>
            <TableCenter
              topCard={displayedTopCard}
              drawPileCount={game?.drawPileCount ?? 0}
              activeColor={game?.activeColor ?? null}
              canDraw={(game?.you.canDraw ?? false) && connected}
              disabled={!connected}
              needsDraw={needsDraw}
              onDiscardRect={handleDiscardRect}
              onDrawPileRect={handleDrawPileRect}
              onDraw={handleDraw}
            />
          </View>

          <View style={styles.bottomArea}>
            <View style={styles.selfStatusWrap}>
              <View
                accessible
                accessibilityLabel={`You, ${hand.length} cards, ${walletPoints} points`}
                testID="self-status"
                style={styles.selfStatus}
              >
                <Text style={styles.selfName}>You</Text>
                <View style={styles.selfPill}>
                  <CardBack size="mini" accessible={false} />
                  <Text testID="self-card-count" style={styles.selfCountText}>
                    {hand.length}
                  </Text>
                </View>
                <View style={styles.selfPill}>
                  <Text
                    testID="self-wallet-points"
                    style={styles.selfPointsText}
                  >
                    {walletPoints} pts
                  </Text>
                </View>
              </View>
              {selfEmote !== null ? (
                <View pointerEvents="none" style={styles.selfEmote}>
                  <EmoteBubble
                    key={selfEmote.id}
                    playerId={view.you.id}
                    playerName={view.you.name}
                    emoteId={selfEmote.emoteId}
                  />
                </View>
              ) : null}
            </View>
            <PromptBar text={promptText} />
            {pendingPenalty !== null ? (
              <PenaltyTray
                count={pendingPenalty.count}
                challengeable={pendingPenalty.challengeable}
                canStack={(game?.you.stackableCardIds.length ?? 0) > 0}
                shieldCount={training ? 0 : shieldCount}
                disabled={!connected}
                onAccept={handleAcceptPenalty}
                onChallenge={handleChallenge}
                onShield={handleUseShield}
              />
            ) : null}
            {unoMode !== 'hidden' ? (
              <View style={styles.unoRow}>
                <UnoButton
                  mode={unoMode}
                  disabled={!connected}
                  onPress={handleUno}
                />
              </View>
            ) : null}
            <Hand
              hand={hand}
              playableIds={playableIds}
              selectedCardId={handUi.selectedCardId}
              drawnCardId={game?.you.drawnCardId ?? null}
              canPass={canPass}
              disabled={!connected}
              onTapCard={(cardId) =>
                dispatchHandEvent({ type: 'tapCard', cardId })
              }
              onCardPlayStart={handleCardPlayStart}
              onPassTurn={handlePassTurn}
            />
          </View>
        </SafeAreaView>

        <ColorPickerSheet
          visible={
            view.phase === 'playing' &&
            sheet?.kind === 'color' &&
            pending?.kind !== 'chooseColor'
          }
          onPick={(color) => dispatchHandEvent({ type: 'pickColor', color })}
          onDismiss={handleDismissSheet}
        />

        <ChallengeRevealModal
          reveal={view.phase === 'playing' ? reveal : null}
          sourceName={revealSourceName}
          onClose={() => store.getState().dismissReveal()}
        />

        <SeerRevealModal
          players={
            view.phase === 'playing' && !training ? seerReveal : null
          }
          onClose={() => store.getState().dismissSeerReveal()}
        />

        <ColorPickerSheet
          visible={
            view.phase === 'playing' &&
            connected &&
            pending?.kind === 'chooseColor' &&
            pending.playerId === view.you.id
          }
          dismissible={false}
          onPick={(color) =>
            store.getState().sendAction({ type: 'chooseColor', color })
          }
          onDismiss={() => {}}
        />

        {view.phase === 'matchOver' && summary !== null ? (
          <MatchResultSheet
            summary={summary}
            training={training}
            disabled={!connected}
            emotes={training ? [] : emotes}
            onSendEmote={(emoteId) => store.getState().sendEmote(emoteId)}
            reconnectText={connected ? null : reconnectPrompt(elapsed)}
            onMenu={() => setMenuOpen(true)}
            onRequestLeave={() => setConfirmLeave(true)}
            onRematch={() => store.getState().rematch()}
            onBackToLobby={() => store.getState().backToLobby()}
          />
        ) : null}

        <EmoteSheet
          visible={!training && emoteSheetOpen}
          disabled={!connected}
          onPick={(emoteId) => {
            const sent = store.getState().sendEmote(emoteId);
            if (sent) {
              setEmoteSheetOpen(false);
            }
          }}
          onClose={() => setEmoteSheetOpen(false)}
        />

        <MenuSheet
          visible={menuOpen}
          view={view}
          onCopyCode={handleCopyCode}
          onRemovePlayer={handleMenuRemove}
          onBackToLobby={() => {
            setMenuOpen(false);
            store.getState().backToLobby();
          }}
          onForfeit={handleMenuForfeit}
          onLeave={() => {
            setMenuOpen(false);
            setConfirmLeave(true);
          }}
          onCloseRoom={() => {
            setMenuOpen(false);
            setConfirmClose(true);
          }}
          onDismiss={() => setMenuOpen(false)}
          seerCount={training ? 0 : seerCount}
          onUseSeer={handleUseSeer}
          disabled={!connected}
          training={training}
        />

        <ConfirmDialog
          confirmLabel="Leave"
          destructive
          message={leaveMessage}
          onCancel={() => setConfirmLeave(false)}
          onConfirm={handleConfirmLeave}
          title={training ? 'Leave training?' : 'Leave the room?'}
          visible={confirmLeave}
        />

        <ConfirmDialog
          confirmLabel="Forfeit"
          destructive
          message={forfeitMessage}
          onCancel={() => setConfirmForfeit(false)}
          onConfirm={handleConfirmForfeit}
          title="Forfeit match?"
          visible={
            confirmForfeit &&
            connected &&
            !training &&
            view.phase === 'playing'
          }
        />

        <ConfirmDialog
          confirmLabel="Close room"
          destructive
          message="Everyone will be disconnected and the room code is freed."
          onCancel={() => setConfirmClose(false)}
          onConfirm={handleConfirmClose}
          title="Close the room?"
          visible={confirmClose}
        />

        <ConfirmDialog
          confirmLabel="Remove"
          destructive
          message="They will be removed from the room."
          onCancel={() => setPendingRemove(null)}
          onConfirm={handleConfirmRemove}
          title={
            pendingRemove !== null ? `Remove ${pendingRemove.name}?` : ''
          }
          visible={pendingRemove !== null}
        />

        {playFlight !== null ? (
          <PlayFlight
            key={playFlight.id}
            flight={playFlight}
            reducedMotion={reducedMotion}
            onDone={handlePlayFlightDone}
          />
        ) : null}

        {flight !== null ? (
          <CardFlight
            key={flight.id}
            flight={flight}
            reducedMotion={reducedMotion}
            onDone={handleFlightDone}
          />
        ) : null}

        {!connected && shouldShowReconnectScrim(elapsed) ? (
          <Animated.View
            testID="reconnect-scrim"
            entering={reducedMotion ? undefined : FadeIn.duration(durations.normal)}
            style={styles.scrim}
          >
            <PaperPanel style={styles.scrimPanel}>
              <View style={styles.scrimBody}>
                <Text accessibilityLiveRegion="polite" style={styles.scrimText}>
                  {reconnectPrompt(elapsed)}
                </Text>
              </View>
            </PaperPanel>
          </Animated.View>
        ) : null}
      </View>
    </PaperBackground>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: {
      flex: 1,
    },
    safeArea: {
      flex: 1,
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 8,
      paddingHorizontal: 12,
      paddingTop: 4,
      minHeight: 48,
    },
    disabledButton: {
      opacity: 0.5,
    },
    menuWrap: {
      position: 'relative',
    },
    menuShadow: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      borderRadius: radii.pill,
      backgroundColor: colors.primaryShadow,
    },
    menuButton: {
      width: 44,
      height: 44,
      borderRadius: radii.pill,
      borderWidth: 2,
      borderColor: colors.primaryFill,
      backgroundColor: colors.primaryFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    menuGlyph: {
      fontFamily: fonts.display,
      fontSize: 22,
      lineHeight: 24,
      color: colors.primaryLabel,
    },
    seatArea: {
      position: 'relative',
      height: 190,
      marginHorizontal: 8,
    },
    seatSlot: {
      position: 'absolute',
    },
    bannerWrap: {
      paddingHorizontal: 12,
      paddingBottom: 6,
    },
    tableArea: {
      flex: 1,
      justifyContent: 'center',
      paddingHorizontal: 12,
    },
    bottomArea: {
      paddingHorizontal: 12,
      paddingBottom: 8,
      gap: 8,
    },
    selfStatusWrap: {
      position: 'relative',
    },
    selfStatus: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    selfEmote: {
      position: 'absolute',
      top: -16,
      right: 0,
      zIndex: 10,
    },
    selfName: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.body,
      color: colors.ink,
    },
    selfPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 6,
      paddingVertical: 1,
      borderWidth: 2,
      borderColor: colors.ink,
      borderRadius: radii.pill,
      backgroundColor: colors.surface,
    },
    selfCountText: {
      fontFamily: fonts.display,
      fontSize: 15,
      color: colors.ink,
    },
    selfPointsText: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.micro,
      color: colors.ink,
    },
    unoRow: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
    },
    scrim: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 24,
      backgroundColor: colors.scrim,
    },
    scrimPanel: {
      width: '100%',
      maxWidth: 340,
    },
    scrimBody: {
      paddingHorizontal: 18,
      paddingVertical: 16,
    },
    scrimText: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.body,
      color: colors.ink,
      textAlign: 'center',
    },
    playFlight: {
      position: 'absolute',
      top: 0,
      left: 0,
      zIndex: 60,
    },
    flight: {
      position: 'absolute',
      top: 0,
      left: 0,
      zIndex: 50,
    },
    flightCard: {
      position: 'absolute',
      top: 0,
      left: 0,
    },
  });
}

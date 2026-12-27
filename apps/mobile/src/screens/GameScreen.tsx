import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type ViewStyle,
} from 'react-native';
import Animated, {
  FadeIn,
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { RoomPlayerInfo } from '@uno/protocol';
import { useStore } from 'zustand';

import { CardBack } from '@/components/CardView';
import { ConfirmDialog } from '@/components/ConfirmDialog';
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
import { MatchResultSheet } from '@/components/sheets/MatchResultSheet';
import { MenuSheet } from '@/components/sheets/MenuSheet';
import { RoundResultSheet } from '@/components/sheets/RoundResultSheet';
import { SwapTargetSheet } from '@/components/sheets/SwapTargetSheet';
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
  initialHandUi,
  nextHandUi,
  reconcileHandUi,
  type HandEvent,
  type HandUiState,
} from '@/game/handInteraction';
import { haptic } from '@/game/haptics';
import { summarizeResult } from '@/game/results';
import { useSession, type SessionStore } from '@/store/session';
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

interface CardFlightInfo {
  id: number;
  playerId: string;
  count: number;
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

function CardFlight({
  flight,
  seatPosition,
  reducedMotion,
  onDone,
}: {
  flight: CardFlightInfo;
  seatPosition: SeatPosition | null;
  reducedMotion: boolean;
  onDone(id: number): void;
}) {
  const { width, height } = useWindowDimensions();
  const styles = useThemedStyles(createStyles);
  const progress = useSharedValue(0);
  const { id } = flight;

  useEffect(() => {
    progress.value = 0;
    if (reducedMotion) {
      onDone(id);
      return undefined;
    }
    let finished = false;
    progress.value = withTiming(1, { duration: durations.slow }, (done) => {
      if (done === true) {
        finished = true;
        runOnJS(onDone)(id);
      }
    });
    return () => {
      cancelAnimation(progress);
      if (!finished) {
        onDone(id);
      }
    };
  }, [id, onDone, progress, reducedMotion]);

  const startX = width * 0.3 - cardSizes.mini.width / 2;
  const startY = height * 0.48 - cardSizes.mini.height / 2;
  const target = flightTargetForSeat(seatPosition, width, height);

  const style = useAnimatedStyle(() => {
    const p = progress.value;
    const x = startX + (target.x - startX) * p;
    const y =
      startY + (target.y - startY) * p - Math.sin(Math.PI * p) * 26;
    return {
      transform: [
        { translateX: x },
        { translateY: y },
        { rotate: `${-14 + p * 28}deg` },
        { scale: 1 - p * 0.25 },
      ],
      opacity: p < 0.1 ? p * 10 : p > 0.85 ? (1 - p) * 6.67 : 1,
    };
  });

  return (
    <Animated.View
      pointerEvents="none"
      testID="card-flight"
      style={[styles.flight, style]}
    >
      <CardBack size="mini" accessible={false} />
    </Animated.View>
  );
}

export function GameScreen({ store = useSession }: GameScreenProps) {
  const view = useStore(store, (state) => state.view);
  const status = useStore(store, (state) => state.status);
  const statusSince = useStore(store, (state) => state.statusSince);
  const synced = useStore(store, (state) => state.synced);
  const eventKey = useStore(store, (state) => state.eventKey);
  const events = useStore(store, (state) => state.events);
  const reveal = useStore(store, (state) => state.reveal);
  const terminal = useStore(store, (state) => state.terminal);
  const reducedMotion = useReducedMotion();
  const styles = useThemedStyles(createStyles);

  const [handUi, setHandUi] = useState<HandUiState>(initialHandUi);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [pendingRemove, setPendingRemove] = useState<RoomPlayerInfo | null>(
    null,
  );
  const [now, setNow] = useState(() => Date.now());
  const [autoPlayDeadline, setAutoPlayDeadline] = useState<number | null>(null);
  const [flight, setFlight] = useState<CardFlightInfo | null>(null);
  const handUiRef = useRef<HandUiState>(initialHandUi());
  const flightIdRef = useRef(0);
  const flightEventKeyRef = useRef(0);
  const warningEventKeyRef = useRef(0);
  const celebratedWinRef = useRef(false);

  const connected = status === 'open' && synced;
  const active = view !== null && view.phase !== 'lobby';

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
      view.autoPlayInMs === null
    ) {
      setAutoPlayDeadline(null);
      return;
    }
    setAutoPlayDeadline(Date.now() + view.autoPlayInMs);
  }, [eventKey, view]);

  const shouldTick =
    (!connected && statusSince !== null && terminal === null) ||
    autoPlayDeadline !== null;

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
    if (connected && !reducedMotion) {
      void haptic('win', reducedMotion);
    }
  }, [connected, reducedMotion, view]);

  useEffect(() => {
    if (view === null || eventKey === warningEventKeyRef.current) {
      return;
    }
    warningEventKeyRef.current = eventKey;
    if (!connected || reducedMotion || terminal !== null) {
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
      void haptic('warning', reducedMotion);
    }
  }, [connected, eventKey, events, reducedMotion, terminal, view]);

  useEffect(() => {
    if (view === null || eventKey === flightEventKeyRef.current) {
      return;
    }
    flightEventKeyRef.current = eventKey;
    if (reducedMotion) {
      setFlight(null);
      return;
    }
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index];
      if (event === undefined) {
        continue;
      }
      if (
        (event.type === 'cardsDrawn' || event.type === 'penaltyAccepted') &&
        event.count > 0
      ) {
        flightIdRef.current += 1;
        setFlight({
          id: flightIdRef.current,
          playerId: event.playerId,
          count: event.count,
        });
        return;
      }
    }
  }, [eventKey, events, reducedMotion, view]);

  useEffect(() => {
    if (reducedMotion) {
      setFlight(null);
    }
  }, [reducedMotion]);

  const handleFlightDone = useCallback((id: number) => {
    setFlight((current) =>
      current !== null && current.id === id ? null : current,
    );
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
    if (!active || terminal !== null) {
      setMenuOpen(false);
      setConfirmLeave(false);
      setConfirmClose(false);
      setPendingRemove(null);
    }
  }, [active, terminal]);

  if (view === null || view.phase === 'lobby') {
    return null;
  }

  const game = view.game;
  const elapsed =
    statusSince === null ? 0 : Math.max(0, now - statusSince);
  const remainingAutoPlayMs =
    autoPlayDeadline === null
      ? null
      : Math.max(0, autoPlayDeadline - now);
  const promptText = connected
    ? derivePrompt({ ...view, autoPlayInMs: remainingAutoPlayMs })
    : reconnectPrompt(elapsed);
  const penaltyBanner = derivePenaltyBanner(view);
  const seatSlots = deriveSeatSlots(view);
  const summary = summarizeResult(view);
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
  const swapTargets = view.players
    .filter((player) => player.id !== view.you.id)
    .map((player) => ({
      id: player.id,
      name: player.name,
      cardCount: player.cardCount,
    }));
  const revealSourceName =
    reveal === null
      ? 'Player'
      : (view.players.find((player) => player.id === reveal.sourceId)?.name ??
        game?.players.find((player) => player.id === reveal.sourceId)?.name ??
        'Player');

  const handContext = {
    hand,
    playableIds,
    sevenZero: view.settings.sevenZero,
    playerCount: view.players.length,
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
      void haptic('select', reducedMotion);
    }
    if (transition.command !== null) {
      void haptic('play', reducedMotion);
      const command = transition.command;
      store.getState().sendAction({
        type: 'playCard',
        cardId: command.cardId,
        ...(command.chosenColor !== undefined
          ? { chosenColor: command.chosenColor }
          : {}),
        ...(command.swapTargetId !== undefined
          ? { swapTargetId: command.swapTargetId }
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

  const leaveMessage =
    view.phase === 'playing'
      ? 'Leaving mid-round returns your cards to the draw pile.'
      : 'You can rejoin with this code while your seat is still open.';

  return (
    <PaperBackground>
      <SafeAreaView
        edges={['top', 'bottom', 'left', 'right']}
        style={styles.safeArea}
      >
        <View style={styles.topBar}>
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
            <View
              key={slot.player.id}
              style={[styles.seatSlot, SEAT_SLOT_STYLES[slot.position]]}
            >
              <Seat
                player={slot.player}
                tintIndex={slot.tintIndex}
                isCurrent={game?.currentPlayerId === slot.player.id}
                unoWindowOpen={game?.unoWindow?.playerId === slot.player.id}
                canCatchUno={game?.you.canCatchUno ?? false}
                autoPlayInMs={remainingAutoPlayMs}
                disabled={!connected}
                countPulseKey={
                  flight !== null && flight.playerId === slot.player.id
                    ? flight.id
                    : null
                }
                onCatchUno={handleCatchUno}
              />
            </View>
          ))}
        </View>

        {penaltyBanner !== null ? (
          <View style={styles.bannerWrap}>
            <PenaltyBanner text={penaltyBanner} />
          </View>
        ) : null}

        <View style={styles.tableArea}>
          <TableCenter
            topCard={game?.topCard ?? null}
            drawPileCount={game?.drawPileCount ?? 0}
            activeColor={game?.activeColor ?? null}
            direction={game?.direction ?? 1}
            canDraw={(game?.you.canDraw ?? false) && connected}
            disabled={!connected}
            onDraw={handleDraw}
          />
        </View>

        <View style={styles.bottomArea}>
          <PromptBar text={promptText} />
          {pendingPenalty !== null ? (
            <PenaltyTray
              count={pendingPenalty.count}
              challengeable={pendingPenalty.challengeable}
              canStack={(game?.you.stackableCardIds.length ?? 0) > 0}
              disabled={!connected}
              onAccept={handleAcceptPenalty}
              onChallenge={handleChallenge}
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

      <SwapTargetSheet
        visible={view.phase === 'playing' && sheet?.kind === 'swapTarget'}
        targets={swapTargets}
        onPick={(playerId) =>
          dispatchHandEvent({ type: 'pickSwapTarget', playerId })
        }
        onDismiss={handleDismissSheet}
      />

      <ChallengeRevealModal
        reveal={view.phase === 'playing' ? reveal : null}
        sourceName={revealSourceName}
        onClose={() => store.getState().dismissReveal()}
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

      {view.phase === 'roundOver' && summary !== null ? (
        <RoundResultSheet
          summary={summary}
          isHost={view.you.isHost}
          disabled={!connected}
          reconnectText={connected ? null : reconnectPrompt(elapsed)}
          onMenu={() => setMenuOpen(true)}
          onRequestLeave={() => setConfirmLeave(true)}
          onNextRound={() => store.getState().startNextRound()}
          onBackToLobby={() => store.getState().backToLobby()}
        />
      ) : null}

      {view.phase === 'matchOver' && summary !== null ? (
        <MatchResultSheet
          summary={summary}
          isHost={view.you.isHost}
          disabled={!connected}
          reconnectText={connected ? null : reconnectPrompt(elapsed)}
          onMenu={() => setMenuOpen(true)}
          onRequestLeave={() => setConfirmLeave(true)}
          onRematch={() => store.getState().rematch()}
          onBackToLobby={() => store.getState().backToLobby()}
        />
      ) : null}

      <MenuSheet
        visible={menuOpen}
        view={view}
        onCopyCode={handleCopyCode}
        onRemovePlayer={handleMenuRemove}
        onBackToLobby={() => {
          setMenuOpen(false);
          store.getState().backToLobby();
        }}
        onLeave={() => {
          setMenuOpen(false);
          setConfirmLeave(true);
        }}
        onCloseRoom={() => {
          setMenuOpen(false);
          setConfirmClose(true);
        }}
        onDismiss={() => setMenuOpen(false)}
        disabled={!connected}
      />

      <ConfirmDialog
        confirmLabel="Leave"
        destructive
        message={leaveMessage}
        onCancel={() => setConfirmLeave(false)}
        onConfirm={handleConfirmLeave}
        title="Leave the room?"
        visible={confirmLeave}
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

      {flight !== null ? (
        <CardFlight
          flight={flight}
          seatPosition={
            seatSlots.find((slot) => slot.player.id === flight.playerId)
              ?.position ?? null
          }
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
    </PaperBackground>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    safeArea: {
      flex: 1,
    },
    topBar: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      paddingHorizontal: 12,
      paddingTop: 4,
      minHeight: 48,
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
    flight: {
      position: 'absolute',
      top: 0,
      left: 0,
      zIndex: 50,
    },
  });
}

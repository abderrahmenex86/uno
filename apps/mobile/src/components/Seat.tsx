import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import type { RoomPlayerInfo } from '@uno/protocol';

import { AvatarDisc } from '@/components/AvatarDisc';
import { CardBack } from '@/components/CardView';
import { durations } from '@/theme/motion';
import {
  fonts,
  fontSizes,
  palette,
  radii,
  shadows,
  type ThemeColors,
} from '@/theme/tokens';
import { useReducedMotion } from '@/theme/useReducedMotion';
import { useTheme, useThemedStyles } from '@/theme/useTheme';

export interface SeatProps {
  player: RoomPlayerInfo;
  tintIndex: number;
  isCurrent: boolean;
  unoWindowOpen: boolean;
  canCatchUno: boolean;
  autoPlayInMs: number | null;
  disabled?: boolean;
  countPulseKey?: number | null;
  showHighlight?: boolean;
  onCatchUno(playerId: string): void;
}

export function Seat({
  player,
  tintIndex,
  isCurrent,
  unoWindowOpen,
  canCatchUno,
  autoPlayInMs,
  disabled = false,
  countPulseKey = null,
  showHighlight = true,
  onCatchUno,
}: SeatProps) {
  const { mode, colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const reducedMotion = useReducedMotion();
  const showCatch = unoWindowOpen && canCatchUno;
  const showSticker = player.cardCount === 1 && !showCatch;
  const highlightVisible = showHighlight && isCurrent;

  const highlightPulse = useSharedValue(1);
  useEffect(() => {
    if (!highlightVisible || reducedMotion) {
      cancelAnimation(highlightPulse);
      highlightPulse.value = 1;
      return undefined;
    }
    highlightPulse.value = withRepeat(
      withSequence(
        withTiming(1.03, { duration: durations.normal }),
        withTiming(1, { duration: durations.normal }),
      ),
      -1,
      true,
    );
    return () => {
      cancelAnimation(highlightPulse);
    };
  }, [highlightPulse, highlightVisible, reducedMotion]);
  const highlightStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: '-2deg' }, { scale: highlightPulse.value }],
  }));

  const stickerScale = useSharedValue(1);
  useEffect(() => {
    if (!showSticker || reducedMotion) {
      cancelAnimation(stickerScale);
      stickerScale.value = 1;
      return;
    }
    stickerScale.value = 0.8;
    stickerScale.value = withSequence(
      withTiming(1.12, { duration: durations.fast }),
      withTiming(1, { duration: durations.normal }),
    );
  }, [reducedMotion, showSticker, stickerScale]);
  const stickerStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: '-6deg' }, { scale: stickerScale.value }],
  }));

  const catchShake = useSharedValue(0);
  useEffect(() => {
    if (!showCatch || reducedMotion) {
      cancelAnimation(catchShake);
      catchShake.value = 0;
    }
  }, [catchShake, reducedMotion, showCatch]);
  const catchStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: catchShake.value }],
  }));

  const countScale = useSharedValue(1);
  useEffect(() => {
    if (countPulseKey === null || reducedMotion) {
      cancelAnimation(countScale);
      countScale.value = 1;
      return;
    }
    countScale.value = withSequence(
      withTiming(1.18, { duration: durations.fast }),
      withTiming(1, { duration: durations.fast }),
    );
  }, [countPulseKey, countScale, reducedMotion]);
  const countStyle = useAnimatedStyle(() => ({
    transform: [{ scale: countScale.value }],
  }));
  const showCountdown =
    isCurrent && !player.online && autoPlayInMs !== null;
  const seconds =
    autoPlayInMs === null
      ? 0
      : Math.max(0, Math.ceil(autoPlayInMs / 1000));
  const seatLabel = `${player.name}, ${player.cardCount} cards, ${
    player.online ? 'online' : 'offline'
  }${player.isHost ? ', host' : ''}${isCurrent ? ', their turn' : ''}`;

  return (
    <View
      testID={`seat-${player.id}`}
      style={[styles.root, !player.online && styles.offline]}
    >
      {highlightVisible ? (
        <Animated.View
          pointerEvents="none"
          testID="seat-highlight"
          style={[styles.highlight, highlightStyle]}
        />
      ) : null}

      <View
        accessible
        accessibilityLabel={seatLabel}
        testID={`seat-info-${player.id}`}
        style={styles.info}
      >
        <AvatarDisc
          name={player.name}
          tintIndex={tintIndex}
          size={44}
          online={player.online}
          showPresence
        />
        <View style={styles.nameRow}>
          <Text
            numberOfLines={1}
            style={[styles.name, isCurrent && styles.onYellowText]}
          >
            {player.name}
          </Text>
          {player.isHost ? (
            <Text
              testID="host-star"
              style={[styles.hostStar, isCurrent && styles.onYellowText]}
            >
              ★
            </Text>
          ) : null}
        </View>
        <View style={styles.statusRow}>
          <Animated.View style={[styles.countPill, countStyle]}>
            <CardBack
              size="mini"
              accessible={false}
              testID={`seat-card-icon-${player.id}`}
            />
            <Text style={styles.countText}>{player.cardCount}</Text>
          </Animated.View>
          {!player.online ? (
            <Text
              style={[
                styles.offlineText,
                isCurrent && mode === 'dark' && styles.onYellowText,
              ]}
            >
              offline
            </Text>
          ) : null}
        </View>
        {showCountdown ? (
          <View testID="auto-play-countdown" style={styles.countdown}>
            <Text style={styles.countdownText}>
              auto-play in {seconds}s
            </Text>
          </View>
        ) : null}
      </View>

      {showSticker ? (
        <Animated.View
          pointerEvents="none"
          testID="uno-sticker"
          style={[styles.sticker, stickerStyle]}
        >
          <Text style={styles.stickerText}>UNO!</Text>
        </Animated.View>
      ) : null}

      {showCatch ? (
        <Animated.View style={[styles.catchWrap, catchStyle]}>
          <View
            pointerEvents="none"
            style={[
              styles.catchShadow,
              {
                backgroundColor:
                  mode === 'light' ? palette.ink : colors.primaryShadow,
                transform: [
                  { translateX: shadows.button.dx },
                  { translateY: shadows.button.dy },
                ],
              },
            ]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Catch UNO, ${player.name}`}
            accessibilityState={{ disabled }}
            disabled={disabled}
            onPress={() => {
              if (disabled) {
                return;
              }
              if (!reducedMotion) {
                catchShake.value = withSequence(
                  withTiming(-4, { duration: 60 }),
                  withTiming(4, { duration: 60 }),
                  withTiming(-2, { duration: 60 }),
                  withTiming(0, { duration: 60 }),
                );
              }
              onCatchUno(player.id);
            }}
            style={[
              styles.catchButton,
              mode === 'light' && styles.catchButtonLight,
            ]}
          >
            <Text
              style={[
                styles.catchText,
                mode === 'light' && styles.catchTextLight,
              ]}
            >
              Catch UNO!
            </Text>
          </Pressable>
        </Animated.View>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: {
      position: 'relative',
      alignItems: 'center',
      minWidth: 96,
      maxWidth: 132,
    },
    offline: {
      opacity: 0.55,
    },
    highlight: {
      position: 'absolute',
      top: -4,
      left: -8,
      right: -8,
      bottom: -4,
      borderRadius: radii.panel,
      backgroundColor: palette.yellow,
      transform: [{ rotate: '-2deg' }],
    },
    info: {
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 6,
    },
    nameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      maxWidth: '100%',
    },
    name: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.body,
      color: colors.ink,
      flexShrink: 1,
    },
    hostStar: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.micro,
      color: colors.ink,
    },
    onYellowText: {
      color: palette.ink,
    },
    statusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    countPill: {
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
    countText: {
      fontFamily: fonts.display,
      fontSize: 15,
      color: colors.ink,
    },
    offlineText: {
      fontFamily: fonts.body,
      fontSize: fontSizes.micro,
      color: colors.inkMuted,
    },
    countdown: {
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderWidth: 2,
      borderColor: colors.ink,
      borderRadius: radii.pill,
      backgroundColor: colors.surface,
    },
    countdownText: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.micro,
      color: colors.ink,
    },
    sticker: {
      position: 'absolute',
      top: -6,
      right: 2,
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderWidth: 2,
      borderColor: palette.ink,
      borderRadius: radii.pill,
      backgroundColor: palette.yellow,
      transform: [{ rotate: '-6deg' }],
    },
    stickerText: {
      fontFamily: fonts.display,
      fontSize: 15,
      color: palette.ink,
    },
    catchWrap: {
      position: 'relative',
      marginTop: 4,
    },
    catchShadow: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      borderRadius: radii.button,
    },
    catchButton: {
      minHeight: 44,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderWidth: 2,
      borderColor: colors.primaryFill,
      borderRadius: radii.button,
      backgroundColor: colors.primaryFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    catchButtonLight: {
      borderColor: palette.ink,
      backgroundColor: palette.yellow,
    },
    catchText: {
      fontFamily: fonts.bodyBold,
      fontSize: 15,
      color: colors.primaryLabel,
    },
    catchTextLight: {
      color: palette.ink,
    },
  });
}

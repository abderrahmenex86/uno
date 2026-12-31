import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import type { EmoteId } from '@uno/protocol';

import { emoteById, type EmoteCatalogEntry } from '@/game/emotes';
import { durations } from '@/theme/motion';
import {
  fonts,
  radii,
  shadows,
  type ThemeColors,
} from '@/theme/tokens';
import { useReducedMotion } from '@/theme/useReducedMotion';
import { useThemedStyles } from '@/theme/useTheme';

export interface EmoteBubbleProps {
  playerId: string;
  playerName: string;
  emoteId: EmoteId;
}

function lookupEmote(emoteId: EmoteId): EmoteCatalogEntry | null {
  try {
    return emoteById(emoteId);
  } catch {
    return null;
  }
}

export function EmoteBubble({
  playerId,
  playerName,
  emoteId,
}: EmoteBubbleProps) {
  const styles = useThemedStyles(createStyles);
  const reducedMotion = useReducedMotion();
  const entry = lookupEmote(emoteId);

  const scale = useSharedValue(1);
  useEffect(() => {
    if (reducedMotion) {
      cancelAnimation(scale);
      scale.value = 1;
      return;
    }
    scale.value = 0.85;
    scale.value = withSequence(
      withTiming(1.06, { duration: durations.fast }),
      withTiming(1, { duration: durations.normal }),
    );
  }, [emoteId, reducedMotion, scale]);

  const popStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  if (entry === null) {
    return null;
  }

  const isWordGlyph = entry.id === 'gg' || entry.id === 'oops';

  return (
    <Animated.View
      accessible
      accessibilityLabel={`${playerName}: ${entry.label}`}
      pointerEvents="none"
      testID={`emote-bubble-${playerId}`}
      style={[styles.root, popStyle]}
    >
      <View
        pointerEvents="none"
        style={[
          styles.shadow,
          {
            transform: [
              { translateX: shadows.card.dx },
              { translateY: shadows.card.dy },
            ],
          },
        ]}
      />
      <View style={styles.pill}>
        <Text
          numberOfLines={1}
          style={[styles.glyph, isWordGlyph && styles.wordGlyph]}
        >
          {entry.glyph}
        </Text>
      </View>
    </Animated.View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: {
      position: 'relative',
      alignSelf: 'flex-start',
      zIndex: 10,
    },
    shadow: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      borderRadius: radii.pill,
      backgroundColor: colors.shadow,
    },
    pill: {
      minHeight: 30,
      paddingHorizontal: 10,
      paddingVertical: 3,
      borderWidth: 2,
      borderColor: colors.ink,
      borderRadius: radii.pill,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    glyph: {
      fontSize: 20,
      lineHeight: 24,
      color: colors.ink,
    },
    wordGlyph: {
      fontFamily: fonts.bodyBold,
      fontSize: 14,
      lineHeight: 24,
    },
  });
}

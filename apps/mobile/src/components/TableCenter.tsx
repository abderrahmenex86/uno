import { useEffect, useRef } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type HostInstance,
} from 'react-native';
import Animated, {
  FadeIn,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import type { Card, Color } from '@uno/protocol';

import { CardBack, CardView } from '@/components/CardView';
import { ReverseGlyph } from '@/components/icons';
import type { Rect } from '@/game/animation';
import { COLOR_NAMES } from '@/game/cards';
import { durations } from '@/theme/motion';
import {
  cardSizes,
  fonts,
  fontSizes,
  palette,
  radii,
  suitColors,
  type ThemeColors,
} from '@/theme/tokens';
import { useReducedMotion } from '@/theme/useReducedMotion';
import { useTheme, useThemedStyles } from '@/theme/useTheme';

export interface TableCenterProps {
  topCard: Card | null;
  drawPileCount: number;
  activeColor: Color | null;
  direction: 1 | -1;
  canDraw: boolean;
  disabled?: boolean;
  onDiscardRect?(rect: Rect | null): void;
  onDrawPileRect?(rect: Rect | null): void;
  onDraw(): void;
}

const discardSize = cardSizes.discard;

function measureInWindow(
  node: HostInstance | null,
  report: ((rect: Rect | null) => void) | undefined,
): void {
  if (report === undefined) {
    return;
  }
  if (node === null || typeof node.measureInWindow !== 'function') {
    report(null);
    return;
  }
  try {
    node.measureInWindow((x, y, width, height) => {
      if (width > 0 && height > 0) {
        report({ x, y, width, height });
      } else {
        report(null);
      }
    });
  } catch {
    report(null);
  }
}

export function TableCenter({
  topCard,
  drawPileCount,
  activeColor,
  direction,
  canDraw,
  disabled = false,
  onDiscardRect,
  onDrawPileRect,
  onDraw,
}: TableCenterProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const reducedMotion = useReducedMotion();
  const drawEnabled = canDraw && !disabled;
  const discardRef = useRef<HostInstance>(null);
  const drawPileRef = useRef<HostInstance>(null);
  const onDiscardRectRef = useRef(onDiscardRect);
  const onDrawPileRectRef = useRef(onDrawPileRect);

  useEffect(() => {
    onDiscardRectRef.current = onDiscardRect;
    onDrawPileRectRef.current = onDrawPileRect;
  }, [onDiscardRect, onDrawPileRect]);

  useEffect(() => {
    return () => {
      onDiscardRectRef.current?.(null);
      onDrawPileRectRef.current?.(null);
    };
  }, []);
  const colorName =
    activeColor === null ? 'No color yet' : COLOR_NAMES[activeColor];
  const directionLabel =
    direction === 1 ? 'Direction clockwise' : 'Direction counter-clockwise';
  const topCardId = topCard === null ? null : topCard.id;

  const settle = useSharedValue(1);
  useEffect(() => {
    if (reducedMotion || topCardId === null) {
      cancelAnimation(settle);
      settle.value = 1;
      return undefined;
    }
    settle.value = 0;
    settle.value = withTiming(1, { duration: durations.normal });
    return undefined;
  }, [reducedMotion, settle, topCardId]);
  const settleStyle = useAnimatedStyle(() => ({
    transform: [
      { rotate: `${-8 + settle.value * 8}deg` },
      { scale: 0.94 + settle.value * 0.06 },
    ],
  }));

  const directionTurn = useSharedValue(direction === 1 ? 180 : 0);
  useEffect(() => {
    const target = direction === 1 ? 180 : 0;
    if (reducedMotion) {
      cancelAnimation(directionTurn);
      directionTurn.value = target;
      return undefined;
    }
    directionTurn.value = withTiming(target, { duration: durations.normal });
    return undefined;
  }, [direction, directionTurn, reducedMotion]);
  const directionStyle = useAnimatedStyle(() => ({
    transform: [{ perspective: 400 }, { rotateY: `${directionTurn.value}deg` }],
  }));

  const drawPress = useSharedValue(0);
  const drawPressStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: drawPress.value }],
  }));
  const handleDrawPressIn = () => {
    if (reducedMotion) {
      return;
    }
    drawPress.value = withTiming(3, { duration: durations.fast });
  };
  const handleDrawPressOut = () => {
    if (reducedMotion) {
      drawPress.value = 0;
      return;
    }
    drawPress.value = withTiming(0, { duration: durations.fast });
  };

  return (
    <View testID="table-center" style={styles.root}>
      <View style={styles.column}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Draw a card"
          accessibilityState={{ disabled: !drawEnabled }}
          disabled={!drawEnabled}
          onPress={() => {
            if (drawEnabled) {
              onDraw();
            }
          }}
          onPressIn={handleDrawPressIn}
          onPressOut={handleDrawPressOut}
          style={[
            styles.drawButton,
            drawEnabled && styles.drawLifted,
            !drawEnabled && styles.disabled,
          ]}
        >
          <Animated.View style={[styles.drawContent, drawPressStyle]}>
            <View
              ref={drawPileRef}
              collapsable={false}
              onLayout={() =>
                measureInWindow(
                  drawPileRef.current,
                  onDrawPileRectRef.current,
                )
              }
              style={styles.drawStack}
            >
              <CardBack
                size="discard"
                accessible={false}
                testID="draw-pile-back-2"
                style={[styles.backLayer, styles.backLayerFar]}
              />
              <CardBack
                size="discard"
                accessible={false}
                testID="draw-pile-back-1"
                style={[styles.backLayer, styles.backLayerNear]}
              />
              <CardBack
                size="discard"
                accessible={false}
                testID="draw-pile-back-0"
                style={styles.backLayerFront}
              />
            </View>
            {drawEnabled ? <Text style={styles.drawLabel}>Draw</Text> : null}
          </Animated.View>
        </Pressable>
        <Text style={styles.countText}>{drawPileCount} cards</Text>
      </View>

      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={directionLabel}
        testID="direction-indicator"
        style={styles.direction}
      >
        <Animated.View style={directionStyle}>
          <ReverseGlyph color={colors.ink} size={28} />
        </Animated.View>
      </View>

      <View style={styles.column}>
        <View
          ref={discardRef}
          collapsable={false}
          testID="discard-pile"
          onLayout={() =>
            measureInWindow(discardRef.current, onDiscardRectRef.current)
          }
          style={[styles.discardWrap, { transform: [{ rotate: '-4deg' }] }]}
        >
          {topCard === null ? (
            <View testID="discard-placeholder" style={styles.placeholder} />
          ) : (
            <Animated.View
              key={topCard.id}
              entering={
                reducedMotion ? undefined : FadeIn.duration(durations.normal)
              }
              style={settleStyle}
            >
              <View pointerEvents="none" style={styles.stackEdge} />
              <CardView card={topCard} size="discard" />
            </Animated.View>
          )}
        </View>
        <View testID="active-color-chip" style={styles.colorChip}>
          <View
            testID="active-color-dot"
            style={[
              styles.colorDot,
              {
                backgroundColor:
                  activeColor === null
                    ? colors.background
                    : suitColors[activeColor],
              },
            ]}
          />
          <Text style={styles.colorName}>{colorName}</Text>
        </View>
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 30,
      paddingVertical: 8,
    },
    column: {
      alignItems: 'center',
      gap: 8,
    },
    drawButton: {
      padding: 2,
    },
    drawContent: {
      alignItems: 'center',
      gap: 6,
    },
    drawLifted: {
      transform: [{ translateY: -6 }],
    },
    disabled: {
      opacity: 0.45,
    },
    drawStack: {
      width: discardSize.width + 8,
      height: discardSize.height + 8,
    },
    backLayer: {
      position: 'absolute',
    },
    backLayerFar: {
      top: 8,
      left: 8,
      transform: [{ rotate: '4deg' }],
    },
    backLayerNear: {
      top: 4,
      left: 4,
      transform: [{ rotate: '2deg' }],
    },
    backLayerFront: {
      position: 'absolute',
      top: 0,
      left: 0,
    },
    drawLabel: {
      fontFamily: fonts.display,
      fontSize: fontSizes.body,
      color: palette.ink,
      backgroundColor: palette.yellow,
      borderWidth: 2,
      borderColor: palette.ink,
      borderRadius: radii.pill,
      paddingHorizontal: 12,
      paddingVertical: 2,
      overflow: 'hidden',
    },
    countText: {
      fontFamily: fonts.body,
      fontSize: fontSizes.micro,
      color: colors.inkMuted,
    },
    direction: {
      width: 44,
      height: 44,
      borderRadius: 22,
      borderWidth: 2,
      borderColor: colors.ink,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    discardWrap: {
      width: discardSize.width,
      height: discardSize.height,
    },
    stackEdge: {
      position: 'absolute',
      top: 5,
      left: 5,
      width: discardSize.width,
      height: discardSize.height,
      borderWidth: 2,
      borderColor: colors.ink,
      borderRadius: radii.card,
      backgroundColor: colors.surface,
    },
    placeholder: {
      width: discardSize.width,
      height: discardSize.height,
      borderWidth: 2,
      borderStyle: 'dashed',
      borderColor: colors.inkMuted,
      borderRadius: radii.card,
      backgroundColor: colors.surface,
    },
    colorChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderWidth: 2,
      borderColor: colors.ink,
      borderRadius: radii.pill,
      backgroundColor: colors.surface,
    },
    colorDot: {
      width: 16,
      height: 16,
      borderRadius: 8,
      borderWidth: 2,
      borderColor: colors.ink,
    },
    colorName: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.body,
      color: colors.ink,
    },
  });
}

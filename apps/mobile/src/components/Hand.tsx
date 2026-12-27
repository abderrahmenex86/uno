import { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type HostInstance,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  LinearTransition,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import type { Card } from '@uno/protocol';

import { CardView } from '@/components/CardView';
import { InkButton } from '@/components/InkButton';
import type { Rect } from '@/game/animation';
import {
  cardAccessibilityLabel,
  type CardVisualState,
} from '@/game/cards';
import { durations } from '@/theme/motion';
import { cardSizes, fonts, palette, radii } from '@/theme/tokens';
import { useReducedMotion } from '@/theme/useReducedMotion';

export interface HandProps {
  hand: Card[];
  playableIds: readonly string[];
  selectedCardId: string | null;
  drawnCardId: string | null;
  canPass: boolean;
  disabled?: boolean;
  onTapCard(cardId: string): void;
  onCardPlayStart?(cardId: string, rect: Rect | null): void;
  onPassTurn(): void;
}

const FALLBACK_WIDTH = 360;
const MIN_STEP_CAP = 72;
const CARD_WIDTH = cardSizes.hand.width;
// Leaves room for the selected card ring and drawn "+" marker at both ends.
const EDGE_PADDING = 12;

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface HandCardProps {
  card: Card;
  isPlayable: boolean;
  isSelected: boolean;
  isDrawn: boolean;
  disabled: boolean;
  index: number;
  step: number;
  reducedMotion: boolean;
  onTapCard(cardId: string): void;
  onCardPlayStart?(cardId: string, rect: Rect | null): void;
}

function HandCard({
  card,
  isPlayable,
  isSelected,
  isDrawn,
  disabled,
  index,
  step,
  reducedMotion,
  onTapCard,
  onCardPlayStart,
}: HandCardProps) {
  const cardRef = useRef<HostInstance>(null);
  const effectiveState: CardVisualState = isSelected
    ? 'selected'
    : isPlayable
      ? 'playable'
      : 'dim';
  const cardDisabled = disabled || !isPlayable;
  const marginLeft = index === 0 ? 0 : step - CARD_WIDTH;
  const zIndex = isSelected ? 100 : isDrawn ? 50 : index + 1;

  const selectProgress = useSharedValue(isSelected ? 0 : 1);
  useEffect(() => {
    if (!isSelected || reducedMotion) {
      cancelAnimation(selectProgress);
      selectProgress.value = 1;
      return undefined;
    }
    selectProgress.value = 0;
    selectProgress.value = withTiming(1, { duration: durations.fast });
    return undefined;
  }, [isSelected, reducedMotion, selectProgress]);
  const liftStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: (1 - selectProgress.value) * 12 },
      { scale: 0.97 + selectProgress.value * 0.03 },
    ],
  }));

  return (
    <AnimatedPressable
      testID={`hand-card-${card.id}`}
      accessibilityRole="button"
      accessibilityLabel={cardAccessibilityLabel(card, effectiveState)}
      accessibilityState={{
        selected: isSelected,
        disabled: cardDisabled,
      }}
      disabled={cardDisabled}
      hitSlop={8}
      layout={reducedMotion ? undefined : LinearTransition.duration(durations.fast)}
      onPress={() => {
        if (cardDisabled) {
          return;
        }
        if (onCardPlayStart !== undefined) {
          const node = cardRef.current;
          if (node === null || typeof node.measureInWindow !== 'function') {
            onCardPlayStart(card.id, null);
          } else {
            try {
              node.measureInWindow((x, y, width, height) => {
                if (width > 0 && height > 0) {
                  onCardPlayStart(card.id, { x, y, width, height });
                } else {
                  onCardPlayStart(card.id, null);
                }
              });
            } catch {
              onCardPlayStart(card.id, null);
            }
          }
        }
        onTapCard(card.id);
      }}
      style={[styles.cardSlot, { marginLeft, zIndex }]}
    >
      <View ref={cardRef} collapsable={false}>
        <Animated.View style={isSelected ? liftStyle : undefined}>
          <CardView
            card={card}
            size="hand"
            state={effectiveState}
            accessible={false}
          />
        </Animated.View>
      </View>
      {isDrawn ? (
        <View
          pointerEvents="none"
          testID="drawn-marker"
          style={styles.drawnMarker}
        >
          <Text style={styles.drawnMarkerText}>+</Text>
        </View>
      ) : null}
    </AnimatedPressable>
  );
}

export function Hand({
  hand,
  playableIds,
  selectedCardId,
  drawnCardId,
  canPass,
  disabled = false,
  onTapCard,
  onCardPlayStart,
  onPassTurn,
}: HandProps) {
  const reducedMotion = useReducedMotion();
  const [layoutWidth, setLayoutWidth] = useState(FALLBACK_WIDTH);

  const handleLayout = (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    if (width > 0) {
      setLayoutWidth(width);
    }
  };

  const count = hand.length;
  const step =
    count <= 1
      ? 0
      : Math.min(
          MIN_STEP_CAP,
          (layoutWidth - CARD_WIDTH) / (count - 1),
        );

  return (
    <View testID="hand" style={styles.root}>
      <View testID="hand-row" onLayout={handleLayout}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.row}
        >
          {hand.map((card, index) => (
            <HandCard
              key={card.id}
              card={card}
              isPlayable={playableIds.includes(card.id)}
              isSelected={selectedCardId === card.id}
              isDrawn={drawnCardId === card.id}
              disabled={disabled}
              index={index}
              step={step}
              reducedMotion={reducedMotion}
              onTapCard={onTapCard}
              onCardPlayStart={onCardPlayStart}
            />
          ))}
        </ScrollView>
      </View>
      {canPass ? (
        <View style={styles.passRow}>
          <InkButton
            label="Keep & pass"
            accessibilityLabel="Keep and pass"
            testID="pass-turn-button"
            variant="secondary"
            disabled={disabled}
            onPress={onPassTurn}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingTop: 28,
    paddingBottom: 6,
    paddingHorizontal: EDGE_PADDING,
  },
  cardSlot: {
    width: cardSizes.hand.width,
    height: cardSizes.hand.height,
  },
  drawnMarker: {
    position: 'absolute',
    top: -8,
    right: -6,
    zIndex: 2,
    width: 20,
    height: 20,
    borderWidth: 2,
    borderColor: palette.ink,
    backgroundColor: palette.yellow,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
  },
  drawnMarkerText: {
    fontFamily: fonts.display,
    fontSize: 13,
    lineHeight: 15,
    color: palette.ink,
    includeFontPadding: false,
  },
  passRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
});

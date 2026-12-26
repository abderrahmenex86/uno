import { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import type { Card } from '@uno/protocol';

import { CardView } from '@/components/CardView';
import { InkButton } from '@/components/InkButton';
import {
  cardAccessibilityLabel,
  type CardVisualState,
} from '@/game/cards';
import { cardSizes, fonts, palette, radii } from '@/theme/tokens';

export interface HandProps {
  hand: Card[];
  playableIds: readonly string[];
  selectedCardId: string | null;
  drawnCardId: string | null;
  canPass: boolean;
  disabled?: boolean;
  onTapCard(cardId: string): void;
  onPassTurn(): void;
}

const FALLBACK_WIDTH = 360;
const MIN_STEP_CAP = 72;
const CARD_WIDTH = cardSizes.hand.width;

export function Hand({
  hand,
  playableIds,
  selectedCardId,
  drawnCardId,
  canPass,
  disabled = false,
  onTapCard,
  onPassTurn,
}: HandProps) {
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
          {hand.map((card, index) => {
            const isPlayable = playableIds.includes(card.id);
            const isSelected = selectedCardId === card.id;
            const effectiveState: CardVisualState = isSelected
              ? 'selected'
              : isPlayable
                ? 'playable'
                : 'dim';
            const cardDisabled = disabled || !isPlayable;
            const isDrawn = drawnCardId === card.id;
            const marginLeft = index === 0 ? 0 : step - CARD_WIDTH;

            return (
              <Pressable
                key={card.id}
                testID={`hand-card-${card.id}`}
                accessibilityRole="button"
                accessibilityLabel={cardAccessibilityLabel(
                  card,
                  effectiveState,
                )}
                accessibilityState={{
                  selected: isSelected,
                  disabled: cardDisabled,
                }}
                disabled={cardDisabled}
                hitSlop={8}
                onPress={() => {
                  if (!cardDisabled) {
                    onTapCard(card.id);
                  }
                }}
                style={[
                  styles.cardSlot,
                  {
                    marginLeft,
                    zIndex: isSelected ? 100 : index + 1,
                  },
                ]}
              >
                <CardView
                  card={card}
                  size="hand"
                  state={effectiveState}
                  accessible={false}
                />
                {isDrawn ? (
                  <View
                    pointerEvents="none"
                    testID="drawn-marker"
                    style={styles.drawnMarker}
                  >
                    <Text style={styles.drawnMarkerText}>+</Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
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

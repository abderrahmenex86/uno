import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Card, Color } from '@uno/protocol';

import { CardBack, CardView } from '@/components/CardView';
import { ReverseGlyph } from '@/components/icons';
import { COLOR_NAMES } from '@/game/cards';
import {
  cardSizes,
  fonts,
  fontSizes,
  palette,
  radii,
  suitColors,
} from '@/theme/tokens';

export interface TableCenterProps {
  topCard: Card | null;
  drawPileCount: number;
  activeColor: Color | null;
  direction: 1 | -1;
  canDraw: boolean;
  disabled?: boolean;
  onDraw(): void;
}

const discardSize = cardSizes.discard;

export function TableCenter({
  topCard,
  drawPileCount,
  activeColor,
  direction,
  canDraw,
  disabled = false,
  onDraw,
}: TableCenterProps) {
  const drawEnabled = canDraw && !disabled;
  const colorName =
    activeColor === null ? 'No color yet' : COLOR_NAMES[activeColor];
  const directionLabel =
    direction === 1 ? 'Direction clockwise' : 'Direction counter-clockwise';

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
          style={[
            styles.drawButton,
            drawEnabled && styles.drawLifted,
            !drawEnabled && styles.disabled,
          ]}
        >
          <View style={styles.drawStack}>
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
        <View
          style={{
            transform: [{ scaleX: direction === 1 ? -1 : 1 }],
          }}
        >
          <ReverseGlyph color={palette.ink} size={28} />
        </View>
      </View>

      <View style={styles.column}>
        <View
          testID="discard-pile"
          style={[styles.discardWrap, { transform: [{ rotate: '-4deg' }] }]}
        >
          {topCard === null ? (
            <View testID="discard-placeholder" style={styles.placeholder} />
          ) : (
            <>
              <View pointerEvents="none" style={styles.stackEdge} />
              <CardView card={topCard} size="discard" />
            </>
          )}
        </View>
        <View testID="active-color-chip" style={styles.colorChip}>
          <View
            testID="active-color-dot"
            style={[
              styles.colorDot,
              {
                backgroundColor:
                  activeColor === null ? palette.paper : suitColors[activeColor],
              },
            ]}
          />
          <Text style={styles.colorName}>{colorName}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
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
    alignItems: 'center',
    gap: 6,
    padding: 2,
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
    color: palette.inkMuted,
  },
  direction: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: palette.ink,
    backgroundColor: palette.cream,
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
    borderColor: palette.ink,
    borderRadius: radii.card,
    backgroundColor: palette.cream,
  },
  placeholder: {
    width: discardSize.width,
    height: discardSize.height,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: palette.inkMuted,
    borderRadius: radii.card,
    backgroundColor: palette.cream,
  },
  colorChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 2,
    borderColor: palette.ink,
    borderRadius: radii.pill,
    backgroundColor: palette.cream,
  },
  colorDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: palette.ink,
  },
  colorName: {
    fontFamily: fonts.bodySemi,
    fontSize: fontSizes.body,
    color: palette.ink,
  },
});

import { memo, useId, type ReactNode } from 'react';
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Svg, { Circle, Defs, Ellipse, Pattern } from 'react-native-svg';
import type { Card } from '@uno/protocol';

import { PinwheelGlyph, ReverseGlyph, SkipGlyph } from '@/components/icons';
import { cardAccessibilityLabel, type CardVisualState } from '@/game/cards';
import {
  cardSizes,
  fonts,
  palette,
  radii,
  shadows,
  suitColors,
  type CardSize,
} from '@/theme/tokens';
import { useTheme } from '@/theme/useTheme';

export interface CardViewProps {
  card: Card;
  size?: CardSize;
  state?: CardVisualState;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  accessible?: boolean;
}

export interface CardBackProps {
  size?: CardSize;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  accessible?: boolean;
}

interface FacePalette {
  face: string;
  glyph: string;
  shadow: string;
  dot: string;
  dotOpacity: number;
}

function facePalette(card: Card): FacePalette {
  if (card.kind === 'wild' || card.kind === 'wild4' || card.color === null) {
    return {
      face: palette.ink,
      glyph: palette.cream,
      shadow: palette.ink,
      dot: palette.cream,
      dotOpacity: 0.3,
    };
  }
  if (card.color === 'yellow') {
    return {
      face: suitColors.yellow,
      glyph: palette.ink,
      shadow: palette.cream,
      dot: palette.ink,
      dotOpacity: 0.26,
    };
  }
  return {
    face: suitColors[card.color],
    glyph: palette.cream,
    shadow: palette.ink,
    dot: palette.cream,
    dotOpacity: 0.42,
  };
}

interface ShadowedIconProps {
  kind: 'skip' | 'reverse';
  size: number;
  color: string;
  shadowColor: string;
  shadowOffset: number;
}

function ShadowedIcon({
  kind,
  size,
  color,
  shadowColor,
  shadowOffset,
}: ShadowedIconProps) {
  const Glyph = kind === 'skip' ? SkipGlyph : ReverseGlyph;
  return (
    <View style={{ width: size, height: size }}>
      <View
        pointerEvents="none"
        style={{ position: 'absolute', top: shadowOffset, left: shadowOffset }}
      >
        <Glyph color={shadowColor} size={size} />
      </View>
      <Glyph color={color} size={size} />
    </View>
  );
}

interface DisplayTextProps {
  children: string;
  fontSize: number;
  color: string;
  shadowColor: string;
  shadowOffset: number;
  letterSpacing?: number;
  containerStyle?: StyleProp<ViewStyle>;
}

function DisplayText({
  children,
  fontSize,
  color,
  shadowColor,
  shadowOffset,
  letterSpacing,
  containerStyle,
}: DisplayTextProps) {
  const textStyle = {
    fontFamily: fonts.display,
    fontSize,
    lineHeight: fontSize * 1.1,
    textAlign: 'center' as const,
    includeFontPadding: false,
    letterSpacing,
  };
  return (
    <View style={containerStyle}>
      <Text
        aria-hidden
        pointerEvents="none"
        style={[
          styles.displayText,
          textStyle,
          {
            position: 'absolute',
            top: shadowOffset,
            left: shadowOffset,
            color: shadowColor,
          },
        ]}
      >
        {children}
      </Text>
      <Text style={[styles.displayText, textStyle, { color }]}>{children}</Text>
    </View>
  );
}

interface CornerIndexProps {
  card: Card;
  fontSize: number;
  glyphSize: number;
  color: string;
  shadowColor: string;
  shadowOffset: number;
  style: StyleProp<ViewStyle>;
}

function cornerText(card: Card): string | null {
  switch (card.kind) {
    case 'number':
      return String(card.value ?? '');
    case 'draw2':
      return '+2';
    case 'wild':
      return 'W';
    case 'wild4':
      return '+4';
    default:
      return null;
  }
}

function CornerIndex({
  card,
  fontSize,
  glyphSize,
  color,
  shadowColor,
  shadowOffset,
  style,
}: CornerIndexProps) {
  const text = cornerText(card);
  const icon =
    card.kind === 'skip'
      ? 'skip'
      : card.kind === 'reverse'
        ? 'reverse'
        : null;

  return (
    <View pointerEvents="none" style={[styles.corner, style]}>
      {icon ? (
        <ShadowedIcon
          kind={icon}
          size={glyphSize}
          color={color}
          shadowColor={shadowColor}
          shadowOffset={shadowOffset}
        />
      ) : text !== null ? (
        <DisplayText
          fontSize={fontSize}
          color={color}
          shadowColor={shadowColor}
          shadowOffset={shadowOffset}
        >
          {text}
        </DisplayText>
      ) : null}
    </View>
  );
}

function stateTransform(state: CardVisualState): ViewStyle | null {
  switch (state) {
    case 'playable':
    case 'lifted':
      return { transform: [{ translateY: -10 }] };
    case 'selected':
      return { transform: [{ translateY: -18 }, { scale: 1.04 }] };
    case 'dim':
      return { opacity: 0.45 };
    case 'default':
      return null;
  }
}

function shadowOffsetForState(state: CardVisualState): { dx: number; dy: number } {
  switch (state) {
    case 'playable':
    case 'lifted':
    case 'selected':
      return shadows.cardLifted;
    case 'dim':
      return { dx: 2, dy: 2 };
    case 'default':
      return shadows.card;
  }
}

function centerGlyph(
  card: Card,
  cardWidth: number,
  shadowOffset: number,
  colors: FacePalette,
): ReactNode {
  switch (card.kind) {
    case 'number':
      return (
        <DisplayText
          fontSize={cardWidth * 0.45}
          color={colors.glyph}
          shadowColor={colors.shadow}
          shadowOffset={shadowOffset}
        >
          {card.value === null ? '' : String(card.value)}
        </DisplayText>
      );
    case 'draw2':
      return (
        <DisplayText
          fontSize={cardWidth * 0.36}
          color={colors.glyph}
          shadowColor={colors.shadow}
          shadowOffset={shadowOffset}
        >
          +2
        </DisplayText>
      );
    case 'skip':
      return (
        <ShadowedIcon
          kind="skip"
          size={cardWidth * 0.44}
          color={colors.glyph}
          shadowColor={colors.shadow}
          shadowOffset={shadowOffset}
        />
      );
    case 'reverse':
      return (
        <ShadowedIcon
          kind="reverse"
          size={cardWidth * 0.44}
          color={colors.glyph}
          shadowColor={colors.shadow}
          shadowOffset={shadowOffset}
        />
      );
    case 'wild': {
      const pinSize = cardWidth * 0.4;
      return (
        <View style={{ width: pinSize, height: pinSize }}>
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: shadowOffset,
              left: shadowOffset,
              width: pinSize,
              height: pinSize,
              borderRadius: pinSize / 2,
              backgroundColor: colors.shadow,
            }}
          />
          <PinwheelGlyph size={pinSize} />
        </View>
      );
    }
    case 'wild4': {
      const pinSize = cardWidth * 0.32;
      const plusSize = cardWidth * 0.19;
      return (
        <View style={styles.stack}>
          <View style={{ width: pinSize, height: pinSize }}>
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                top: shadowOffset,
                left: shadowOffset,
                width: pinSize,
                height: pinSize,
                borderRadius: pinSize / 2,
                backgroundColor: colors.shadow,
              }}
            />
            <PinwheelGlyph size={pinSize} />
          </View>
          <DisplayText
            fontSize={plusSize}
            color={colors.glyph}
            shadowColor={colors.shadow}
            shadowOffset={shadowOffset}
          >
            +4
          </DisplayText>
        </View>
      );
    }
  }
}

export const CardView = memo(function CardView({
  card,
  size = 'hand',
  state = 'default',
  testID,
  style,
  accessible = true,
}: CardViewProps) {
  const { width, height } = cardSizes[size];
  const rawId = useId();
  const { colors: themeColors } = useTheme();
  const patternId = `cardDots${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const colors = facePalette(card);

  const borderWidth = size === 'mini' ? 1 : 2;
  const radius = size === 'mini' ? 4 : radii.card;
  const keylineInset = size === 'mini' ? 1.5 : 4;
  const keylineBorderWidth = size === 'mini' ? 1 : 2;
  const keylineRadius = Math.max(1.5, radius - keylineInset);
  const ovalWidth = width * 0.62;
  const ovalHeight = height * 0.68;
  const ovalStroke = size === 'mini' ? 0.75 : Math.max(1.5, width * 0.025);
  const dotSpacing = size === 'mini' ? 1.6 : width * 0.064;
  const dotRadius = Math.max(0.35, dotSpacing * 0.22);
  const shadowOffset = size === 'mini' ? 1 : 2;
  const cornerFontSize = size === 'mini' ? 6 : width * 0.16;
  const cornerGlyphSize = cornerFontSize * 1.15;
  const cornerInset = size === 'mini' ? 1.5 : width * 0.08;
  const shadow = shadowOffsetForState(state);
  const transformStyle = stateTransform(state);

  const accessibilityProps = accessible
    ? {
        accessible: true,
        accessibilityRole: 'image' as const,
        accessibilityLabel: cardAccessibilityLabel(card, state),
      }
    : {};

  return (
    <View
      {...accessibilityProps}
      testID={testID}
      style={[
        styles.root,
        { width, height },
        style,
        state === 'dim' ? styles.dim : null,
        transformStyle,
      ]}
    >
      <View
        pointerEvents="none"
        style={[
          styles.fill,
          {
            borderRadius: radius,
            backgroundColor: themeColors.shadow,
            transform: [
              { translateX: shadow.dx },
              { translateY: shadow.dy },
            ],
          },
        ]}
      />
      {state === 'selected' ? (
        <View
          pointerEvents="none"
          style={[styles.selectedRing, { borderRadius: radius + 4 }]}
        />
      ) : null}
      <View
        style={[
          styles.fill,
          styles.face,
          {
            backgroundColor: colors.face,
            borderColor: palette.ink,
            borderWidth,
            borderRadius: radius,
          },
        ]}
      >
        <Svg
          testID="card-oval"
          pointerEvents="none"
          width={ovalWidth}
          height={ovalHeight}
          viewBox={`0 0 ${ovalWidth} ${ovalHeight}`}
          style={{
            position: 'absolute',
            left: (width - ovalWidth) / 2,
            top: (height - ovalHeight) / 2,
            transform: [{ rotate: '-22deg' }],
          }}
        >
          <Defs>
            <Pattern
              id={patternId}
              width={dotSpacing}
              height={dotSpacing}
              patternUnits="userSpaceOnUse"
            >
              <Circle
                cx={dotSpacing / 2}
                cy={dotSpacing / 2}
                r={dotRadius}
                fill={colors.dot}
                opacity={colors.dotOpacity}
              />
            </Pattern>
          </Defs>
          <Ellipse
            cx={ovalWidth / 2}
            cy={ovalHeight / 2}
            rx={ovalWidth / 2 - ovalStroke / 2}
            ry={ovalHeight / 2 - ovalStroke / 2}
            fill={`url(#${patternId})`}
            stroke={palette.cream}
            strokeWidth={ovalStroke}
          />
        </Svg>
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: keylineInset,
            left: keylineInset,
            right: keylineInset,
            bottom: keylineInset,
            borderWidth: keylineBorderWidth,
            borderColor: palette.cream,
            borderRadius: keylineRadius,
          }}
        />
        <View pointerEvents="none" style={styles.center}>
          {centerGlyph(card, width, shadowOffset, colors)}
        </View>
        <CornerIndex
          card={card}
          fontSize={cornerFontSize}
          glyphSize={cornerGlyphSize}
          color={colors.glyph}
          shadowColor={colors.shadow}
          shadowOffset={size === 'mini' ? 1 : 1.5}
          style={{ top: cornerInset, left: cornerInset }}
        />
        <CornerIndex
          card={card}
          fontSize={cornerFontSize}
          glyphSize={cornerGlyphSize}
          color={colors.glyph}
          shadowColor={colors.shadow}
          shadowOffset={size === 'mini' ? 1 : 1.5}
          style={{
            bottom: cornerInset,
            right: cornerInset,
            transform: [{ rotate: '180deg' }],
          }}
        />
      </View>
    </View>
  );
});

export const CardBack = memo(function CardBack({
  size = 'hand',
  testID,
  style,
  accessible = true,
}: CardBackProps) {
  const { width, height } = cardSizes[size];
  const { colors: themeColors } = useTheme();
  const borderWidth = size === 'mini' ? 1 : 2;
  const radius = size === 'mini' ? 4 : radii.card;
  const keylineInset = size === 'mini' ? 1.5 : 4;
  const keylineBorderWidth = size === 'mini' ? 1 : 2;
  const keylineRadius = Math.max(1.5, radius - keylineInset);
  const ringSize = width * 0.62;
  const ringBorderWidth = size === 'mini' ? 0.75 : 1.5;
  const fontSize = width * 0.21;
  const shadowOffset = size === 'mini' ? 1 : 2;

  const accessibilityProps = accessible
    ? {
        accessible: true,
        accessibilityRole: 'image' as const,
        accessibilityLabel: 'UNO card back',
      }
    : {};

  return (
    <View
      {...accessibilityProps}
      testID={testID ?? 'card-back'}
      style={[styles.root, { width, height }, style]}
    >
      <View
        pointerEvents="none"
        style={[
          styles.fill,
          {
            borderRadius: radius,
            backgroundColor: themeColors.shadow,
            transform: [
              { translateX: shadows.card.dx },
              { translateY: shadows.card.dy },
            ],
          },
        ]}
      />
      <View
        style={[
          styles.fill,
          styles.face,
          {
            backgroundColor: palette.ink,
            borderColor: palette.ink,
            borderWidth,
            borderRadius: radius,
          },
        ]}
      >
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: keylineInset,
            left: keylineInset,
            right: keylineInset,
            bottom: keylineInset,
            borderWidth: keylineBorderWidth,
            borderColor: palette.cream,
            borderRadius: keylineRadius,
          }}
        />
        <View pointerEvents="none" style={styles.center}>
          <View
            style={{
              width: ringSize,
              height: ringSize,
              borderRadius: ringSize / 2,
              borderWidth: ringBorderWidth,
              borderColor: palette.cream,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <DisplayText
              fontSize={fontSize}
              color={palette.cream}
              shadowColor={palette.ink}
              shadowOffset={shadowOffset}
              letterSpacing={size === 'mini' ? 0 : 0.5}
              containerStyle={{ transform: [{ rotate: '-16deg' }] }}
            >
              UNO
            </DisplayText>
          </View>
        </View>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  root: {
    position: 'relative',
  },
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  face: {
    overflow: 'hidden',
  },
  dim: {
    opacity: 0.45,
  },
  selectedRing: {
    position: 'absolute',
    top: -4,
    left: -4,
    right: -4,
    bottom: -4,
    borderWidth: 2,
    borderColor: palette.yellow,
  },
  center: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stack: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  corner: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 3,
  },
  displayText: {
    fontFamily: fonts.display,
    textAlign: 'center',
    includeFontPadding: false,
  },
});

import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Pattern, Rect } from 'react-native-svg';

import { type ThemeColors } from '@/theme/tokens';
import { useTheme, useThemedStyles } from '@/theme/useTheme';

export interface PaperBackgroundProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}

export function PaperBackground({ children, style }: PaperBackgroundProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <View style={[styles.root, style]}>
      <Svg testID="paper-dots" pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Pattern
          id="unoDotGrid"
          width={9}
          height={9}
          patternUnits="userSpaceOnUse"
        >
          <Circle cx={1} cy={1} r={1} fill={colors.backgroundDot} />
        </Pattern>
        <Rect width="100%" height="100%" fill="url(#unoDotGrid)" />
      </Svg>
      {children}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.background,
    },
  });
}

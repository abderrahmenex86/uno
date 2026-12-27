import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { radii, shadows, type ThemeColors } from '@/theme/tokens';
import { useThemedStyles } from '@/theme/useTheme';

export interface PaperPanelProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function PaperPanel({ children, style, testID }: PaperPanelProps) {
  const styles = useThemedStyles(createStyles);

  return (
    <View style={[styles.wrapper, style]} testID={testID}>
      <View
        pointerEvents="none"
        style={[
          styles.shadow,
          {
            transform: [
              { translateX: shadows.panel.dx },
              { translateY: shadows.panel.dy },
            ],
          },
        ]}
      />
      <View style={styles.panel}>{children}</View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrapper: {
      position: 'relative',
    },
    shadow: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      borderRadius: radii.panel,
      backgroundColor: colors.shadow,
    },
    panel: {
      borderWidth: 2,
      borderColor: colors.ink,
      borderRadius: radii.panel,
      backgroundColor: colors.surface,
    },
  });
}

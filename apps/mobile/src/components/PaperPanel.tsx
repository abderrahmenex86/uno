import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { palette, radii, shadows } from '@/theme/tokens';

export interface PaperPanelProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function PaperPanel({ children, style, testID }: PaperPanelProps) {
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

const styles = StyleSheet.create({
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
    backgroundColor: palette.ink,
  },
  panel: {
    borderWidth: 2,
    borderColor: palette.ink,
    borderRadius: radii.panel,
    backgroundColor: palette.cream,
  },
});

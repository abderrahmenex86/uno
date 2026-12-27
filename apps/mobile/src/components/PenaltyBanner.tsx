import { StyleSheet, Text, View } from 'react-native';

import {
  fonts,
  palette,
  radii,
  shadows,
  type ThemeColors,
} from '@/theme/tokens';
import { useTheme, useThemedStyles } from '@/theme/useTheme';

export interface PenaltyBannerProps {
  text: string;
}

export function PenaltyBanner({ text }: PenaltyBannerProps) {
  const { mode, colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <View style={styles.wrapper}>
      <View
        pointerEvents="none"
        style={[
          styles.shadow,
          {
            backgroundColor:
              mode === 'dark' ? colors.shadow : palette.yellowOffset,
            transform: [
              { translateX: shadows.button.dx },
              { translateY: shadows.button.dy },
            ],
          },
        ]}
      />
      <View
        accessible
        accessibilityRole="text"
        accessibilityLabel={text}
        testID="penalty-banner"
        style={styles.banner}
      >
        <View pointerEvents="none" style={styles.accent} />
        <Text style={styles.text}>{text}</Text>
      </View>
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
      borderRadius: radii.button,
    },
    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      borderWidth: 2,
      borderColor: colors.ink,
      borderRadius: radii.button,
      backgroundColor: colors.surface,
      paddingRight: 12,
      overflow: 'hidden',
    },
    accent: {
      width: 8,
      alignSelf: 'stretch',
      backgroundColor: palette.yellow,
      borderRightWidth: 2,
      borderRightColor: palette.ink,
    },
    text: {
      fontFamily: fonts.bodyBold,
      fontSize: 15,
      lineHeight: 20,
      color: colors.ink,
      paddingVertical: 8,
      flexShrink: 1,
    },
  });
}

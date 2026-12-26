import { StyleSheet, Text, View } from 'react-native';

import { fonts, palette, radii, shadows } from '@/theme/tokens';

export interface PenaltyBannerProps {
  text: string;
}

export function PenaltyBanner({ text }: PenaltyBannerProps) {
  return (
    <View style={styles.wrapper}>
      <View
        pointerEvents="none"
        style={[
          styles.shadow,
          {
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
    borderRadius: radii.button,
    backgroundColor: palette.yellowOffset,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 2,
    borderColor: palette.ink,
    borderRadius: radii.button,
    backgroundColor: palette.cream,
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
    color: palette.ink,
    paddingVertical: 8,
    flexShrink: 1,
  },
});

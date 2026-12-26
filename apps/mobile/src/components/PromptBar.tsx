import { StyleSheet, Text, View } from 'react-native';

import { fonts, palette, radii, shadows } from '@/theme/tokens';

export interface PromptBarProps {
  text: string;
}

export function PromptBar({ text }: PromptBarProps) {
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
        accessibilityLiveRegion="polite"
        testID="prompt-bar"
        style={styles.strip}
      >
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
    backgroundColor: palette.ink,
  },
  strip: {
    borderWidth: 2,
    borderColor: palette.ink,
    borderRadius: radii.button,
    backgroundColor: palette.yellow,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  text: {
    fontFamily: fonts.bodySemi,
    fontSize: 15,
    lineHeight: 20,
    color: palette.ink,
  },
});

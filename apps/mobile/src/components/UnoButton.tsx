import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { UnoButtonMode } from '@/game/derive';
import { fonts, palette, radii, shadows } from '@/theme/tokens';

export interface UnoButtonProps {
  mode: UnoButtonMode;
  disabled?: boolean;
  onPress(): void;
}

export function UnoButton({
  mode,
  disabled = false,
  onPress,
}: UnoButtonProps) {
  if (mode === 'hidden') {
    return null;
  }

  if (mode === 'armed') {
    return (
      <View
        accessible
        accessibilityLabel="UNO! called"
        testID="uno-button"
        style={styles.armedSticker}
      >
        <Text style={styles.armedText}>UNO! called</Text>
      </View>
    );
  }

  const isCall = mode === 'call';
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
      <Pressable
        testID="uno-button"
        accessibilityRole="button"
        accessibilityLabel={isCall ? 'Call UNO now' : 'Call UNO'}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => {
          if (!disabled) {
            onPress();
          }
        }}
        style={[
          styles.sticker,
          isCall && styles.callSticker,
          disabled && styles.disabled,
        ]}
      >
        <Text style={[styles.stickerText, isCall && styles.callText]}>
          UNO!
        </Text>
      </Pressable>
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
    borderRadius: radii.pill,
    backgroundColor: palette.yellowOffset,
  },
  sticker: {
    minHeight: 44,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderWidth: 2,
    borderColor: palette.ink,
    borderRadius: radii.pill,
    backgroundColor: palette.yellow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  callSticker: {
    minHeight: 56,
    paddingHorizontal: 26,
    paddingVertical: 10,
  },
  disabled: {
    opacity: 0.45,
  },
  stickerText: {
    fontFamily: fonts.display,
    fontSize: 16,
    color: palette.ink,
  },
  callText: {
    fontSize: 22,
  },
  armedSticker: {
    minHeight: 44,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderWidth: 2,
    borderColor: palette.ink,
    borderRadius: radii.pill,
    backgroundColor: palette.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  armedText: {
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    color: palette.yellow,
  },
});

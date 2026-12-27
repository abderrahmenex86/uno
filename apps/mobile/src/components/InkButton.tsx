import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { fonts, radii, shadows, type ThemeColors } from '@/theme/tokens';
import { useTheme, useThemedStyles } from '@/theme/useTheme';

export type InkButtonVariant = 'primary' | 'secondary' | 'ghost';

export interface InkButtonProps {
  label: string;
  onPress(): void;
  variant?: InkButtonVariant;
  disabled?: boolean;
  accessibilityLabel?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

export function InkButton({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  accessibilityLabel,
  testID,
  style,
}: InkButtonProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [pressed, setPressed] = useState(false);
  const isPressed = pressed && !disabled;
  const hasShadow = variant !== 'ghost';
  const shadowColor =
    variant === 'primary' ? colors.primaryShadow : colors.secondaryShadow;

  return (
    <View style={[styles.wrapper, disabled && styles.disabled, style]}>
      {hasShadow ? (
        <View
          pointerEvents="none"
          style={[
            styles.shadow,
            {
              backgroundColor: shadowColor,
              transform: [
                { translateX: shadows.button.dx },
                { translateY: shadows.button.dy },
              ],
            },
          ]}
        />
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => {
          if (!disabled) {
            onPress();
          }
        }}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        testID={testID}
        style={[
          styles.button,
          variant === 'primary' && styles.primary,
          variant === 'secondary' && styles.secondary,
          variant === 'ghost' && styles.ghost,
          isPressed && hasShadow
            ? {
                transform: [
                  { translateX: shadows.button.dx },
                  { translateY: shadows.button.dy },
                ],
              }
            : null,
        ]}
      >
        <Text
          style={[
            styles.label,
            variant === 'primary' && styles.primaryLabel,
            variant === 'secondary' && styles.secondaryLabel,
            variant === 'ghost' && styles.ghostLabel,
          ]}
        >
          {label}
        </Text>
      </Pressable>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrapper: {
      position: 'relative',
    },
    disabled: {
      opacity: 0.4,
    },
    shadow: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      borderRadius: radii.button,
    },
    button: {
      minHeight: 48,
      paddingHorizontal: 20,
      paddingVertical: 12,
      borderRadius: radii.button,
      borderWidth: 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primary: {
      backgroundColor: colors.primaryFill,
      borderColor: colors.primaryFill,
    },
    secondary: {
      backgroundColor: colors.secondaryFill,
      borderColor: colors.secondaryBorder,
    },
    ghost: {
      backgroundColor: 'transparent',
      borderColor: 'transparent',
    },
    label: {
      fontFamily: fonts.bodySemi,
      fontSize: 16,
    },
    primaryLabel: {
      color: colors.primaryLabel,
    },
    secondaryLabel: {
      color: colors.secondaryLabel,
    },
    ghostLabel: {
      color: colors.ghostLabel,
    },
  });
}

import type { ReactElement } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import type { ThemePreference } from '@/storage/theme';
import { useThemeStore } from '@/store/theme';
import { fonts, fontSizes, radii, type ThemeColors } from '@/theme/tokens';
import { useThemedStyles } from '@/theme/useTheme';

const OPTIONS: readonly { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export interface ThemeToggleProps {
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

export function ThemeToggle({
  testID,
  style,
}: ThemeToggleProps): ReactElement {
  const preference = useThemeStore((state) => state.preference);
  const styles = useThemedStyles(createStyles);

  return (
    <View testID={testID} style={[styles.row, style]}>
      {OPTIONS.map((option) => {
        const selected = preference === option.value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityLabel={option.label}
            accessibilityState={{ selected }}
            onPress={() => {
              void useThemeStore.getState().setPreference(option.value);
            }}
            style={[styles.option, selected && styles.optionSelected]}
          >
            <Text style={[styles.label, selected && styles.labelSelected]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      gap: 4,
      padding: 3,
      borderRadius: radii.pill,
      borderWidth: 2,
      borderColor: colors.ink,
      backgroundColor: colors.surface,
    },
    option: {
      flex: 1,
      minHeight: 44,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: radii.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    optionSelected: {
      backgroundColor: colors.primaryFill,
    },
    label: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.body,
      color: colors.ink,
      textAlign: 'center',
    },
    labelSelected: {
      color: colors.primaryLabel,
    },
  });
}

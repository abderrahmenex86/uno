import type { ReactElement } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useSoundStore } from '@/store/sound';
import { fonts, fontSizes, radii, type ThemeColors } from '@/theme/tokens';
import { useThemedStyles } from '@/theme/useTheme';

const OPTIONS: readonly { muted: boolean; label: string }[] = [
  { muted: false, label: 'On' },
  { muted: true, label: 'Off' },
];

export interface SoundToggleProps {
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

export function SoundToggle({
  testID,
  style,
}: SoundToggleProps): ReactElement {
  const muted = useSoundStore((state) => state.muted);
  const styles = useThemedStyles(createStyles);

  return (
    <View testID={testID ?? 'sound-toggle'} style={[styles.row, style]}>
      <Text style={styles.title}>Sound</Text>
      <View style={styles.options}>
        {OPTIONS.map((option) => {
          const selected = muted === option.muted;
          return (
            <Pressable
              key={option.label}
              accessibilityRole="button"
              accessibilityLabel={`Sound ${option.label.toLowerCase()}`}
              accessibilityState={{ selected }}
              onPress={() => {
                void useSoundStore.getState().setMuted(option.muted);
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
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      padding: 3,
      paddingLeft: 14,
      borderRadius: radii.pill,
      borderWidth: 2,
      borderColor: colors.ink,
      backgroundColor: colors.surface,
    },
    title: {
      flexShrink: 1,
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.body,
      color: colors.ink,
    },
    options: {
      flexDirection: 'row',
      gap: 4,
      marginLeft: 'auto',
    },
    option: {
      minWidth: 56,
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

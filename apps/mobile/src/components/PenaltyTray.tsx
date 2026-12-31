import { Pressable, StyleSheet, Text, View } from 'react-native';

import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import {
  fonts,
  fontSizes,
  palette,
  radii,
  shadows,
  type ThemeColors,
} from '@/theme/tokens';
import { useTheme, useThemedStyles } from '@/theme/useTheme';

export interface PenaltyTrayProps {
  count: number;
  challengeable: boolean;
  canStack: boolean;
  shieldCount: number;
  disabled?: boolean;
  onAccept(): void;
  onChallenge(): void;
  onShield(): void;
}

export function PenaltyTray({
  count,
  challengeable,
  canStack,
  shieldCount,
  disabled = false,
  onAccept,
  onChallenge,
  onShield,
}: PenaltyTrayProps) {
  const { mode, colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <PaperPanel testID="penalty-tray">
      <View style={styles.body}>
        <View style={styles.actions}>
          <View style={styles.primaryWrap}>
            <View
              pointerEvents="none"
              style={[
                styles.primaryShadow,
                {
                  backgroundColor:
                    mode === 'light' ? palette.ink : colors.primaryShadow,
                  transform: [
                    { translateX: shadows.button.dx },
                    { translateY: shadows.button.dy },
                  ],
                },
              ]}
            />
            <Pressable
              testID="take-penalty-button"
              accessibilityRole="button"
              accessibilityLabel={`Take +${count}`}
              accessibilityState={{ disabled }}
              disabled={disabled}
              onPress={() => {
                if (!disabled) {
                  onAccept();
                }
              }}
              style={[
                styles.primaryButton,
                mode === 'light' && styles.primaryButtonLight,
                disabled && styles.disabled,
              ]}
            >
              <Text
                style={[
                  styles.primaryLabel,
                  mode === 'light' && styles.primaryLabelLight,
                ]}
              >
                Take +{count}
              </Text>
            </Pressable>
          </View>
          {challengeable ? (
            <InkButton
              label="Challenge"
              variant="secondary"
              disabled={disabled}
              onPress={() => {
                if (!disabled) {
                  onChallenge();
                }
              }}
              style={styles.challengeButton}
            />
          ) : null}
        </View>
        {shieldCount > 0 ? (
          <InkButton
            label={`Shield (${shieldCount})`}
            accessibilityLabel="Use Shield"
            variant="secondary"
            disabled={disabled}
            onPress={() => {
              if (!disabled) {
                onShield();
              }
            }}
            style={styles.shieldButton}
          />
        ) : null}
        {canStack ? (
          <Text style={styles.stackHint}>or stack a +2 / +4</Text>
        ) : null}
      </View>
    </PaperPanel>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    body: {
      padding: 12,
      gap: 8,
    },
    actions: {
      flexDirection: 'row',
      alignItems: 'stretch',
      gap: 10,
    },
    primaryWrap: {
      flex: 1,
      position: 'relative',
    },
    primaryShadow: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      borderRadius: radii.button,
    },
    primaryButton: {
      minHeight: 48,
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderWidth: 2,
      borderColor: colors.primaryFill,
      borderRadius: radii.button,
      backgroundColor: colors.primaryFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryButtonLight: {
      borderColor: palette.ink,
      backgroundColor: palette.yellow,
    },
    disabled: {
      opacity: 0.45,
    },
    primaryLabel: {
      fontFamily: fonts.bodyBold,
      fontSize: 16,
      color: colors.primaryLabel,
    },
    primaryLabelLight: {
      color: palette.ink,
    },
    challengeButton: {
      flex: 1,
    },
    shieldButton: {
      width: '100%',
    },
    stackHint: {
      fontFamily: fonts.body,
      fontSize: fontSizes.body,
      color: colors.inkMuted,
    },
  });
}

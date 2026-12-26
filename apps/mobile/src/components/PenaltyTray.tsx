import { Pressable, StyleSheet, Text, View } from 'react-native';

import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import { fonts, fontSizes, palette, radii, shadows } from '@/theme/tokens';

export interface PenaltyTrayProps {
  count: number;
  challengeable: boolean;
  canStack: boolean;
  disabled?: boolean;
  onAccept(): void;
  onChallenge(): void;
}

export function PenaltyTray({
  count,
  challengeable,
  canStack,
  disabled = false,
  onAccept,
  onChallenge,
}: PenaltyTrayProps) {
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
                disabled && styles.disabled,
              ]}
            >
              <Text style={styles.primaryLabel}>Take +{count}</Text>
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
        {canStack ? (
          <Text style={styles.stackHint}>or stack a +2 / +4</Text>
        ) : null}
      </View>
    </PaperPanel>
  );
}

const styles = StyleSheet.create({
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
    backgroundColor: palette.ink,
  },
  primaryButton: {
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderWidth: 2,
    borderColor: palette.ink,
    borderRadius: radii.button,
    backgroundColor: palette.yellow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.45,
  },
  primaryLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 16,
    color: palette.ink,
  },
  challengeButton: {
    flex: 1,
  },
  stackHint: {
    fontFamily: fonts.body,
    fontSize: fontSizes.body,
    color: palette.inkMuted,
  },
});

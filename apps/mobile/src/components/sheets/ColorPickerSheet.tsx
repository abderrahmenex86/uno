import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import type { Color } from '@uno/protocol';

import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import { COLOR_NAMES } from '@/game/cards';
import { durations } from '@/theme/motion';
import {
  fonts,
  radii,
  shadows,
  suitColors,
  type ThemeColors,
} from '@/theme/tokens';
import { useReducedMotion } from '@/theme/useReducedMotion';
import { useThemedStyles } from '@/theme/useTheme';

export interface ColorPickerSheetProps {
  visible: boolean;
  onPick(color: Color): void;
  onDismiss(): void;
  dismissible?: boolean;
}

const COLORS: readonly Color[] = ['red', 'yellow', 'green', 'blue'];

export function ColorPickerSheet({
  visible,
  onPick,
  onDismiss,
  dismissible = true,
}: ColorPickerSheetProps) {
  const reducedMotion = useReducedMotion();
  const styles = useThemedStyles(createStyles);
  if (!visible) {
    return null;
  }

  return (
    <Modal
      animationType="none"
      onRequestClose={dismissible ? onDismiss : () => {}}
      testID="color-picker-modal"
      transparent
      visible={visible}
    >
      <View accessibilityViewIsModal style={styles.backdrop}>
        <Pressable
          accessible={false}
          disabled={!dismissible}
          onPress={dismissible ? onDismiss : undefined}
          testID="sheet-backdrop"
          style={StyleSheet.absoluteFill}
        />
        <Animated.View
          entering={
            reducedMotion ? undefined : SlideInDown.duration(durations.normal)
          }
          style={styles.sheetWrap}
        >
          <PaperPanel style={styles.sheet}>
            <View style={styles.body}>
              <Text accessibilityRole="header" style={styles.title}>
                Choose a color
              </Text>
              <View style={styles.colorList}>
                {COLORS.map((color) => (
                  <View key={color} style={styles.optionWrap}>
                    <View
                      pointerEvents="none"
                      style={[
                        styles.optionShadow,
                        {
                          transform: [
                            { translateX: shadows.button.dx },
                            { translateY: shadows.button.dy },
                          ],
                        },
                      ]}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={COLOR_NAMES[color]}
                      onPress={() => onPick(color)}
                      style={styles.colorButton}
                    >
                      <View
                        testID={`color-dot-${color}`}
                        style={[
                          styles.colorDot,
                          { backgroundColor: suitColors[color] },
                        ]}
                      />
                      <Text style={styles.colorLabel}>
                        {COLOR_NAMES[color]}
                      </Text>
                    </Pressable>
                  </View>
                ))}
              </View>
              {dismissible ? (
                <InkButton
                  label="Cancel"
                  onPress={onDismiss}
                  variant="secondary"
                />
              ) : null}
            </View>
          </PaperPanel>
        </Animated.View>
      </View>
    </Modal>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      justifyContent: 'flex-end',
      padding: 12,
      backgroundColor: colors.scrim,
    },
    sheetWrap: {
      width: '100%',
      maxWidth: 420,
      alignSelf: 'center',
    },
    sheet: {
      width: '100%',
    },
    body: {
      padding: 16,
      gap: 12,
    },
    title: {
      fontFamily: fonts.bodyBold,
      fontSize: 19,
      color: colors.ink,
    },
    colorList: {
      gap: 10,
    },
    optionWrap: {
      position: 'relative',
    },
    optionShadow: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      borderRadius: radii.button,
      backgroundColor: colors.shadow,
    },
    colorButton: {
      minHeight: 52,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderWidth: 2,
      borderColor: colors.ink,
      borderRadius: radii.button,
      backgroundColor: colors.background,
    },
    colorDot: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 2,
      borderColor: colors.ink,
    },
    colorLabel: {
      fontFamily: fonts.bodyBold,
      fontSize: 17,
      color: colors.ink,
    },
  });
}

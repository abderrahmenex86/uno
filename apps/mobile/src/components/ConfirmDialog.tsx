import { useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import { durations } from '@/theme/motion';
import {
  fonts,
  fontSizes,
  palette,
  radii,
  shadows,
  type ThemeColors,
} from '@/theme/tokens';
import { useReducedMotion } from '@/theme/useReducedMotion';
import { useTheme, useThemedStyles } from '@/theme/useTheme';

export interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm(): void;
  onCancel(): void;
}

export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const reducedMotion = useReducedMotion();
  const [confirmPressed, setConfirmPressed] = useState(false);

  if (!visible) {
    return null;
  }

  const confirmBackground = destructive ? colors.dangerFill : colors.primaryFill;
  const confirmBorder = destructive ? palette.ink : colors.primaryFill;
  const confirmLabelColor = destructive
    ? colors.dangerLabel
    : colors.primaryLabel;
  const shadowColor = destructive ? colors.dangerShadow : colors.primaryShadow;

  return (
    <Modal
      animationType="none"
      onRequestClose={onCancel}
      transparent
      visible={visible}
    >
      <View style={styles.backdrop}>
        <Animated.View
          accessibilityViewIsModal
          entering={reducedMotion ? undefined : FadeIn.duration(durations.normal)}
          style={styles.dialogWrap}
        >
          <PaperPanel style={styles.panel}>
            <View style={styles.body}>
              <Text accessibilityRole="header" style={styles.title}>
                {title}
              </Text>
              {message !== undefined ? (
                <Text style={styles.message}>{message}</Text>
              ) : null}
              <View style={styles.actions}>
                <InkButton
                  label={cancelLabel}
                  onPress={onCancel}
                  style={styles.cancelButton}
                  variant="secondary"
                />
                <View style={styles.confirmWrap}>
                  <View
                    pointerEvents="none"
                    style={[
                      styles.confirmShadow,
                      {
                        backgroundColor: shadowColor,
                        transform: [
                          { translateX: shadows.button.dx },
                          { translateY: shadows.button.dy },
                        ],
                      },
                    ]}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={confirmLabel}
                    onPress={() => {
                      setConfirmPressed(false);
                      onConfirm();
                    }}
                    onPressIn={() => setConfirmPressed(true)}
                    onPressOut={() => setConfirmPressed(false)}
                    style={[
                      styles.confirmButton,
                      {
                        backgroundColor: confirmBackground,
                        borderColor: confirmBorder,
                      },
                      confirmPressed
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
                      style={[styles.confirmLabel, { color: confirmLabelColor }]}
                    >
                      {confirmLabel}
                    </Text>
                  </Pressable>
                </View>
              </View>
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
      paddingHorizontal: 24,
      backgroundColor: colors.scrim,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dialogWrap: {
      width: '100%',
      maxWidth: 360,
    },
    panel: {
      width: '100%',
    },
    body: {
      padding: 20,
      gap: 10,
    },
    title: {
      fontFamily: fonts.bodyBold,
      fontSize: 19,
      color: colors.ink,
    },
    message: {
      fontFamily: fonts.body,
      fontSize: fontSizes.body,
      lineHeight: 21,
      color: colors.inkMuted,
    },
    actions: {
      flexDirection: 'row',
      gap: 12,
      marginTop: 10,
    },
    cancelButton: {
      flex: 1,
    },
    confirmWrap: {
      flex: 1,
      position: 'relative',
    },
    confirmShadow: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      borderRadius: radii.button,
    },
    confirmButton: {
      minHeight: 48,
      paddingHorizontal: 20,
      paddingVertical: 12,
      borderRadius: radii.button,
      borderWidth: 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    confirmLabel: {
      fontFamily: fonts.bodySemi,
      fontSize: 16,
    },
  });
}

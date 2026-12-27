import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useSession, type SessionStore, type Toast } from '@/store/session';
import {
  fonts,
  fontSizes,
  radii,
  shadows,
  type ThemeColors,
} from '@/theme/tokens';
import { useThemedStyles } from '@/theme/useTheme';

export const TOAST_DURATION_MS = 3_500;

export interface ToastHostProps {
  store?: SessionStore;
}

interface ToastPillProps {
  toast: Toast;
  onDismiss(id: number): void;
}

function ToastPill({ toast, onDismiss }: ToastPillProps) {
  const styles = useThemedStyles(createStyles);

  useEffect(() => {
    const timer = setTimeout(() => {
      onDismiss(toast.id);
    }, TOAST_DURATION_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [toast.id, onDismiss]);

  return (
    <View style={styles.pillWrapper}>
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
        accessibilityRole="button"
        accessibilityLabel={toast.message}
        accessibilityHint="Double tap to dismiss"
        accessibilityLiveRegion="polite"
        onPress={() => onDismiss(toast.id)}
        testID={`toast-${toast.id}`}
        style={({ pressed }) => [
          styles.pill,
          pressed
            ? {
                transform: [
                  { translateX: shadows.button.dx },
                  { translateY: shadows.button.dy },
                ],
              }
            : null,
        ]}
      >
        <Text style={styles.message}>{toast.message}</Text>
      </Pressable>
    </View>
  );
}

export function ToastHost({ store = useSession }: ToastHostProps) {
  const styles = useThemedStyles(createStyles);
  const toasts = store((state) => state.toasts);
  const dismissToast = store((state) => state.dismissToast);

  if (toasts.length === 0) {
    return null;
  }

  return (
    <SafeAreaView edges={['top']} pointerEvents="box-none" style={styles.root}>
      {toasts.map((toast) => (
        <ToastPill key={toast.id} toast={toast} onDismiss={dismissToast} />
      ))}
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      alignItems: 'center',
      paddingHorizontal: 16,
      zIndex: 100,
    },
    pillWrapper: {
      position: 'relative',
      marginTop: 8,
      maxWidth: '92%',
    },
    shadow: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      borderRadius: radii.pill,
      backgroundColor: colors.shadow,
    },
    pill: {
      minHeight: 44,
      paddingHorizontal: 20,
      paddingVertical: 12,
      borderRadius: radii.pill,
      borderWidth: 2,
      borderColor: colors.ink,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    message: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.body,
      color: colors.ink,
      textAlign: 'center',
    },
  });
}

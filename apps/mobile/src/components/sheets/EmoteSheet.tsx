import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import type { EmoteId } from '@uno/protocol';

import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import { EMOTE_CATALOG, type EmoteCatalogEntry } from '@/game/emotes';
import { durations } from '@/theme/motion';
import {
  fonts,
  radii,
  type ThemeColors,
} from '@/theme/tokens';
import { useReducedMotion } from '@/theme/useReducedMotion';
import { useThemedStyles } from '@/theme/useTheme';

export interface EmoteSheetProps {
  visible: boolean;
  onPick(emoteId: EmoteId): void;
  onClose(): void;
  disabled?: boolean;
}

function isWordGlyph(entry: EmoteCatalogEntry): boolean {
  return entry.id === 'gg' || entry.id === 'oops';
}

export function EmoteSheet({
  visible,
  onPick,
  onClose,
  disabled = false,
}: EmoteSheetProps) {
  const reducedMotion = useReducedMotion();
  const styles = useThemedStyles(createStyles);

  if (!visible) {
    return null;
  }

  return (
    <Modal
      animationType="none"
      onRequestClose={onClose}
      testID="emote-modal"
      transparent
      visible={visible}
    >
      <View accessibilityViewIsModal style={styles.backdrop}>
        <Pressable
          accessible={false}
          onPress={onClose}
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
                Emote
              </Text>
              <View testID="emote-grid" style={styles.grid}>
                {EMOTE_CATALOG.map((entry) => (
                  <Pressable
                    key={entry.id}
                    accessibilityRole="button"
                    accessibilityLabel={entry.label}
                    accessibilityState={{ disabled }}
                    disabled={disabled}
                    onPress={() => {
                      if (!disabled) {
                        onPick(entry.id);
                      }
                    }}
                    testID={`emote-${entry.id}`}
                    style={[
                      styles.emoteButton,
                      disabled && styles.emoteButtonDisabled,
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.glyph,
                        isWordGlyph(entry) && styles.wordGlyph,
                      ]}
                    >
                      {entry.glyph}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <InkButton label="Close" onPress={onClose} variant="secondary" />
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
      gap: 14,
    },
    title: {
      fontFamily: fonts.display,
      fontSize: 22,
      color: colors.ink,
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    emoteButton: {
      flexBasis: '30%',
      flexGrow: 1,
      maxWidth: '32%',
      height: 64,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: colors.ink,
      borderRadius: radii.button,
      backgroundColor: colors.background,
    },
    emoteButtonDisabled: {
      opacity: 0.4,
    },
    glyph: {
      fontSize: 32,
      lineHeight: 38,
      color: colors.ink,
    },
    wordGlyph: {
      fontFamily: fonts.bodyBold,
      fontSize: 20,
      lineHeight: 38,
    },
  });
}

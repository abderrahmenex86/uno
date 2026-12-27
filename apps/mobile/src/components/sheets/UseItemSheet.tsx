import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import {
  ITEM_PROMPT_MAX_LENGTH,
  type RoomPlayerInfo,
} from '@uno/protocol';

import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import type { ShopItemDef } from '@/game/shop';
import { durations } from '@/theme/motion';
import { fonts, fontSizes, radii, type ThemeColors } from '@/theme/tokens';
import { useReducedMotion } from '@/theme/useReducedMotion';
import { useTheme, useThemedStyles } from '@/theme/useTheme';

export interface UseItemSheetProps {
  visible: boolean;
  item: ShopItemDef | null;
  targets: RoomPlayerInfo[];
  onSend(targetId: string, prompt: string): void;
  onClose(): void;
}

export function UseItemSheet({
  visible,
  item,
  targets,
  onSend,
  onClose,
}: UseItemSheetProps) {
  const reducedMotion = useReducedMotion();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(
    null,
  );
  const [prompt, setPrompt] = useState('');

  useEffect(() => {
    if (visible) {
      setSelectedTargetId(null);
      setPrompt('');
    }
  }, [visible, item?.id]);

  if (!visible || item === null) {
    return null;
  }

  const trimmed = prompt.trim();
  const selectedTarget =
    targets.find((target) => target.id === selectedTargetId) ?? null;
  const canSend = selectedTarget !== null && trimmed.length > 0;

  return (
    <Modal
      animationType="none"
      onRequestClose={onClose}
      testID="use-item-modal"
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
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          pointerEvents="box-none"
          style={styles.keyboardAvoider}
          testID="use-item-keyboard-avoiding"
        >
          <Animated.View
            entering={
              reducedMotion ? undefined : SlideInDown.duration(durations.normal)
            }
            style={styles.sheetWrap}
          >
            <PaperPanel style={styles.sheet}>
              <ScrollView
                contentContainerStyle={styles.body}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                style={styles.scroll}
              >
                <Text accessibilityRole="header" style={styles.title}>
                  Use {item.name}
                </Text>

                <View style={styles.section}>
                  <Text style={styles.sectionTitle}>Target</Text>
                  <View style={styles.targetList}>
                    {targets.map((target) => {
                      const selected = selectedTargetId === target.id;
                      return (
                        <Pressable
                          key={target.id}
                          accessibilityRole="button"
                          accessibilityLabel={`Target ${target.name}`}
                          accessibilityState={{ selected }}
                          onPress={() => setSelectedTargetId(target.id)}
                          style={[
                            styles.targetRow,
                            selected && styles.targetRowSelected,
                          ]}
                        >
                          <Text
                            style={[
                              styles.targetName,
                              selected && styles.targetNameSelected,
                            ]}
                          >
                            {target.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.section}>
                  <Text style={styles.sectionTitle}>Prompt</Text>
                  <TextInput
                    accessibilityLabel="Prompt"
                    maxLength={ITEM_PROMPT_MAX_LENGTH}
                    multiline
                    onChangeText={setPrompt}
                    placeholder="Type your truth or dare…"
                    placeholderTextColor={colors.inkMuted}
                    style={styles.promptInput}
                    textAlignVertical="top"
                    value={prompt}
                  />
                  <Text style={styles.counter}>
                    {prompt.length}/{ITEM_PROMPT_MAX_LENGTH}
                  </Text>
                </View>

                <View style={styles.actions}>
                  <InkButton
                    accessibilityLabel="Send"
                    disabled={!canSend}
                    label="Send"
                    onPress={() => {
                      if (canSend && selectedTarget !== null) {
                        onSend(selectedTarget.id, trimmed);
                      }
                    }}
                  />
                  <InkButton
                    label="Cancel"
                    onPress={onClose}
                    variant="secondary"
                  />
                </View>
              </ScrollView>
            </PaperPanel>
          </Animated.View>
        </KeyboardAvoidingView>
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
    keyboardAvoider: {
      flex: 1,
      justifyContent: 'flex-end',
    },
    sheetWrap: {
      width: '100%',
      maxWidth: 420,
      alignSelf: 'center',
    },
    sheet: {
      width: '100%',
    },
    scroll: {
      maxHeight: 600,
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
    section: {
      gap: 8,
    },
    sectionTitle: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.body,
      color: colors.ink,
    },
    targetList: {
      gap: 8,
    },
    targetRow: {
      minHeight: 48,
      paddingHorizontal: 14,
      paddingVertical: 10,
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: colors.ink,
      borderRadius: radii.button,
      backgroundColor: colors.background,
    },
    targetRowSelected: {
      borderColor: colors.primaryFill,
      backgroundColor: colors.primaryFill,
    },
    targetName: {
      fontFamily: fonts.bodySemi,
      fontSize: 16,
      color: colors.ink,
    },
    targetNameSelected: {
      color: colors.primaryLabel,
    },
    promptInput: {
      minHeight: 96,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderWidth: 2,
      borderColor: colors.ink,
      borderRadius: radii.card,
      backgroundColor: colors.background,
      fontFamily: fonts.body,
      fontSize: fontSizes.body,
      color: colors.ink,
    },
    counter: {
      alignSelf: 'flex-end',
      fontFamily: fonts.body,
      fontSize: fontSizes.secondary,
      color: colors.inkMuted,
    },
    actions: {
      gap: 10,
    },
  });
}

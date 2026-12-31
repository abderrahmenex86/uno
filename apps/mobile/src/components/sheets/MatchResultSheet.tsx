import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, SlideInDown } from 'react-native-reanimated';
import type { EmoteId } from '@uno/protocol';

import { EmoteBubble } from '@/components/EmoteBubble';
import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import { EmoteSheet } from '@/components/sheets/EmoteSheet';
import type { ResultSummary } from '@/game/results';
import type { ActiveEmote } from '@/store/session';
import { durations } from '@/theme/motion';
import {
  fonts,
  fontSizes,
  palette,
  radii,
  type ThemeColors,
} from '@/theme/tokens';
import { useReducedMotion } from '@/theme/useReducedMotion';
import { useThemedStyles } from '@/theme/useTheme';

export interface MatchResultSheetProps {
  summary: ResultSummary;
  disabled?: boolean;
  reconnectText?: string | null;
  training?: boolean;
  emotes?: ActiveEmote[];
  onSendEmote?: (emoteId: EmoteId) => boolean;
  onMenu(): void;
  onRequestLeave(): void;
  onRematch(): void;
  onBackToLobby(): void;
}

const defaultSendEmote = (): boolean => false;

function latestEmoteFor(
  emotes: readonly ActiveEmote[],
  playerId: string,
): ActiveEmote | null {
  let active: ActiveEmote | null = null;
  for (const emote of emotes) {
    if (emote.playerId === playerId) {
      active = emote;
    }
  }
  return active;
}

export function MatchResultSheet({
  summary,
  disabled = false,
  reconnectText = null,
  training = false,
  emotes = [],
  onSendEmote = defaultSendEmote,
  onMenu,
  onRequestLeave,
  onRematch,
  onBackToLobby,
}: MatchResultSheetProps) {
  const reducedMotion = useReducedMotion();
  const styles = useThemedStyles(createStyles);
  const [emoteSheetOpen, setEmoteSheetOpen] = useState(false);
  const headline = `${summary.winnerName} wins!`;

  useEffect(() => {
    if (training || disabled) {
      setEmoteSheetOpen(false);
    }
  }, [disabled, training]);

  return (
    <>
      <Modal
        animationType="none"
        onRequestClose={onRequestLeave}
        testID="match-result-modal"
        transparent
        visible
      >
        <View
          accessibilityViewIsModal
          testID="sheet-backdrop"
          style={styles.backdrop}
        >
          <Animated.View
            entering={
              reducedMotion
                ? undefined
                : SlideInDown.duration(durations.normal)
            }
            style={styles.sheetWrap}
          >
            <PaperPanel style={styles.sheet}>
              <View style={styles.body}>
                <View style={styles.headerRow}>
                  <Text accessibilityRole="header" style={styles.headline}>
                    {headline}
                  </Text>
                  <View style={styles.headerActions}>
                    {!training ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Emotes"
                        accessibilityState={{ disabled }}
                        disabled={disabled}
                        onPress={() => {
                          if (!disabled) {
                            setEmoteSheetOpen(true);
                          }
                        }}
                        testID="result-emote-button"
                        style={[
                          styles.emoteButton,
                          disabled && styles.disabledButton,
                        ]}
                      >
                        <Text style={styles.emoteButtonText}>☺</Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Menu"
                      onPress={onMenu}
                      testID="result-menu-button"
                      style={styles.menuButton}
                    >
                      <Text style={styles.menuButtonText}>Menu</Text>
                    </Pressable>
                  </View>
                </View>

                <View style={styles.table}>
                  {summary.rows.map((row, index) => {
                    const activeEmote = training
                      ? null
                      : latestEmoteFor(emotes, row.playerId);
                    return (
                      <Animated.View
                        key={row.playerId}
                        entering={
                          reducedMotion
                            ? undefined
                            : FadeInDown.delay(index * 60).duration(
                                durations.normal,
                              )
                        }
                        testID={`match-row-${row.playerId}`}
                        style={[styles.row, row.isWinner && styles.winnerRow]}
                      >
                        <Text style={styles.name}>{row.name}</Text>
                        {activeEmote !== null ? (
                          <View pointerEvents="none" style={styles.rowEmote}>
                            <EmoteBubble
                              key={activeEmote.id}
                              playerId={row.playerId}
                              playerName={row.name}
                              emoteId={activeEmote.emoteId}
                            />
                          </View>
                        ) : null}
                        <Text style={styles.score}>{row.totalScore} pts</Text>
                      </Animated.View>
                    );
                  })}
                </View>

                {training ? (
                  <Text testID="training-note" style={styles.trainingNote}>
                    Training match — no points are earned.
                  </Text>
                ) : null}

                {reconnectText != null ? (
                  <View
                    testID="result-reconnect-banner"
                    style={styles.reconnectBanner}
                  >
                    <Text
                      accessibilityLiveRegion="polite"
                      style={styles.reconnectText}
                    >
                      {reconnectText}
                    </Text>
                  </View>
                ) : null}

                <View style={styles.actions}>
                  <InkButton
                    label="Rematch"
                    onPress={onRematch}
                    disabled={disabled}
                  />
                  {!training ? (
                    <InkButton
                      label="Back to lobby"
                      onPress={onBackToLobby}
                      variant="secondary"
                      disabled={disabled}
                    />
                  ) : null}
                </View>
              </View>
            </PaperPanel>
          </Animated.View>
        </View>
      </Modal>
      <EmoteSheet
        visible={!training && emoteSheetOpen}
        disabled={disabled}
        onPick={(emoteId) => {
          if (!training && !disabled && onSendEmote(emoteId)) {
            setEmoteSheetOpen(false);
          }
        }}
        onClose={() => setEmoteSheetOpen(false)}
      />
    </>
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
    headerRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 8,
    },
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    headline: {
      flex: 1,
      fontFamily: fonts.display,
      fontSize: 24,
      color: colors.ink,
    },
    emoteButton: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: colors.ink,
      borderRadius: radii.pill,
      backgroundColor: colors.surface,
    },
    emoteButtonText: {
      fontFamily: fonts.display,
      fontSize: 20,
      lineHeight: 24,
      color: colors.ink,
    },
    disabledButton: {
      opacity: 0.5,
    },
    menuButton: {
      minHeight: 44,
      justifyContent: 'center',
      paddingHorizontal: 12,
      borderWidth: 2,
      borderColor: colors.ink,
      borderRadius: radii.pill,
      backgroundColor: colors.surface,
    },
    menuButtonText: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.secondary,
      color: colors.ink,
    },
    reconnectBanner: {
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderWidth: 2,
      borderColor: colors.ink,
      borderRadius: radii.card,
      backgroundColor: colors.surface,
    },
    reconnectText: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.secondary,
      color: colors.ink,
      textAlign: 'center',
    },
    table: {
      gap: 8,
    },
    trainingNote: {
      fontFamily: fonts.body,
      fontSize: fontSizes.body,
      color: colors.inkMuted,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      minHeight: 44,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderWidth: 2,
      borderColor: colors.ink,
      borderRadius: radii.card,
      backgroundColor: colors.background,
    },
    rowEmote: {
      flexShrink: 0,
    },
    winnerRow: {
      borderColor: palette.yellowOffset,
      backgroundColor: colors.surface,
    },
    name: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.body,
      color: colors.ink,
      flexShrink: 1,
    },
    score: {
      fontFamily: fonts.display,
      fontSize: 18,
      color: colors.ink,
    },
    actions: {
      gap: 10,
    },
  });
}

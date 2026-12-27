import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, SlideInDown } from 'react-native-reanimated';
import { cardPoints } from '@uno/engine';

import { CardView } from '@/components/CardView';
import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import type { ResultSummary } from '@/game/results';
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

export interface RoundResultSheetProps {
  summary: ResultSummary;
  isHost: boolean;
  disabled?: boolean;
  reconnectText?: string | null;
  onMenu(): void;
  onRequestLeave(): void;
  onNextRound(): void;
  onBackToLobby(): void;
}

export function RoundResultSheet({
  summary,
  isHost,
  disabled = false,
  reconnectText = null,
  onMenu,
  onRequestLeave,
  onNextRound,
  onBackToLobby,
}: RoundResultSheetProps) {
  const reducedMotion = useReducedMotion();
  const styles = useThemedStyles(createStyles);
  return (
    <Modal
      animationType="none"
      onRequestClose={onRequestLeave}
      testID="round-result-modal"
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
            reducedMotion ? undefined : SlideInDown.duration(durations.normal)
          }
          style={styles.sheetWrap}
        >
          <PaperPanel style={styles.sheet}>
            <View style={styles.body}>
              <View style={styles.headerRow}>
                <Text accessibilityRole="header" style={styles.headline}>
                  {summary.winnerName} wins the round
                </Text>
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
              <Text style={styles.points}>+{summary.roundPoints} points</Text>

              <ScrollView
                contentContainerStyle={styles.rows}
                showsVerticalScrollIndicator={false}
                style={styles.rowsScroll}
              >
                {summary.rows.map((row, index) => (
                  <Animated.View
                    key={row.playerId}
                    entering={
                      reducedMotion
                        ? undefined
                        : FadeInDown.delay(index * 60).duration(
                            durations.normal,
                          )
                    }
                    testID={`result-row-${row.playerId}`}
                    style={[styles.row, row.isWinner && styles.winnerRow]}
                  >
                    <View style={styles.rowHeader}>
                      <Text style={styles.rowName}>{row.name}</Text>
                      <Text style={styles.rowTotal}>{row.totalScore} total</Text>
                    </View>
                    {row.remainingCards.length > 0 ? (
                      <View style={styles.cardsRow}>
                        {row.remainingCards.map((card, index) => (
                          <View
                            key={`${card.id}-${index}`}
                            style={styles.miniCard}
                          >
                            <CardView card={card} size="mini" />
                            <Text style={styles.miniPoints}>
                              {cardPoints(card)} pts
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : null}
                    <Text style={styles.rowHandPoints}>
                      {row.handPoints} pts
                    </Text>
                  </Animated.View>
                ))}
              </ScrollView>

              {reconnectText != null ? (
                <View testID="result-reconnect-banner" style={styles.reconnectBanner}>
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
                  label="Next round"
                  onPress={onNextRound}
                  disabled={disabled}
                />
                {isHost ? (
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
      gap: 10,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 8,
    },
    headline: {
      flex: 1,
      fontFamily: fonts.display,
      fontSize: 22,
      color: colors.ink,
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
    points: {
      fontFamily: fonts.display,
      fontSize: 18,
      color: palette.ink,
      backgroundColor: palette.yellow,
      alignSelf: 'flex-start',
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: radii.pill,
      overflow: 'hidden',
    },
    rowsScroll: {
      maxHeight: 360,
    },
    rows: {
      gap: 8,
    },
    row: {
      padding: 10,
      gap: 6,
      borderWidth: 2,
      borderColor: colors.ink,
      borderRadius: radii.card,
      backgroundColor: colors.background,
    },
    winnerRow: {
      borderColor: palette.yellowOffset,
    },
    rowHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    rowName: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.body,
      color: colors.ink,
      flexShrink: 1,
    },
    rowTotal: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.secondary,
      color: colors.ink,
    },
    cardsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'flex-end',
      gap: 8,
    },
    miniCard: {
      alignItems: 'center',
      gap: 2,
    },
    miniPoints: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.micro,
      color: colors.inkMuted,
    },
    rowHandPoints: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.secondary,
      color: colors.ink,
    },
    actions: {
      gap: 10,
      marginTop: 4,
    },
  });
}

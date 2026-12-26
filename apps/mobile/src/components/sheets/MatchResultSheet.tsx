import { Modal, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, SlideInDown } from 'react-native-reanimated';

import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import type { ResultRow, ResultSummary } from '@/game/results';
import { durations } from '@/theme/motion';
import { fonts, fontSizes, palette, radii } from '@/theme/tokens';
import { useReducedMotion } from '@/theme/useReducedMotion';

export interface MatchResultSheetProps {
  summary: ResultSummary;
  isHost: boolean;
  disabled?: boolean;
  onRematch(): void;
  onBackToLobby(): void;
}

function scoreForRow(row: ResultRow, summary: ResultSummary): number {
  if (!summary.isSingleRound) {
    return row.totalScore;
  }
  return row.isWinner ? summary.roundPoints : row.handPoints;
}

export function MatchResultSheet({
  summary,
  isHost,
  disabled = false,
  onRematch,
  onBackToLobby,
}: MatchResultSheetProps) {
  const reducedMotion = useReducedMotion();
  const headline = summary.isSingleRound
    ? `${summary.winnerName} wins!`
    : `${summary.winnerName} wins the match!`;

  return (
    <Modal
      animationType="none"
      onRequestClose={() => {}}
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
              <Text accessibilityRole="header" style={styles.headline}>
                {headline}
              </Text>

              <View style={styles.table}>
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
                    testID={`match-row-${row.playerId}`}
                    style={[styles.row, row.isWinner && styles.winnerRow]}
                  >
                    <Text style={styles.name}>{row.name}</Text>
                    <Text style={styles.score}>
                      {scoreForRow(row, summary)} pts
                    </Text>
                  </Animated.View>
                ))}
              </View>

              <View style={styles.actions}>
                <InkButton
                  label="Rematch"
                  onPress={onRematch}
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

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    padding: 12,
    backgroundColor: palette.inkMuted,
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
  headline: {
    fontFamily: fonts.display,
    fontSize: 24,
    color: palette.ink,
  },
  table: {
    gap: 8,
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
    borderColor: palette.ink,
    borderRadius: radii.card,
    backgroundColor: palette.paper,
  },
  winnerRow: {
    borderColor: palette.yellowOffset,
    backgroundColor: palette.cream,
  },
  name: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.body,
    color: palette.ink,
    flexShrink: 1,
  },
  score: {
    fontFamily: fonts.display,
    fontSize: 18,
    color: palette.ink,
  },
  actions: {
    gap: 10,
  },
});

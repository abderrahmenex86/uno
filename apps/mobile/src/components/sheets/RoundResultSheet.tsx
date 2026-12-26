import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { cardPoints } from '@uno/engine';

import { CardView } from '@/components/CardView';
import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import type { ResultSummary } from '@/game/results';
import { fonts, fontSizes, palette, radii } from '@/theme/tokens';

export interface RoundResultSheetProps {
  summary: ResultSummary;
  isHost: boolean;
  onNextRound(): void;
  onBackToLobby(): void;
}

export function RoundResultSheet({
  summary,
  isHost,
  onNextRound,
  onBackToLobby,
}: RoundResultSheetProps) {
  return (
    <Modal
      animationType="slide"
      onRequestClose={() => {}}
      transparent
      visible
    >
      <View
        accessibilityViewIsModal
        testID="sheet-backdrop"
        style={styles.backdrop}
      >
        <View style={styles.sheetWrap}>
          <PaperPanel style={styles.sheet}>
            <View style={styles.body}>
              <Text accessibilityRole="header" style={styles.headline}>
                {summary.winnerName} wins the round
              </Text>
              <Text style={styles.points}>+{summary.roundPoints} points</Text>

              <ScrollView
                contentContainerStyle={styles.rows}
                showsVerticalScrollIndicator={false}
                style={styles.rowsScroll}
              >
                {summary.rows.map((row) => (
                  <View
                    key={row.playerId}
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
                  </View>
                ))}
              </ScrollView>

              <View style={styles.actions}>
                <InkButton label="Next round" onPress={onNextRound} />
                {isHost ? (
                  <InkButton
                    label="Back to lobby"
                    onPress={onBackToLobby}
                    variant="secondary"
                  />
                ) : null}
              </View>
            </View>
          </PaperPanel>
        </View>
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
    gap: 10,
  },
  headline: {
    fontFamily: fonts.display,
    fontSize: 22,
    color: palette.ink,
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
    borderColor: palette.ink,
    borderRadius: radii.card,
    backgroundColor: palette.paper,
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
    color: palette.ink,
    flexShrink: 1,
  },
  rowTotal: {
    fontFamily: fonts.bodySemi,
    fontSize: fontSizes.secondary,
    color: palette.ink,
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
    color: palette.inkMuted,
  },
  rowHandPoints: {
    fontFamily: fonts.bodySemi,
    fontSize: fontSizes.secondary,
    color: palette.ink,
  },
  actions: {
    gap: 10,
    marginTop: 4,
  },
});

import { Modal, StyleSheet, Text, View } from 'react-native';

import { CardView } from '@/components/CardView';
import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import { cardLabel } from '@/game/cards';
import type { ChallengeReveal } from '@/store/session';
import { fonts, fontSizes, palette, radii } from '@/theme/tokens';

export interface ChallengeRevealModalProps {
  reveal: ChallengeReveal | null;
  sourceName: string;
  onClose(): void;
}

export function ChallengeRevealModal({
  reveal,
  sourceName,
  onClose,
}: ChallengeRevealModalProps) {
  if (reveal === null) {
    return null;
  }

  const verdict = reveal.guilty
    ? `Guilty — ${sourceName} draws 4`
    : 'Innocent — you draw 6';

  return (
    <Modal
      animationType="fade"
      onRequestClose={() => {}}
      transparent
      visible
    >
      <View accessibilityViewIsModal style={styles.backdrop}>
        <View style={styles.panelWrap}>
          <PaperPanel style={styles.panel}>
            <View style={styles.body}>
              <Text accessibilityRole="header" style={styles.title}>
                Challenge!
              </Text>
              <Text style={styles.verdict}>{verdict}</Text>
              <View style={styles.cards}>
                {reveal.revealedHand.map((card) => {
                  const highlighted =
                    reveal.guilty &&
                    card.kind !== 'wild' &&
                    card.kind !== 'wild4';
                  return (
                    <View
                      key={card.id}
                      accessible
                      accessibilityRole="image"
                      accessibilityLabel={cardLabel(card)}
                      testID={`reveal-card-${card.id}`}
                      style={[
                        styles.cardWrap,
                        highlighted ? styles.cardHighlight : null,
                      ]}
                    >
                      <CardView card={card} size="hand" accessible={false} />
                    </View>
                  );
                })}
              </View>
              <InkButton label="Continue" onPress={onClose} />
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
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    backgroundColor: palette.inkMuted,
  },
  panelWrap: {
    width: '100%',
    maxWidth: 380,
  },
  panel: {
    width: '100%',
  },
  body: {
    padding: 18,
    gap: 12,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 24,
    color: palette.ink,
  },
  verdict: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.body,
    color: palette.ink,
  },
  cards: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingVertical: 4,
  },
  cardWrap: {
    padding: 3,
    borderRadius: radii.card + 2,
    borderWidth: 3,
    borderColor: 'transparent',
  },
  cardHighlight: {
    borderColor: palette.yellow,
  },
});

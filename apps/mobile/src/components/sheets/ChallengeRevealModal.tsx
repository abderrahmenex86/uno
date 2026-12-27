import { Modal, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { CardView } from '@/components/CardView';
import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import { cardLabel } from '@/game/cards';
import type { ChallengeReveal } from '@/store/session';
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
  const reducedMotion = useReducedMotion();
  const styles = useThemedStyles(createStyles);
  if (reveal === null) {
    return null;
  }

  const verdict = reveal.guilty
    ? `Guilty — ${sourceName} draws 4`
    : 'Innocent — you draw 6';

  return (
    <Modal
      animationType="none"
      onRequestClose={() => {}}
      transparent
      visible
    >
      <View accessibilityViewIsModal style={styles.backdrop}>
        <Animated.View
          entering={reducedMotion ? undefined : FadeIn.duration(durations.normal)}
          style={styles.panelWrap}
        >
          <PaperPanel style={styles.panel}>
            <View style={styles.body}>
              <Text accessibilityRole="header" style={styles.title}>
                Challenge!
              </Text>
              <Text style={styles.verdict}>{verdict}</Text>
              <View style={styles.cards}>
                {reveal.revealedHand.map((card, index) => {
                  const highlighted =
                    reveal.guilty &&
                    card.kind !== 'wild' &&
                    card.kind !== 'wild4';
                  return (
                    <Animated.View
                      key={card.id}
                      accessible
                      accessibilityRole="image"
                      accessibilityLabel={cardLabel(card)}
                      entering={
                        reducedMotion
                          ? undefined
                          : FadeInDown.delay(index * 60).duration(
                              durations.normal,
                            )
                      }
                      testID={`reveal-card-${card.id}`}
                      style={[
                        styles.cardWrap,
                        highlighted ? styles.cardHighlight : null,
                      ]}
                    >
                      <CardView card={card} size="hand" accessible={false} />
                    </Animated.View>
                  );
                })}
              </View>
              <InkButton label="Continue" onPress={onClose} />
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
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 20,
      backgroundColor: colors.scrim,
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
      color: colors.ink,
    },
    verdict: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.body,
      color: colors.ink,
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
      borderColor: palette.cream,
    },
    cardHighlight: {
      borderColor: palette.yellow,
    },
  });
}

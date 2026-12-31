import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import type { SeerPlayerHand } from '@uno/protocol';

import { CardView } from '@/components/CardView';
import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import { durations } from '@/theme/motion';
import { fonts, fontSizes, type ThemeColors } from '@/theme/tokens';
import { useReducedMotion } from '@/theme/useReducedMotion';
import { useThemedStyles } from '@/theme/useTheme';

export interface SeerRevealModalProps {
  players: SeerPlayerHand[] | null;
  onClose(): void;
}

export function SeerRevealModal({ players, onClose }: SeerRevealModalProps) {
  const reducedMotion = useReducedMotion();
  const styles = useThemedStyles(createStyles);
  if (players === null || players.length === 0) {
    return null;
  }

  return (
    <Modal
      animationType="none"
      onRequestClose={onClose}
      testID="seer-reveal-modal"
      transparent
      visible
    >
      <View
        accessibilityViewIsModal
        testID="seer-reveal-backdrop"
        style={styles.backdrop}
      >
        <Animated.View
          entering={
            reducedMotion ? undefined : FadeIn.duration(durations.normal)
          }
          style={styles.panelWrap}
        >
          <PaperPanel style={styles.panel}>
            <View style={styles.body}>
              <Text accessibilityRole="header" style={styles.title}>
                Seer
              </Text>
              <ScrollView
                contentContainerStyle={styles.list}
                showsVerticalScrollIndicator={false}
                style={styles.scroll}
                testID="seer-reveal-scroll"
              >
                {players.map((player) => (
                  <View
                    key={player.playerId}
                    testID={`seer-player-${player.playerId}`}
                    style={styles.playerBlock}
                  >
                    <Text style={styles.playerName}>{player.name}</Text>
                    {player.cards.length === 0 ? (
                      <Text style={styles.emptyHand}>No cards</Text>
                    ) : (
                      <View style={styles.cards}>
                        {player.cards.map((card) => (
                          <CardView
                            key={card.id}
                            card={card}
                            size="mini"
                            testID={`seer-card-${card.id}`}
                          />
                        ))}
                      </View>
                    )}
                  </View>
                ))}
              </ScrollView>
              <InkButton label="Close" onPress={onClose} />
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
    scroll: {
      maxHeight: 320,
    },
    list: {
      gap: 12,
    },
    playerBlock: {
      gap: 6,
    },
    playerName: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.body,
      color: colors.ink,
    },
    cards: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
    },
    emptyHand: {
      fontFamily: fonts.body,
      fontSize: fontSizes.secondary,
      color: colors.inkMuted,
    },
  });
}

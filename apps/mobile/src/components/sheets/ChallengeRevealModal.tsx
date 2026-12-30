import { Modal, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import type { ChallengeReveal } from '@/store/session';
import { durations } from '@/theme/motion';
import {
  fonts,
  fontSizes,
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
  });
}

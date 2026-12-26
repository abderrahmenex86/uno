import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';

import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import { durations } from '@/theme/motion';
import { fonts, palette, radii, shadows } from '@/theme/tokens';
import { useReducedMotion } from '@/theme/useReducedMotion';

export interface SwapTarget {
  id: string;
  name: string;
  cardCount: number;
}

export interface SwapTargetSheetProps {
  visible: boolean;
  targets: readonly SwapTarget[];
  onPick(playerId: string): void;
  onDismiss(): void;
}

export function SwapTargetSheet({
  visible,
  targets,
  onPick,
  onDismiss,
}: SwapTargetSheetProps) {
  const reducedMotion = useReducedMotion();
  if (!visible) {
    return null;
  }

  return (
    <Modal
      animationType="none"
      onRequestClose={onDismiss}
      transparent
      visible={visible}
    >
      <View accessibilityViewIsModal style={styles.backdrop}>
        <Pressable
          accessible={false}
          onPress={onDismiss}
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
                Swap hands with…
              </Text>
              <View style={styles.targetList}>
                {targets.map((target) => (
                  <View key={target.id} style={styles.targetWrap}>
                    <View
                      pointerEvents="none"
                      style={[
                        styles.targetShadow,
                        {
                          transform: [
                            { translateX: shadows.button.dx },
                            { translateY: shadows.button.dy },
                          ],
                        },
                      ]}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${target.name}, ${target.cardCount} cards`}
                      onPress={() => onPick(target.id)}
                      style={styles.targetButton}
                    >
                      <Text style={styles.targetName}>{target.name}</Text>
                      <Text style={styles.targetCount}>
                        {target.cardCount} cards
                      </Text>
                    </Pressable>
                  </View>
                ))}
              </View>
              <InkButton
                label="Cancel"
                onPress={onDismiss}
                variant="secondary"
              />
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
  title: {
    fontFamily: fonts.bodyBold,
    fontSize: 19,
    color: palette.ink,
  },
  targetList: {
    gap: 10,
  },
  targetWrap: {
    position: 'relative',
  },
  targetShadow: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: radii.button,
    backgroundColor: palette.ink,
  },
  targetButton: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderWidth: 2,
    borderColor: palette.ink,
    borderRadius: radii.button,
    backgroundColor: palette.cream,
  },
  targetName: {
    fontFamily: fonts.bodyBold,
    fontSize: 17,
    color: palette.ink,
    flexShrink: 1,
  },
  targetCount: {
    fontFamily: fonts.bodySemi,
    fontSize: 15,
    color: palette.inkMuted,
  },
});

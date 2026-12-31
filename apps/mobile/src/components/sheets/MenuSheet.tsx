import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import type { RoomPhase, RoomView } from '@uno/protocol';

import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import { SoundToggle } from '@/components/SoundToggle';
import { ThemeToggle } from '@/components/ThemeToggle';
import { rulesInPlay } from '@/game/rules';
import { durations } from '@/theme/motion';
import {
  fonts,
  fontSizes,
  radii,
  shadows,
  type ThemeColors,
} from '@/theme/tokens';
import { useReducedMotion } from '@/theme/useReducedMotion';
import { useThemedStyles } from '@/theme/useTheme';

export interface MenuSheetProps {
  visible: boolean;
  view: RoomView;
  onCopyCode(): void;
  onRemovePlayer(playerId: string): void;
  onBackToLobby(): void;
  onForfeit(): void;
  onLeave(): void;
  onCloseRoom(): void;
  onDismiss(): void;
  seerCount: number;
  onUseSeer(): void;
  disabled?: boolean;
  training?: boolean;
}

const REMOVABLE_PHASES: readonly RoomPhase[] = [
  'playing',
  'roundOver',
  'matchOver',
];

export function MenuSheet({
  visible,
  view,
  onCopyCode,
  onRemovePlayer,
  onBackToLobby,
  onForfeit,
  onLeave,
  onCloseRoom,
  onDismiss,
  seerCount,
  onUseSeer,
  disabled = false,
  training = false,
}: MenuSheetProps) {
  const reducedMotion = useReducedMotion();
  const styles = useThemedStyles(createStyles);
  if (!visible) {
    return null;
  }

  const rules = rulesInPlay(view.settings);
  const showRemoveRows =
    view.you.isHost && REMOVABLE_PHASES.includes(view.phase);
  const offlinePlayers = view.players.filter(
    (player) => !player.online && player.id !== view.you.id,
  );
  const showBackToLobby = view.phase === 'matchOver';
  const showForfeit = !training && view.phase === 'playing';
  const showItems =
    !disabled && !training && view.phase === 'playing' && seerCount > 0;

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
            <ScrollView
              contentContainerStyle={styles.body}
              showsVerticalScrollIndicator={false}
              style={styles.scroll}
            >
              <Text accessibilityRole="header" style={styles.title}>
                Menu
              </Text>

              {training ? null : (
                <View style={styles.codeSection}>
                  <Text style={styles.codeLabel}>Room code</Text>
                  <View style={styles.codeWrap}>
                    <View
                      pointerEvents="none"
                      style={[
                        styles.codeShadow,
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
                      accessibilityLabel={`Copy room code ${view.code}`}
                      onPress={onCopyCode}
                      style={styles.codeButton}
                    >
                      <Text style={styles.codeText}>{view.code}</Text>
                      <Text style={styles.codeHint}>Tap to copy</Text>
                    </Pressable>
                  </View>
                </View>
              )}

              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Rules in play</Text>
                <View style={styles.rulesList}>
                  {rules.map((rule) => (
                    <Text key={rule} style={styles.ruleLine}>
                      {rule}
                    </Text>
                  ))}
                </View>
              </View>

              {showItems ? (
                <View style={styles.section}>
                  <Text style={styles.sectionTitle}>Items</Text>
                  <View style={styles.actionList}>
                    <InkButton
                      label={`Use Seer (${seerCount})`}
                      accessibilityLabel="Use Seer"
                      onPress={() => {
                        if (!disabled) {
                          onUseSeer();
                        }
                      }}
                      variant="secondary"
                      disabled={disabled}
                    />
                  </View>
                </View>
              ) : null}

              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Appearance</Text>
                <ThemeToggle />
                <SoundToggle />
              </View>

              {!training && showRemoveRows && offlinePlayers.length > 0 ? (
                <View style={styles.section}>
                  <Text style={styles.sectionTitle}>Offline players</Text>
                  <View style={styles.actionList}>
                    {offlinePlayers.map((player) => (
                      <InkButton
                        key={player.id}
                        label={`Remove ${player.name}`}
                        onPress={() => onRemovePlayer(player.id)}
                        variant="secondary"
                        disabled={disabled}
                      />
                    ))}
                  </View>
                </View>
              ) : null}

              <View style={styles.actionList}>
                {!training && showBackToLobby ? (
                  <InkButton
                    label="Back to lobby"
                    onPress={onBackToLobby}
                    variant="secondary"
                    disabled={disabled}
                  />
                ) : null}
                {showForfeit ? (
                  <InkButton
                    label="Forfeit"
                    onPress={onForfeit}
                    variant="secondary"
                    disabled={disabled}
                  />
                ) : null}
                <InkButton
                  label={training ? 'Leave training' : 'Leave room'}
                  onPress={onLeave}
                  variant="secondary"
                  disabled={disabled}
                />
                {!training && view.you.isHost ? (
                  <InkButton
                    label="Close room"
                    onPress={onCloseRoom}
                    variant="secondary"
                    disabled={disabled}
                  />
                ) : null}
              </View>
            </ScrollView>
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
    codeSection: {
      gap: 6,
    },
    codeLabel: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.secondary,
      color: colors.inkMuted,
    },
    codeWrap: {
      position: 'relative',
    },
    codeShadow: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      borderRadius: radii.button,
      backgroundColor: colors.shadow,
    },
    codeButton: {
      minHeight: 52,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderWidth: 2,
      borderColor: colors.ink,
      borderRadius: radii.button,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
    },
    codeText: {
      fontFamily: fonts.display,
      fontSize: 26,
      letterSpacing: 2,
      color: colors.ink,
    },
    codeHint: {
      fontFamily: fonts.body,
      fontSize: fontSizes.micro,
      color: colors.inkMuted,
    },
    section: {
      gap: 8,
    },
    sectionTitle: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.body,
      color: colors.ink,
    },
    rulesList: {
      gap: 4,
    },
    ruleLine: {
      fontFamily: fonts.body,
      fontSize: fontSizes.body,
      color: colors.ink,
    },
    actionList: {
      gap: 10,
    },
  });
}

import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import {
  BackHandler,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  type RoomPlayerInfo,
  type RoomView,
  type RulesConfigPatch,
} from '@uno/protocol';
import { useStore } from 'zustand';

import { AvatarDisc } from '@/components/AvatarDisc';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import { RulesPanel } from '@/components/RulesPanel';
import { officialRulesPatch } from '@/game/rules';
import { reconnectPrompt } from '@/game/derive';
import { useSession, type SessionStore } from '@/store/session';
import { PaperBackground } from '@/theme/PaperBackground';
import {
  fonts,
  fontSizes,
  palette,
  radii,
  shadows,
  type ThemeColors,
} from '@/theme/tokens';
import { useThemedStyles } from '@/theme/useTheme';

export interface LobbyViewProps {
  view: RoomView;
  onCopyCode(): void;
  onShare(): void;
  onUpdateSettings(patch: RulesConfigPatch): void;
  onResetRules(): void;
  onRemovePlayer(playerId: string): void;
  onStartGame(): void;
  onLeave(): void;
  disconnectedText?: string | null;
}

const SCORING_NOTE =
  'First to 500: the winner of each round scores the cards left in every other hand. First to 500 points wins the match.';

interface HeaderActionProps {
  label: string;
  accessibilityLabel?: string;
  disabled?: boolean;
  onPress(): void;
}

function HeaderAction({
  label,
  accessibilityLabel,
  disabled = false,
  onPress,
}: HeaderActionProps) {
  const styles = useThemedStyles(createStyles);
  const [pressed, setPressed] = useState(false);

  return (
    <View style={styles.headerButtonWrap}>
      <View
        pointerEvents="none"
        style={[
          styles.headerButtonShadow,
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
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => {
          if (!disabled) {
            onPress();
          }
        }}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        style={[
          styles.headerButton,
          disabled && styles.disabledControl,
          pressed && !disabled
            ? {
                transform: [
                  { translateX: shadows.button.dx },
                  { translateY: shadows.button.dy },
                ],
              }
            : null,
        ]}
      >
        <Text style={styles.headerButtonText}>{label}</Text>
      </Pressable>
    </View>
  );
}

export function LobbyView({
  view,
  onCopyCode,
  onShare,
  onUpdateSettings,
  onResetRules,
  onRemovePlayer,
  onStartGame,
  onLeave,
  disconnectedText = null,
}: LobbyViewProps) {
  const styles = useThemedStyles(createStyles);
  const [pendingRemove, setPendingRemove] = useState<RoomPlayerInfo | null>(
    null,
  );
  const [confirmLeave, setConfirmLeave] = useState(false);
  const disconnected = disconnectedText != null;

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        setConfirmLeave(true);
        return true;
      },
    );
    return () => {
      subscription.remove();
    };
  }, []);

  const canStart =
    view.players.length >= MIN_PLAYERS &&
    view.players.length <= MAX_PLAYERS;
  const emptySlots = Math.max(0, MAX_PLAYERS - view.players.length);

  const confirmRemove = () => {
    if (pendingRemove !== null) {
      const playerId = pendingRemove.id;
      setPendingRemove(null);
      onRemovePlayer(playerId);
    }
  };

  const confirmLeaveAction = () => {
    setConfirmLeave(false);
    onLeave();
  };

  return (
    <PaperBackground>
      <SafeAreaView
        edges={['top', 'bottom', 'left', 'right']}
        style={styles.safeArea}
      >
        <View style={styles.header}>
          <HeaderAction label="Back" onPress={() => setConfirmLeave(true)} />

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Copy room code ${view.code}`}
            accessibilityState={{ disabled: disconnected }}
            disabled={disconnected}
            onPress={() => {
              if (!disconnected) {
                onCopyCode();
              }
            }}
            style={[styles.codeButton, disconnected && styles.disabledControl]}
          >
            <Text style={styles.codeText}>{view.code}</Text>
            <Text style={styles.codeHint}>Tap to copy</Text>
          </Pressable>

          <HeaderAction
            accessibilityLabel="Share room code"
            label="Share"
            disabled={disconnected}
            onPress={onShare}
          />
        </View>

        {disconnectedText != null ? (
          <View
            accessibilityRole="alert"
            style={styles.reconnectBanner}
            testID="lobby-reconnect-banner"
          >
            <Text accessibilityLiveRegion="polite" style={styles.reconnectText}>
              {disconnectedText}
            </Text>
          </View>
        ) : null}

        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <PaperPanel>
            <View style={styles.playerList}>
              {view.players.map((player, index) => {
                const canRemove =
                  view.you.isHost && player.id !== view.you.id;
                const rowStyle = [
                  styles.playerRow,
                  !player.online && styles.offlineRow,
                ];
                const content = (
                  <>
                    <AvatarDisc
                      name={player.name}
                      tintIndex={index}
                      online={player.online}
                      showPresence
                    />
                    <View style={styles.playerInfo}>
                      <View style={styles.playerNameRow}>
                        <Text numberOfLines={1} style={styles.playerName}>
                          {player.name}
                        </Text>
                        {player.isHost ? (
                          <View style={styles.hostTag}>
                            <Text style={styles.hostTagText}>Host</Text>
                          </View>
                        ) : null}
                      </View>
                      <Text style={styles.presenceText}>
                        {player.online ? 'online' : 'offline'}
                      </Text>
                    </View>
                  </>
                );

                if (canRemove) {
                  return (
                    <Pressable
                      key={player.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${player.name}`}
                      accessibilityState={{ disabled: disconnected }}
                      disabled={disconnected}
                      onPress={() => {
                        if (!disconnected) {
                          setPendingRemove(player);
                        }
                      }}
                      style={({ pressed }) => [
                        ...rowStyle,
                        disconnected && styles.disabledControl,
                        pressed && styles.playerRowPressed,
                      ]}
                    >
                      {content}
                    </Pressable>
                  );
                }

                return (
                  <View key={player.id} style={rowStyle}>
                    {content}
                  </View>
                );
              })}

              {Array.from({ length: emptySlots }, (_, index) => (
                <View
                  key={`empty-slot-${index}`}
                  style={styles.emptySlot}
                >
                  <Text style={styles.emptySlotText}>
                    Waiting for a player…
                  </Text>
                </View>
              ))}
            </View>
          </PaperPanel>

          <RulesPanel
            settings={view.settings}
            isHost={view.you.isHost}
            disabled={disconnected}
            onChange={onUpdateSettings}
            onReset={onResetRules}
          />

          {view.settings.matchMode === 'to500' ? (
            <Text style={styles.scoringNote}>{SCORING_NOTE}</Text>
          ) : null}
        </ScrollView>

        <View style={styles.footer}>
          {view.you.isHost ? (
            <View style={styles.startBlock}>
              <InkButton
                disabled={!canStart || disconnected}
                label="Start game"
                onPress={onStartGame}
              />
              {!canStart ? (
                <Text style={styles.hint}>Need 2–4 players</Text>
              ) : null}
            </View>
          ) : (
            <Text style={styles.waitingText}>
              Waiting for the host to start…
            </Text>
          )}
          <InkButton
            label="Leave room"
            onPress={() => setConfirmLeave(true)}
            variant="secondary"
          />
        </View>
      </SafeAreaView>

      <ConfirmDialog
        confirmLabel="Remove"
        destructive
        message="They will be removed from the room."
        onCancel={() => setPendingRemove(null)}
        onConfirm={confirmRemove}
        title={
          pendingRemove !== null ? `Remove ${pendingRemove.name}?` : ''
        }
        visible={pendingRemove !== null}
      />

      <ConfirmDialog
        confirmLabel="Leave"
        destructive
        message="You can rejoin with this code while your seat is still open."
        onCancel={() => setConfirmLeave(false)}
        onConfirm={confirmLeaveAction}
        title="Leave the room?"
        visible={confirmLeave}
      />
    </PaperBackground>
  );
}

export function LobbyScreen({
  store = useSession,
}: {
  store?: SessionStore;
}) {
  const view = useStore(store, (state) => state.view);
  const status = useStore(store, (state) => state.status);
  const synced = useStore(store, (state) => state.synced);
  const statusSince = useStore(store, (state) => state.statusSince);
  const [now, setNow] = useState(() => Date.now());
  const connected = status === 'open' && synced;

  useEffect(() => {
    if (connected || statusSince === null) {
      return undefined;
    }
    setNow(Date.now());
    const interval = setInterval(() => {
      setNow(Date.now());
    }, 500);
    return () => {
      clearInterval(interval);
    };
  }, [connected, statusSince]);

  if (view === null || view.phase !== 'lobby') {
    return null;
  }

  const elapsed = statusSince === null ? 0 : Math.max(0, now - statusSince);
  const disconnectedText = connected ? null : reconnectPrompt(elapsed);

  const handleCopyCode = () => {
    Clipboard.setStringAsync(view.code)
      .then(() => {
        store.getState().toast('Room code copied');
      })
      .catch(() => {});
  };

  const handleShare = () => {
    void Share.share({
      message: `Join my UNO table — code ${view.code}`,
    }).catch(() => {});
  };

  return (
    <LobbyView
      view={view}
      disconnectedText={disconnectedText}
      onCopyCode={handleCopyCode}
      onShare={handleShare}
      onUpdateSettings={(patch) => store.getState().updateSettings(patch)}
      onResetRules={() =>
        store.getState().updateSettings(officialRulesPatch())
      }
      onRemovePlayer={(playerId) => store.getState().removePlayer(playerId)}
      onStartGame={() => store.getState().startGame()}
      onLeave={() => store.getState().leaveRoom()}
    />
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    safeArea: {
      flex: 1,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 16,
      paddingTop: 8,
      paddingBottom: 10,
    },
    headerButtonWrap: {
      position: 'relative',
    },
    headerButtonShadow: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      borderRadius: radii.button,
      backgroundColor: colors.secondaryShadow,
    },
    headerButton: {
      minHeight: 44,
      minWidth: 44,
      paddingHorizontal: 12,
      borderRadius: radii.button,
      borderWidth: 2,
      borderColor: colors.secondaryBorder,
      backgroundColor: colors.secondaryFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerButtonText: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.body,
      color: colors.secondaryLabel,
    },
    codeButton: {
      flex: 1,
      minHeight: 48,
      paddingHorizontal: 6,
      paddingVertical: 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    codeText: {
      fontFamily: fonts.display,
      fontSize: 30,
      letterSpacing: 2,
      color: colors.ink,
      textAlign: 'center',
    },
    codeHint: {
      fontFamily: fonts.body,
      fontSize: fontSizes.micro,
      color: colors.inkMuted,
    },
    content: {
      paddingHorizontal: 16,
      paddingTop: 4,
      paddingBottom: 20,
      gap: 16,
    },
    reconnectBanner: {
      marginHorizontal: 16,
      marginBottom: 10,
      paddingHorizontal: 12,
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
    disabledControl: {
      opacity: 0.5,
    },
    playerList: {
      padding: 12,
      gap: 8,
    },
    playerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 56,
      paddingHorizontal: 8,
      paddingVertical: 6,
      borderRadius: radii.card,
    },
    playerRowPressed: {
      backgroundColor: colors.background,
    },
    offlineRow: {
      opacity: 0.55,
    },
    playerInfo: {
      flex: 1,
      gap: 2,
    },
    playerNameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    playerName: {
      flexShrink: 1,
      fontFamily: fonts.bodySemi,
      fontSize: 16,
      color: colors.ink,
    },
    hostTag: {
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: radii.pill,
      borderWidth: 2,
      borderColor: palette.ink,
      backgroundColor: palette.yellow,
    },
    hostTagText: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.micro,
      color: palette.ink,
    },
    presenceText: {
      fontFamily: fonts.body,
      fontSize: fontSizes.micro,
      color: colors.inkMuted,
    },
    emptySlot: {
      minHeight: 56,
      paddingHorizontal: 12,
      paddingVertical: 12,
      borderRadius: radii.card,
      borderWidth: 2,
      borderStyle: 'dashed',
      borderColor: colors.inkMuted,
      backgroundColor: colors.background,
      alignItems: 'center',
      justifyContent: 'center',
    },
    emptySlotText: {
      fontFamily: fonts.body,
      fontSize: fontSizes.body,
      color: colors.inkMuted,
      textAlign: 'center',
    },
    scoringNote: {
      fontFamily: fonts.body,
      fontSize: fontSizes.secondary,
      lineHeight: 18,
      color: colors.inkMuted,
    },
    footer: {
      paddingHorizontal: 16,
      paddingTop: 10,
      paddingBottom: 12,
      gap: 10,
    },
    startBlock: {
      gap: 6,
    },
    hint: {
      fontFamily: fonts.body,
      fontSize: fontSizes.secondary,
      color: colors.inkMuted,
      textAlign: 'center',
    },
    waitingText: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.body,
      color: colors.inkMuted,
      textAlign: 'center',
      paddingVertical: 8,
    },
  });
}

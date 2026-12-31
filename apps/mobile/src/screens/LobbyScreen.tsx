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
  type EmoteId,
  type ItemId,
  type RoomPlayerInfo,
  type RoomView,
  type RulesConfigPatch,
  type ShopItemId,
  type SocialItemId,
} from '@uno/protocol';
import { useStore } from 'zustand';

import { AvatarDisc } from '@/components/AvatarDisc';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmoteBubble } from '@/components/EmoteBubble';
import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import { RulesPanel } from '@/components/RulesPanel';
import { EmoteSheet } from '@/components/sheets/EmoteSheet';
import { ShopSheet } from '@/components/sheets/ShopSheet';
import { UseItemSheet } from '@/components/sheets/UseItemSheet';
import { reconnectPrompt } from '@/game/derive';
import { officialRulesPatch } from '@/game/rules';
import {
  isSocialItem,
  shopItem,
  shopItemName,
  type ShopItemDef,
} from '@/game/shop';
import {
  useSession,
  type ActiveEmote,
  type SessionStore,
} from '@/store/session';
import { useWalletStore } from '@/store/wallet';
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
  points: number;
  inventory: Record<ItemId, number>;
  permanentSpecialBoost: boolean;
  onBuyItem(itemId: ShopItemId): void;
  onActivateBoost(): void;
  onUseItem(itemId: SocialItemId, targetId: string, prompt: string): void;
  onRespondItem(pendingItemId: string, done: boolean): void;
  emotes?: ActiveEmote[];
  onSendEmote?: (emoteId: EmoteId) => boolean;
}

const defaultSendEmote = (): boolean => false;

function latestEmoteFor(
  emotes: readonly ActiveEmote[],
  playerId: string,
): ActiveEmote | null {
  let active: ActiveEmote | null = null;
  for (const emote of emotes) {
    if (emote.playerId === playerId) {
      active = emote;
    }
  }
  return active;
}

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
  points,
  inventory,
  permanentSpecialBoost,
  onBuyItem,
  onActivateBoost,
  onUseItem,
  onRespondItem,
  emotes = [],
  onSendEmote = defaultSendEmote,
}: LobbyViewProps) {
  const styles = useThemedStyles(createStyles);
  const [pendingRemove, setPendingRemove] = useState<RoomPlayerInfo | null>(
    null,
  );
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  const [emoteSheetOpen, setEmoteSheetOpen] = useState(false);
  const [useItem, setUseItem] = useState<ShopItemDef | null>(null);
  const disconnected = disconnectedText != null;

  useEffect(() => {
    if (disconnected) {
      setShopOpen(false);
      setEmoteSheetOpen(false);
      setUseItem(null);
    }
  }, [disconnected]);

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

  const tableBoosted = view.players.some(
    (player) => player.specialBoost || player.permanentSpecialBoost,
  );
  const pendingItems = view.pendingItems ?? [];
  const playerName = (playerId: string): string =>
    view.players.find((player) => player.id === playerId)?.name ?? 'Player';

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
          <View style={styles.walletRow}>
            <Text style={styles.walletPoints} testID="wallet-points">
              {points} pts
            </Text>
            <View style={styles.walletActions}>
              <InkButton
                accessibilityLabel="Emotes"
                disabled={disconnected}
                label="☺"
                onPress={() => setEmoteSheetOpen(true)}
                style={styles.emoteButton}
                testID="lobby-emote-button"
                variant="secondary"
              />
              <InkButton
                accessibilityLabel="Shop"
                disabled={disconnected}
                label="Shop"
                onPress={() => setShopOpen(true)}
                style={styles.shopButton}
                variant="secondary"
              />
            </View>
          </View>

          {tableBoosted ? (
            <View style={styles.boostStatus} testID="table-boost-status">
              <Text style={styles.boostStatusText}>
                Special boost active
              </Text>
            </View>
          ) : null}

          <PaperPanel>
            <View style={styles.playerList}>
              {view.players.map((player, index) => {
                const canRemove =
                  view.you.isHost && player.id !== view.you.id;
                const rowStyle = [
                  styles.playerRow,
                  !player.online && styles.offlineRow,
                ];
                const extraCards = player.nextRoundExtraCards ?? 0;
                const activeEmote = latestEmoteFor(emotes, player.id);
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
                      {extraCards > 0 ? (
                        <View style={styles.extraCardsTag}>
                          <Text style={styles.extraCardsHint}>
                            Starts next round with {7 + extraCards} cards
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </>
                );
                const bubble =
                  activeEmote !== null ? (
                    <View pointerEvents="none" style={styles.rowEmote}>
                      <EmoteBubble
                        key={activeEmote.id}
                        playerId={player.id}
                        playerName={player.name}
                        emoteId={activeEmote.emoteId}
                      />
                    </View>
                  ) : null;

                if (canRemove) {
                  return (
                    <View
                      key={player.id}
                      style={styles.playerRowWrap}
                      testID={`lobby-player-${player.id}`}
                    >
                      <Pressable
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
                      {bubble}
                    </View>
                  );
                }

                return (
                  <View
                    key={player.id}
                    style={[styles.playerRowWrap, ...rowStyle]}
                    testID={`lobby-player-${player.id}`}
                  >
                    {content}
                    {bubble}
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

          {pendingItems.length > 0 ? (
            <View style={styles.pendingSection}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                Pending items
              </Text>
              {pendingItems.map((pending) => {
                const itemName = shopItemName(pending.itemId);
                const isBuyer = pending.buyerId === view.you.id;
                return (
                  <PaperPanel
                    key={pending.id}
                    testID={`pending-item-${pending.id}`}
                  >
                    <View style={styles.pendingBody}>
                      <Text style={styles.pendingTitle}>
                        {`${playerName(pending.buyerId)} → ${playerName(
                          pending.targetId,
                        )} · ${itemName}`}
                      </Text>
                      <Text style={styles.pendingPrompt}>
                        {pending.prompt}
                      </Text>
                      {isBuyer ? (
                        <View style={styles.pendingActions}>
                          <InkButton
                            disabled={disconnected}
                            label="Done"
                            onPress={() => onRespondItem(pending.id, true)}
                          />
                          <InkButton
                            disabled={disconnected}
                            label="Didn't do it"
                            onPress={() => onRespondItem(pending.id, false)}
                            variant="secondary"
                          />
                        </View>
                      ) : null}
                    </View>
                  </PaperPanel>
                );
              })}
            </View>
          ) : null}

          <RulesPanel
            settings={view.settings}
            isHost={view.you.isHost}
            disabled={disconnected}
            onChange={onUpdateSettings}
            onReset={onResetRules}
          />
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

      <ShopSheet
        canUse={!disconnected}
        inventory={inventory}
        onBuy={(itemId) => {
          if (!disconnected) {
            onBuyItem(itemId);
          }
        }}
        onClose={() => setShopOpen(false)}
        onUse={(itemId) => {
          if (!disconnected) {
            const item = shopItem(itemId);
            if (item.kind === 'boost') {
              setShopOpen(false);
              onActivateBoost();
            } else if (isSocialItem(item)) {
              setShopOpen(false);
              setUseItem(item);
            }
          }
        }}
        permanentSpecialBoost={permanentSpecialBoost}
        points={points}
        tableBoosted={tableBoosted}
        visible={shopOpen}
      />

      <EmoteSheet
        visible={emoteSheetOpen}
        disabled={disconnected}
        onPick={(emoteId) => {
          if (!disconnected && onSendEmote(emoteId)) {
            setEmoteSheetOpen(false);
          }
        }}
        onClose={() => setEmoteSheetOpen(false)}
      />

      <UseItemSheet
        item={useItem}
        onClose={() => setUseItem(null)}
        onSend={(targetId, prompt) => {
          if (useItem && !disconnected && isSocialItem(useItem)) {
            onUseItem(useItem.id, targetId, prompt);
          }
          setUseItem(null);
        }}
        targets={view.players.filter((player) => player.id !== view.you.id)}
        visible={useItem !== null}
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
  const emotes = useStore(store, (state) => state.emotes);
  const points = useWalletStore((state) => state.points);
  const inventory = useWalletStore((state) => state.inventory);
  const permanentSpecialBoost = useWalletStore(
    (state) => state.permanentSpecialBoost,
  );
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

  const handleBuyItem = (itemId: ShopItemId) => {
    useWalletStore.getState().buyItem(itemId);
  };

  const handleUseItem = (
    itemId: SocialItemId,
    targetId: string,
    prompt: string,
  ) => {
    const sent = store.getState().useItem(itemId, targetId, prompt);
    if (sent) {
      useWalletStore.getState().consumeItem(itemId);
    }
  };

  const handleRespondItem = (pendingItemId: string, done: boolean) => {
    store.getState().respondItem(pendingItemId, done);
  };

  return (
    <LobbyView
      view={view}
      disconnectedText={disconnectedText}
      points={points}
      inventory={inventory}
      permanentSpecialBoost={permanentSpecialBoost}
      onCopyCode={handleCopyCode}
      onShare={handleShare}
      onUpdateSettings={(patch) => store.getState().updateSettings(patch)}
      onResetRules={() =>
        store.getState().updateSettings(officialRulesPatch())
      }
      onRemovePlayer={(playerId) => store.getState().removePlayer(playerId)}
      onStartGame={() => store.getState().startGame()}
      onLeave={() => store.getState().leaveRoom()}
      onBuyItem={handleBuyItem}
      onActivateBoost={() => store.getState().activateBoost()}
      onUseItem={handleUseItem}
      onRespondItem={handleRespondItem}
      emotes={emotes}
      onSendEmote={(emoteId) => store.getState().sendEmote(emoteId)}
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
    walletRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderWidth: 2,
      borderColor: colors.ink,
      borderRadius: radii.card,
      backgroundColor: colors.surface,
    },
    walletPoints: {
      fontFamily: fonts.bodyBold,
      fontSize: 16,
      color: colors.ink,
    },
    walletActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flexShrink: 0,
    },
    emoteButton: {
      flexShrink: 0,
      minWidth: 48,
    },
    shopButton: {
      flexShrink: 0,
      minWidth: 96,
    },
    boostStatus: {
      alignSelf: 'flex-start',
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderWidth: 2,
      borderColor: colors.ink,
      borderRadius: radii.pill,
      backgroundColor: colors.surface,
    },
    boostStatusText: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.secondary,
      color: colors.ink,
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
    playerRowWrap: {
      position: 'relative',
    },
    playerRow: {
      position: 'relative',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 56,
      paddingHorizontal: 8,
      paddingVertical: 6,
      borderRadius: radii.card,
    },
    rowEmote: {
      position: 'absolute',
      top: -10,
      right: 8,
      zIndex: 10,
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
    extraCardsTag: {
      alignSelf: 'flex-start',
      marginTop: 2,
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: radii.pill,
      borderWidth: 2,
      borderColor: colors.dangerFill,
      backgroundColor: colors.surface,
    },
    extraCardsHint: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.body,
      color: colors.ink,
    },
    pendingSection: {
      gap: 10,
    },
    sectionTitle: {
      fontFamily: fonts.bodyBold,
      fontSize: 16,
      color: colors.ink,
    },
    pendingBody: {
      padding: 12,
      gap: 8,
    },
    pendingTitle: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.body,
      color: colors.ink,
    },
    pendingPrompt: {
      fontFamily: fonts.body,
      fontSize: fontSizes.body,
      color: colors.ink,
    },
    pendingActions: {
      gap: 8,
      marginTop: 2,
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

import {
  isValidRoomCode,
  normalizeDisplayName,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  type ItemId,
  type ShopItemId,
} from '@uno/protocol';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { InkButton } from '@/components/InkButton';
import { PaperPanel } from '@/components/PaperPanel';
import { ShopSheet } from '@/components/sheets/ShopSheet';
import { SoundToggle } from '@/components/SoundToggle';
import { ThemeToggle } from '@/components/ThemeToggle';
import type { SavedRoom } from '@/storage/profile';
import { useProfile } from '@/store/profile';
import { useRulesStore } from '@/store/rules';
import { useSession } from '@/store/session';
import { useWalletStore } from '@/store/wallet';
import { PaperBackground } from '@/theme/PaperBackground';
import { fonts, fontSizes, palette, radii, type ThemeColors } from '@/theme/tokens';
import { useTheme, useThemedStyles } from '@/theme/useTheme';

export interface HomeViewProps {
  initialName: string;
  recentRoom: SavedRoom | null;
  joining: boolean;
  notice: string | null;
  onCreate(name: string): void;
  onJoin(code: string, name: string): void;
  onRejoin(room: SavedRoom, name: string): void;
  onStartTraining(name: string): void;
  onDismissNotice(): void;
  points: number;
  inventory: Record<ItemId, number>;
  permanentSpecialBoost: boolean;
  onBuyItem(itemId: ShopItemId): void;
}

const NAME_ERROR = 'Enter a name (1–16 characters)';

type BusyAction = 'create' | 'join' | 'rejoin' | null;

function filterRoomCode(raw: string): string {
  return Array.from(raw.toUpperCase())
    .filter((char) => ROOM_CODE_ALPHABET.includes(char))
    .join('')
    .slice(0, ROOM_CODE_LENGTH);
}

export function HomeView({
  initialName,
  recentRoom,
  joining,
  notice,
  onCreate,
  onJoin,
  onRejoin,
  onStartTraining,
  onDismissNotice,
  points,
  inventory,
  permanentSpecialBoost,
  onBuyItem,
}: HomeViewProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [name, setName] = useState(initialName);
  const [code, setCode] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [shopOpen, setShopOpen] = useState(false);

  useEffect(() => {
    if (!joining) {
      setBusy(null);
    }
  }, [joining]);

  const codeValid = isValidRoomCode(code);

  const submit = (
    action: Exclude<BusyAction, null>,
    run: (name: string) => void,
  ) => {
    const normalized = normalizeDisplayName(name);
    if (normalized === null) {
      setNameError(NAME_ERROR);
      return;
    }
    setNameError(null);
    setBusy(action);
    run(normalized);
  };

  const startTraining = () => {
    const normalized = normalizeDisplayName(name);
    if (normalized === null) {
      setNameError(NAME_ERROR);
      return;
    }
    setNameError(null);
    onStartTraining(normalized);
  };

  const createLabel = joining && busy === 'create' ? 'Connecting…' : 'Create room';
  const joinLabel = joining && busy === 'join' ? 'Connecting…' : 'Join room';
  const rejoinLabel =
    joining && busy === 'rejoin' && recentRoom !== null
      ? 'Connecting…'
      : recentRoom !== null
        ? `Rejoin ${recentRoom.code}`
        : '';

  return (
    <PaperBackground>
      <SafeAreaView
        edges={['top', 'bottom', 'left', 'right']}
        style={styles.safeArea}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.flex}
        >
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.wordmarkWrap}>
              <View style={styles.swipe} />
              <Text accessibilityRole="header" style={styles.wordmark}>
                UNO
              </Text>
            </View>

            <View style={styles.stack}>
              {notice !== null ? (
                <View style={styles.notice}>
                  <Text
                    accessibilityLiveRegion="polite"
                    accessibilityRole="alert"
                    style={styles.noticeText}
                  >
                    {notice}
                  </Text>
                  <InkButton
                    label="Dismiss"
                    onPress={onDismissNotice}
                    variant="ghost"
                    style={styles.noticeDismiss}
                  />
                </View>
              ) : null}

              <PaperPanel>
                <View style={styles.panelBody}>
                  <Text style={styles.fieldLabel}>Name</Text>
                  <TextInput
                    accessibilityLabel="Your name"
                    autoCorrect={false}
                    maxLength={16}
                    onChangeText={setName}
                    placeholder="Player"
                    placeholderTextColor={colors.inkMuted}
                    style={styles.nameInput}
                    value={name}
                  />
                  {nameError !== null ? (
                    <Text accessibilityRole="alert" style={styles.error}>
                      {nameError}
                    </Text>
                  ) : null}
                </View>
              </PaperPanel>

              <InkButton
                disabled={joining}
                label={createLabel}
                onPress={() =>
                  submit('create', (normalized) => onCreate(normalized))
                }
              />

              <PaperPanel>
                <View style={styles.panelBody}>
                  <Text style={styles.fieldLabel}>Room code</Text>
                  <TextInput
                    accessibilityLabel="Room code"
                    autoCapitalize="characters"
                    autoCorrect={false}
                    maxLength={6}
                    onChangeText={(text) => setCode(filterRoomCode(text))}
                    style={styles.codeInput}
                    value={code}
                  />
                  <InkButton
                    disabled={joining || !codeValid}
                    label={joinLabel}
                    onPress={() =>
                      submit('join', (normalized) => onJoin(code, normalized))
                    }
                    variant="secondary"
                  />
                </View>
              </PaperPanel>

              <PaperPanel>
                <View style={styles.panelBody}>
                  <Text style={styles.fieldLabel}>Training</Text>
                  <Text style={styles.trainingHint}>
                    Play offline against a bot. No points are earned or lost.
                  </Text>
                  <InkButton
                    accessibilityLabel="Training"
                    disabled={joining}
                    label="Training"
                    onPress={startTraining}
                    testID="training-button"
                    variant="secondary"
                  />
                </View>
              </PaperPanel>

              <PaperPanel>
                <View style={styles.walletRow}>
                  <View style={styles.walletInfo}>
                    <Text style={styles.walletLabel}>Wallet</Text>
                    <Text style={styles.walletPoints} testID="wallet-points">
                      {points} pts
                    </Text>
                  </View>
                  <InkButton
                    accessibilityLabel="Shop"
                    label="Shop"
                    onPress={() => setShopOpen(true)}
                    style={styles.shopButton}
                    variant="secondary"
                  />
                </View>
              </PaperPanel>

              <ThemeToggle />
              <SoundToggle />

              {recentRoom !== null ? (
                <InkButton
                  disabled={joining}
                  label={rejoinLabel}
                  onPress={() =>
                    submit('rejoin', (normalized) =>
                      onRejoin(recentRoom, normalized),
                    )
                  }
                  variant="secondary"
                />
              ) : null}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>

      <ShopSheet
        canUse={false}
        inventory={inventory}
        onBuy={onBuyItem}
        onClose={() => setShopOpen(false)}
        onUse={() => {}}
        permanentSpecialBoost={permanentSpecialBoost}
        points={points}
        tableBoosted={false}
        visible={shopOpen}
      />
    </PaperBackground>
  );
}

export function HomeScreen() {
  const router = useRouter();
  const profileName = useProfile((state) => state.name);
  const profileRecent = useProfile((state) => state.recent);
  const hydrated = useProfile((state) => state.hydrated);
  const joining = useSession((state) => state.joining);
  const notice = useSession((state) => state.notice);
  const view = useSession((state) => state.view);
  const code = useSession((state) => state.code);
  const points = useWalletStore((state) => state.points);
  const inventory = useWalletStore((state) => state.inventory);
  const permanentSpecialBoost = useWalletStore(
    (state) => state.permanentSpecialBoost,
  );
  const pushedCode = useRef<string | null>(null);

  useEffect(() => {
    void useProfile.getState().hydrate();
  }, []);

  useEffect(() => {
    if (view === null || code === null) {
      pushedCode.current = null;
      return;
    }
    if (pushedCode.current === code) {
      return;
    }
    pushedCode.current = code;
    router.push({ pathname: '/room/[code]', params: { code } });
  }, [view, code, router]);

  const handleCreate = (name: string) => {
    void useProfile.getState().setName(name);
    const rules = useRulesStore.getState().lastRules ?? undefined;
    useSession.getState().createRoom(name, rules);
  };

  const handleJoin = (roomCode: string, name: string) => {
    void useProfile.getState().setName(name);
    useSession.getState().joinRoom(roomCode, name);
  };

  const handleRejoin = (room: SavedRoom, name: string) => {
    void useProfile.getState().setName(name);
    useSession.getState().rejoinRoom(room.code, room.token, name);
  };

  const handleStartTraining = (name: string) => {
    void useProfile.getState().setName(name);
    router.push('/training');
  };

  const handleDismissNotice = () => {
    useSession.getState().clearNotice();
  };

  const handleBuyItem = (itemId: ShopItemId) => {
    useWalletStore.getState().buyItem(itemId);
  };

  return (
    <HomeView
      key={hydrated ? 'ready' : 'initial'}
      initialName={profileName || 'Player'}
      recentRoom={profileRecent}
      joining={joining}
      notice={notice}
      points={points}
      inventory={inventory}
      permanentSpecialBoost={permanentSpecialBoost}
      onCreate={handleCreate}
      onJoin={handleJoin}
      onRejoin={handleRejoin}
      onStartTraining={handleStartTraining}
      onDismissNotice={handleDismissNotice}
      onBuyItem={handleBuyItem}
    />
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    safeArea: {
      flex: 1,
    },
    flex: {
      flex: 1,
    },
    content: {
      flexGrow: 1,
      paddingHorizontal: 20,
      paddingBottom: 32,
    },
    wordmarkWrap: {
      alignSelf: 'center',
      position: 'relative',
      marginTop: 24,
      marginBottom: 32,
      paddingHorizontal: 8,
    },
    swipe: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 14,
      height: 24,
      borderRadius: 4,
      backgroundColor: palette.yellow,
      transform: [{ rotate: '-2deg' }],
    },
    wordmark: {
      fontFamily: fonts.display,
      fontSize: 88,
      lineHeight: 96,
      color: colors.ink,
    },
    stack: {
      gap: 16,
    },
    panelBody: {
      padding: 16,
      gap: 10,
    },
    walletRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      padding: 14,
    },
    walletInfo: {
      flex: 1,
      gap: 2,
    },
    walletLabel: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.body,
      color: colors.inkMuted,
    },
    walletPoints: {
      fontFamily: fonts.bodyBold,
      fontSize: 18,
      color: colors.ink,
    },
    shopButton: {
      flexShrink: 0,
      minWidth: 96,
    },
    fieldLabel: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.secondary,
      color: colors.inkMuted,
    },
    trainingHint: {
      fontFamily: fonts.body,
      fontSize: fontSizes.body,
      color: colors.inkMuted,
    },
    nameInput: {
      minHeight: 44,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: radii.card,
      borderWidth: 2,
      borderColor: colors.ink,
      backgroundColor: colors.background,
      fontFamily: fonts.body,
      fontSize: fontSizes.body,
      color: colors.ink,
    },
    codeInput: {
      minHeight: 48,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: radii.card,
      borderWidth: 2,
      borderColor: colors.ink,
      backgroundColor: colors.background,
      fontFamily: fonts.display,
      fontSize: 30,
      letterSpacing: 6,
      textAlign: 'center',
      color: colors.ink,
    },
    error: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.body,
      color: palette.red,
    },
    notice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingLeft: 16,
      paddingRight: 8,
      paddingVertical: 4,
      borderRadius: radii.button,
      borderWidth: 2,
      borderColor: colors.ink,
      backgroundColor: colors.surface,
    },
    noticeText: {
      flex: 1,
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.body,
      color: colors.ink,
    },
    noticeDismiss: {
      flexShrink: 0,
    },
  });
}

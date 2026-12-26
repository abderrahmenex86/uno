import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LobbyScreen } from '@/screens/LobbyScreen';
import { useSession } from '@/store/session';
import { PaperBackground } from '@/theme/PaperBackground';
import { fonts, fontSizes, palette } from '@/theme/tokens';

export default function RoomPhaseRoute() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const router = useRouter();
  const view = useSession((state) => state.view);
  const status = useSession((state) => state.status);

  useEffect(() => {
    if (view === null && status === 'idle') {
      router.replace('/');
    }
  }, [view, status, router]);

  if (view !== null && view.phase === 'lobby') {
    return <LobbyScreen />;
  }

  const roomCode = view?.code ?? code ?? '';
  const display = view === null ? 'Connecting…' : roomCode;

  return (
    <PaperBackground>
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.center}>
          <Text style={styles.code}>{display}</Text>
          {view !== null && status !== 'open' ? (
            <Text style={styles.status}>Connecting…</Text>
          ) : null}
        </View>
      </SafeAreaView>
    </PaperBackground>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 20,
  },
  code: {
    fontFamily: fonts.display,
    fontSize: 40,
    color: palette.ink,
    textAlign: 'center',
  },
  status: {
    fontFamily: fonts.body,
    fontSize: fontSizes.body,
    color: palette.inkMuted,
  },
});

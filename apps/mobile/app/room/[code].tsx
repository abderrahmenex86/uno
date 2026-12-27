import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAppStateForeground } from '@/net/useAppStateForeground';
import { GameScreen } from '@/screens/GameScreen';
import { LobbyScreen } from '@/screens/LobbyScreen';
import { useSession } from '@/store/session';
import { PaperBackground } from '@/theme/PaperBackground';
import { fonts, fontSizes, type ThemeColors } from '@/theme/tokens';
import { useThemedStyles } from '@/theme/useTheme';

export default function RoomRoute() {
  useLocalSearchParams<{ code: string }>();
  const router = useRouter();
  const styles = useThemedStyles(createStyles);
  const view = useSession((state) => state.view);
  const status = useSession((state) => state.status);
  const joining = useSession((state) => state.joining);
  const terminal = useSession((state) => state.terminal);

  useAppStateForeground((foreground) =>
    useSession.getState().setForeground(foreground),
  );

  useEffect(() => {
    if (terminal === null) {
      return;
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  }, [terminal, router]);

  if (terminal !== null) {
    return null;
  }

  if (view === null) {
    if (joining || status === 'connecting' || status === 'reconnecting') {
      return (
        <PaperBackground>
          <SafeAreaView
            edges={['top', 'bottom', 'left', 'right']}
            style={styles.safeArea}
          >
            <View style={styles.center}>
              <Text accessibilityLiveRegion="polite" style={styles.joining}>
                Joining room…
              </Text>
            </View>
          </SafeAreaView>
        </PaperBackground>
      );
    }
    return <Redirect href="/" />;
  }

  if (view.phase === 'lobby') {
    return <LobbyScreen />;
  }

  return <GameScreen />;
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    safeArea: {
      flex: 1,
    },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 20,
    },
    joining: {
      fontFamily: fonts.bodySemi,
      fontSize: fontSizes.body,
      color: colors.inkMuted,
    },
  });
}

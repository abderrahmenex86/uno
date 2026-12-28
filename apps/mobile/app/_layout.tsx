import { ArchivoBlack_400Regular } from '@expo-google-fonts/archivo-black';
import {
  SpaceGrotesk_500Medium,
  SpaceGrotesk_600SemiBold,
  SpaceGrotesk_700Bold,
} from '@expo-google-fonts/space-grotesk';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ToastHost } from '@/components/ToastHost';
import { TurnNotificationBridge } from '@/components/TurnNotificationBridge';
import { WalletReporter } from '@/components/WalletReporter';
import { useRulesStore } from '@/store/rules';
import { useSoundStore } from '@/store/sound';
import { useThemeStore } from '@/store/theme';
import { useWalletStore } from '@/store/wallet';
import { useTheme } from '@/theme/useTheme';

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, fontError] = useFonts({
    ArchivoBlack_400Regular,
    SpaceGrotesk_500Medium,
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
  });
  const themeHydrated = useThemeStore((state) => state.hydrated);
  const hydrateTheme = useThemeStore((state) => state.hydrate);
  const walletHydrated = useWalletStore((state) => state.hydrated);
  const hydrateWallet = useWalletStore((state) => state.hydrate);
  const rulesHydrated = useRulesStore((state) => state.hydrated);
  const hydrateRules = useRulesStore((state) => state.hydrate);
  const soundHydrated = useSoundStore((state) => state.hydrated);
  const hydrateSound = useSoundStore((state) => state.hydrate);
  const { mode, colors } = useTheme();
  const ready =
    (loaded || fontError !== null) &&
    themeHydrated &&
    walletHydrated &&
    rulesHydrated &&
    soundHydrated;

  useEffect(() => {
    void hydrateTheme();
    void hydrateWallet();
    void hydrateRules();
    void hydrateSound();
  }, [hydrateTheme, hydrateWallet, hydrateRules, hydrateSound]);

  useEffect(() => {
    if (fontError !== null) {
      console.error('Failed to load bundled fonts', fontError);
    }
  }, [fontError]);

  useEffect(() => {
    if (ready) {
      void SplashScreen.hideAsync();
    }
  }, [ready]);

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.background).catch(() => {});
  }, [colors.background]);

  if (!ready) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      />
      <ToastHost />
      <WalletReporter />
      <TurnNotificationBridge />
    </SafeAreaProvider>
  );
}

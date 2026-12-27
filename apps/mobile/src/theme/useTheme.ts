import { useMemo } from 'react';
import { useColorScheme } from 'react-native';

import type { ThemePreference } from '@/storage/theme';
import { useThemeStore } from '@/store/theme';
import {
  darkTheme,
  lightTheme,
  type ThemeColors,
  type ThemeMode,
} from '@/theme/tokens';

export function resolveThemeMode(
  preference: ThemePreference,
  scheme: ReturnType<typeof useColorScheme>,
): ThemeMode {
  if (preference === 'system') {
    return scheme === 'dark' ? 'dark' : 'light';
  }
  return preference;
}

export function useTheme(): { mode: ThemeMode; colors: ThemeColors } {
  const preference = useThemeStore((state) => state.preference);
  const scheme = useColorScheme();
  const mode = resolveThemeMode(preference, scheme);
  const colors = mode === 'dark' ? darkTheme : lightTheme;
  return { mode, colors };
}

export function useThemedStyles<T>(factory: (colors: ThemeColors) => T): T {
  const { colors } = useTheme();
  return useMemo(() => factory(colors), [colors, factory]);
}

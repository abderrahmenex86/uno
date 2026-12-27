import { act, renderHook } from '@testing-library/react-native';
import type { ColorSchemeName } from 'react-native';

import { useThemeStore } from '@/store/theme';
import { darkTheme, lightTheme, type ThemeColors } from '@/theme/tokens';
import {
  resolveThemeMode,
  useTheme,
  useThemedStyles,
} from '@/theme/useTheme';

let mockScheme: ColorSchemeName | null = 'light';

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockScheme,
}));

function makeStyles(colors: ThemeColors) {
  return {
    fill: colors.primaryFill,
    label: colors.primaryLabel,
  };
}

describe('theme/useTheme', () => {
  beforeEach(() => {
    useThemeStore.setState({ preference: 'system', hydrated: false });
    mockScheme = 'light';
  });

  describe('resolveThemeMode', () => {
    it('resolves system against light, dark, or missing scheme', () => {
      expect(resolveThemeMode('system', 'light')).toBe('light');
      expect(resolveThemeMode('system', 'dark')).toBe('dark');
      expect(resolveThemeMode('system', null)).toBe('light');
    });

    it('lets explicit preferences override the system scheme', () => {
      expect(resolveThemeMode('dark', 'light')).toBe('dark');
      expect(resolveThemeMode('light', 'dark')).toBe('light');
    });
  });

  describe('useTheme', () => {
    it('returns light colors for system preference with a light scheme', async () => {
      mockScheme = 'light';

      const { result, unmount } = await renderHook(() => useTheme());

      expect(result.current).toEqual({ mode: 'light', colors: lightTheme });
      await unmount();
    });

    it('returns dark colors for system preference with a dark scheme', async () => {
      mockScheme = 'dark';

      const { result, unmount } = await renderHook(() => useTheme());

      expect(result.current).toEqual({ mode: 'dark', colors: darkTheme });
      await unmount();
    });

    it('falls back to light when the system scheme is null', async () => {
      mockScheme = null;

      const { result, unmount } = await renderHook(() => useTheme());

      expect(result.current).toEqual({ mode: 'light', colors: lightTheme });
      await unmount();
    });

    it('lets a dark preference override a light system scheme', async () => {
      mockScheme = 'light';
      useThemeStore.setState({ preference: 'dark' });

      const { result, unmount } = await renderHook(() => useTheme());

      expect(result.current).toEqual({ mode: 'dark', colors: darkTheme });
      await unmount();
    });

    it('lets a light preference override a dark system scheme', async () => {
      mockScheme = 'dark';
      useThemeStore.setState({ preference: 'light' });

      const { result, unmount } = await renderHook(() => useTheme());

      expect(result.current).toEqual({ mode: 'light', colors: lightTheme });
      await unmount();
    });

    it('updates live when the store preference changes', async () => {
      mockScheme = 'light';

      const { result, unmount } = await renderHook(() => useTheme());
      expect(result.current).toEqual({ mode: 'light', colors: lightTheme });

      await act(async () => {
        useThemeStore.setState({ preference: 'dark' });
      });
      expect(result.current).toEqual({ mode: 'dark', colors: darkTheme });

      await act(async () => {
        useThemeStore.setState({ preference: 'system' });
      });
      expect(result.current).toEqual({ mode: 'light', colors: lightTheme });
      await unmount();
    });

    it('follows live system scheme changes while the preference is system', async () => {
      mockScheme = 'light';

      const { result, rerender, unmount } = await renderHook(() => useTheme());
      expect(result.current).toEqual({ mode: 'light', colors: lightTheme });

      mockScheme = 'dark';
      await rerender(undefined);

      expect(result.current).toEqual({ mode: 'dark', colors: darkTheme });
      await unmount();
    });
  });

  describe('useThemedStyles', () => {
    it('returns the factory result for the active theme', async () => {
      const { result, unmount } = await renderHook(() =>
        useThemedStyles(makeStyles),
      );

      expect(result.current).toEqual({
        fill: lightTheme.primaryFill,
        label: lightTheme.primaryLabel,
      });
      await unmount();
    });

    it('keeps the same reference across rerenders while the theme is unchanged', async () => {
      const { result, rerender, unmount } = await renderHook(() =>
        useThemedStyles(makeStyles),
      );
      const first = result.current;

      await rerender(undefined);

      expect(result.current).toBe(first);
      await unmount();
    });

    it('recomputes when the resolved theme changes', async () => {
      const { result, unmount } = await renderHook(() =>
        useThemedStyles(makeStyles),
      );
      const lightStyles = result.current;

      await act(async () => {
        useThemeStore.setState({ preference: 'dark' });
      });

      expect(result.current).not.toBe(lightStyles);
      expect(result.current).toEqual({
        fill: darkTheme.primaryFill,
        label: darkTheme.primaryLabel,
      });
      await unmount();
    });
  });
});

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  act,
  fireEvent,
  render,
  screen,
} from '@testing-library/react-native';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { ThemeToggle } from '@/components/ThemeToggle';
import { THEME_PREFERENCE_KEY } from '@/storage/theme';
import { useThemeStore } from '@/store/theme';
import { darkTheme, lightTheme } from '@/theme/tokens';

function styleOf(node: { props: { style?: StyleProp<ViewStyle> } }): ViewStyle {
  return StyleSheet.flatten(node.props.style) ?? {};
}

describe('ThemeToggle', () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    await AsyncStorage.clear();
    jest.clearAllMocks();
    useThemeStore.setState({ preference: 'system', hydrated: false });
  });

  it('renders System, Light, and Dark with System selected by default', async () => {
    await render(<ThemeToggle testID="theme-toggle" />);

    expect(screen.getByTestId('theme-toggle')).toBeOnTheScreen();
    expect(screen.getByText('System')).toBeOnTheScreen();
    expect(screen.getByText('Light')).toBeOnTheScreen();
    expect(screen.getByText('Dark')).toBeOnTheScreen();

    expect(
      screen.getByRole('button', { name: 'System' }).props.accessibilityState,
    ).toMatchObject({ selected: true });
    expect(
      screen.getByRole('button', { name: 'Light' }).props.accessibilityState,
    ).toMatchObject({ selected: false });
    expect(
      screen.getByRole('button', { name: 'Dark' }).props.accessibilityState,
    ).toMatchObject({ selected: false });
  });

  it('uses the active theme surface and primary tokens', async () => {
    await render(<ThemeToggle testID="theme-toggle" />);

    expect(styleOf(screen.getByTestId('theme-toggle'))).toMatchObject({
      backgroundColor: lightTheme.surface,
      borderColor: lightTheme.ink,
    });
    expect(styleOf(screen.getByRole('button', { name: 'System' }))).toMatchObject(
      { backgroundColor: lightTheme.primaryFill },
    );
    expect(styleOf(screen.getByText('System'))).toMatchObject({
      color: lightTheme.primaryLabel,
    });
    expect(styleOf(screen.getByText('Dark'))).toMatchObject({
      color: lightTheme.ink,
    });
  });

  it('persists Dark on press and updates the selected option', async () => {
    const setItemSpy = jest.spyOn(AsyncStorage, 'setItem');
    await render(<ThemeToggle />);

    await fireEvent.press(screen.getByRole('button', { name: 'Dark' }));
    await act(async () => {});

    expect(useThemeStore.getState().preference).toBe('dark');
    expect(
      screen.getByRole('button', { name: 'Dark' }).props.accessibilityState,
    ).toMatchObject({ selected: true });
    expect(
      screen.getByRole('button', { name: 'System' }).props.accessibilityState,
    ).toMatchObject({ selected: false });
    expect(setItemSpy).toHaveBeenCalledWith(THEME_PREFERENCE_KEY, 'dark');
    expect(await AsyncStorage.getItem(THEME_PREFERENCE_KEY)).toBe('dark');
    expect(styleOf(screen.getByRole('button', { name: 'Dark' }))).toMatchObject(
      { backgroundColor: darkTheme.primaryFill },
    );
    expect(styleOf(screen.getByText('Dark'))).toMatchObject({
      color: darkTheme.primaryLabel,
    });
  });

  it('switches to Light on press and persists the choice', async () => {
    await render(<ThemeToggle />);

    await fireEvent.press(screen.getByRole('button', { name: 'Dark' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Light' }));
    await act(async () => {});

    expect(useThemeStore.getState().preference).toBe('light');
    expect(
      screen.getByRole('button', { name: 'Light' }).props.accessibilityState,
    ).toMatchObject({ selected: true });
    expect(
      screen.getByRole('button', { name: 'Dark' }).props.accessibilityState,
    ).toMatchObject({ selected: false });
    expect(await AsyncStorage.getItem(THEME_PREFERENCE_KEY)).toBe('light');
  });
});

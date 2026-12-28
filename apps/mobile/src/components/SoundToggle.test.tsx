import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  act,
  fireEvent,
  render,
  screen,
} from '@testing-library/react-native';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { SoundToggle } from '@/components/SoundToggle';
import { SOUND_MUTED_STORAGE_KEY } from '@/storage/sound';
import { useSoundStore } from '@/store/sound';
import { lightTheme } from '@/theme/tokens';

function styleOf(node: { props: { style?: StyleProp<ViewStyle> } }): ViewStyle {
  return StyleSheet.flatten(node.props.style) ?? {};
}

describe('SoundToggle', () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    await AsyncStorage.clear();
    jest.clearAllMocks();
    useSoundStore.setState({ muted: false, hydrated: false });
  });

  it('renders the label and On/Off options with default testID and On selected', async () => {
    await render(<SoundToggle />);

    expect(screen.getByTestId('sound-toggle')).toBeOnTheScreen();
    expect(screen.getByText('Sound')).toBeOnTheScreen();
    expect(screen.getByText('On')).toBeOnTheScreen();
    expect(screen.getByText('Off')).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Sound on' }).props
        .accessibilityState,
    ).toMatchObject({ selected: true });
    expect(
      screen.getByRole('button', { name: 'Sound off' }).props
        .accessibilityState,
    ).toMatchObject({ selected: false });
  });

  it('accepts a custom testID override', async () => {
    await render(<SoundToggle testID="custom-sound-toggle" />);

    expect(screen.getByTestId('custom-sound-toggle')).toBeOnTheScreen();
    expect(screen.queryByTestId('sound-toggle')).toBeNull();
  });

  it('uses theme tokens and 44dp minimum option targets', async () => {
    await render(<SoundToggle />);

    expect(styleOf(screen.getByTestId('sound-toggle'))).toMatchObject({
      backgroundColor: lightTheme.surface,
      borderColor: lightTheme.ink,
    });
    const onOption = screen.getByRole('button', { name: 'Sound on' });
    const offOption = screen.getByRole('button', { name: 'Sound off' });
    expect(styleOf(onOption)).toMatchObject({
      backgroundColor: lightTheme.primaryFill,
    });
    expect(styleOf(offOption).backgroundColor).toBeUndefined();
    expect(styleOf(screen.getByText('On'))).toMatchObject({
      color: lightTheme.primaryLabel,
    });
    expect(styleOf(screen.getByText('Off'))).toMatchObject({
      color: lightTheme.ink,
    });
    expect(styleOf(onOption).minHeight).toBeGreaterThanOrEqual(44);
    expect(styleOf(offOption).minHeight).toBeGreaterThanOrEqual(44);
  });

  it('reflects a stored muted value with Off selected', async () => {
    useSoundStore.setState({ muted: true });
    await render(<SoundToggle />);

    expect(
      screen.getByRole('button', { name: 'Sound on' }).props
        .accessibilityState,
    ).toMatchObject({ selected: false });
    expect(
      screen.getByRole('button', { name: 'Sound off' }).props
        .accessibilityState,
    ).toMatchObject({ selected: true });
    expect(styleOf(screen.getByText('Off'))).toMatchObject({
      color: lightTheme.primaryLabel,
    });
  });

  it('mutes immediately on press, updates selection and persists Off', async () => {
    const setItemSpy = jest.spyOn(AsyncStorage, 'setItem');
    await render(<SoundToggle />);

    await fireEvent.press(screen.getByRole('button', { name: 'Sound off' }));
    await act(async () => {});

    expect(useSoundStore.getState().muted).toBe(true);
    expect(
      screen.getByRole('button', { name: 'Sound off' }).props
        .accessibilityState,
    ).toMatchObject({ selected: true });
    expect(
      screen.getByRole('button', { name: 'Sound on' }).props
        .accessibilityState,
    ).toMatchObject({ selected: false });
    expect(setItemSpy).toHaveBeenCalledWith(SOUND_MUTED_STORAGE_KEY, '1');
    expect(await AsyncStorage.getItem(SOUND_MUTED_STORAGE_KEY)).toBe('1');
    expect(
      styleOf(screen.getByRole('button', { name: 'Sound off' })),
    ).toMatchObject({ backgroundColor: lightTheme.primaryFill });
    expect(styleOf(screen.getByText('Off'))).toMatchObject({
      color: lightTheme.primaryLabel,
    });
    expect(styleOf(screen.getByText('On'))).toMatchObject({
      color: lightTheme.ink,
    });
  });

  it('unmutes on press, selects On, and persists 0', async () => {
    useSoundStore.setState({ muted: true });
    await render(<SoundToggle />);

    await fireEvent.press(screen.getByRole('button', { name: 'Sound on' }));
    await act(async () => {});

    expect(useSoundStore.getState().muted).toBe(false);
    expect(
      screen.getByRole('button', { name: 'Sound on' }).props
        .accessibilityState,
    ).toMatchObject({ selected: true });
    expect(
      screen.getByRole('button', { name: 'Sound off' }).props
        .accessibilityState,
    ).toMatchObject({ selected: false });
    expect(await AsyncStorage.getItem(SOUND_MUTED_STORAGE_KEY)).toBe('0');
  });
});

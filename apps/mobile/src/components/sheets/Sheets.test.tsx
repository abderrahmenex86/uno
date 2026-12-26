import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { Color } from '@uno/protocol';

import { ColorPickerSheet } from '@/components/sheets/ColorPickerSheet';
import { SwapTargetSheet } from '@/components/sheets/SwapTargetSheet';
import { suitColors } from '@/theme/tokens';

function styleOf(testID: string): ViewStyle {
  const node = screen.getByTestId(testID);
  return (
    StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>) ??
    ({} as ViewStyle)
  );
}

describe('ColorPickerSheet', () => {
  it('renders nothing when hidden', async () => {
    const { toJSON } = await render(
      <ColorPickerSheet
        visible={false}
        onPick={() => {}}
        onDismiss={() => {}}
      />,
    );

    expect(toJSON()).toBeNull();
    expect(screen.queryByText('Choose a color')).toBeNull();
    expect(screen.queryByTestId('sheet-backdrop')).toBeNull();
  });

  it('shows the title and four color choices', async () => {
    await render(
      <ColorPickerSheet visible onPick={() => {}} onDismiss={() => {}} />,
    );

    expect(screen.getByText('Choose a color')).toBeOnTheScreen();
    expect(screen.getByText('Red')).toBeOnTheScreen();
    expect(screen.getByText('Yellow')).toBeOnTheScreen();
    expect(screen.getByText('Green')).toBeOnTheScreen();
    expect(screen.getByText('Blue')).toBeOnTheScreen();

    const colors: Color[] = ['red', 'yellow', 'green', 'blue'];
    for (const color of colors) {
      expect(
        screen.getByRole('button', {
          name: color.charAt(0).toUpperCase() + color.slice(1),
        }),
      ).toBeOnTheScreen();
      expect(styleOf(`color-dot-${color}`).backgroundColor).toBe(
        suitColors[color],
      );
    }
  });

  it('picks each color with the right Color value', async () => {
    const onPick = jest.fn();
    const onDismiss = jest.fn();
    await render(
      <ColorPickerSheet visible onPick={onPick} onDismiss={onDismiss} />,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Red' }));
    expect(onPick).toHaveBeenLastCalledWith('red');
    await fireEvent.press(screen.getByRole('button', { name: 'Yellow' }));
    expect(onPick).toHaveBeenLastCalledWith('yellow');
    await fireEvent.press(screen.getByRole('button', { name: 'Green' }));
    expect(onPick).toHaveBeenLastCalledWith('green');
    await fireEvent.press(screen.getByRole('button', { name: 'Blue' }));
    expect(onPick).toHaveBeenLastCalledWith('blue');

    expect(onPick).toHaveBeenCalledTimes(4);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('calls onDismiss from Cancel and the backdrop', async () => {
    const onDismiss = jest.fn();
    await render(
      <ColorPickerSheet visible onPick={() => {}} onDismiss={onDismiss} />,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByTestId('sheet-backdrop'));
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });

  it('hides Cancel and ignores backdrop and requestClose dismissal when not dismissible', async () => {
    const onDismiss = jest.fn();
    await render(
      <ColorPickerSheet
        visible
        dismissible={false}
        onPick={() => {}}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.getByText('Choose a color')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();

    await fireEvent.press(screen.getByTestId('sheet-backdrop'));
    await fireEvent(screen.getByTestId('color-picker-modal'), 'requestClose');
    expect(onDismiss).not.toHaveBeenCalled();
  });
});

describe('SwapTargetSheet', () => {
  const targets = [
    { id: 'p2', name: 'Aya', cardCount: 4 },
    { id: 'p3', name: 'Yacine', cardCount: 2 },
  ];

  it('renders nothing when hidden', async () => {
    const { toJSON } = await render(
      <SwapTargetSheet
        visible={false}
        targets={targets}
        onPick={() => {}}
        onDismiss={() => {}}
      />,
    );

    expect(toJSON()).toBeNull();
    expect(screen.queryByText('Swap hands with…')).toBeNull();
  });

  it('shows the title and a labeled row per target', async () => {
    await render(
      <SwapTargetSheet
        visible
        targets={targets}
        onPick={() => {}}
        onDismiss={() => {}}
      />,
    );

    expect(screen.getByText('Swap hands with…')).toBeOnTheScreen();
    expect(screen.getByText('Aya')).toBeOnTheScreen();
    expect(screen.getByText('4 cards')).toBeOnTheScreen();
    expect(screen.getByText('Yacine')).toBeOnTheScreen();
    expect(screen.getByText('2 cards')).toBeOnTheScreen();

    expect(
      screen.getByRole('button', { name: 'Aya, 4 cards' }),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Yacine, 2 cards' }),
    ).toBeOnTheScreen();
  });

  it('calls onPick with the chosen target id', async () => {
    const onPick = jest.fn();
    const onDismiss = jest.fn();
    await render(
      <SwapTargetSheet
        visible
        targets={targets}
        onPick={onPick}
        onDismiss={onDismiss}
      />,
    );

    await fireEvent.press(
      screen.getByRole('button', { name: 'Aya, 4 cards' }),
    );
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith('p2');

    await fireEvent.press(
      screen.getByRole('button', { name: 'Yacine, 2 cards' }),
    );
    expect(onPick).toHaveBeenCalledTimes(2);
    expect(onPick).toHaveBeenLastCalledWith('p3');
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('calls onDismiss from Cancel and the backdrop', async () => {
    const onDismiss = jest.fn();
    await render(
      <SwapTargetSheet
        visible
        targets={targets}
        onPick={() => {}}
        onDismiss={onDismiss}
      />,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByTestId('sheet-backdrop'));
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });
});

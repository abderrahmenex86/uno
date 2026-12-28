import { type ComponentProps } from 'react';
import {
  AccessibilityInfo,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react-native';
import type { Card, Color } from '@uno/protocol';

import { TableCenter } from '@/components/TableCenter';
import { lightTheme, palette, suitColors } from '@/theme/tokens';

const red7: Card = { id: 'red-7', kind: 'number', color: 'red', value: 7 };

function styleOf(testID: string): ViewStyle {
  const node = screen.getByTestId(testID);
  return (
    StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>) ??
    ({} as ViewStyle)
  );
}

function renderTable(
  overrides: Partial<ComponentProps<typeof TableCenter>> = {},
) {
  const onDraw = jest.fn();
  const element = (
    <TableCenter
      topCard={red7}
      drawPileCount={42}
      activeColor="red"
      canDraw
      onDraw={onDraw}
      {...overrides}
    />
  );
  return { onDraw, element };
}

describe('TableCenter', () => {
  it('renders the draw pile button and sends the draw action when pressed', async () => {
    const { onDraw, element } = renderTable();
    await render(element);

    const button = screen.getByRole('button', { name: 'Draw a card' });
    expect(button).toBeOnTheScreen();
    expect(screen.getByText('Draw')).toBeOnTheScreen();
    expect(screen.getByText('42 cards')).toBeOnTheScreen();
    expect(screen.getAllByTestId(/^draw-pile-back-/)).toHaveLength(3);

    await fireEvent.press(button);
    expect(onDraw).toHaveBeenCalledTimes(1);
  });

  it('disables the draw pile when canDraw is false and blocks presses', async () => {
    const { onDraw, element } = renderTable({ canDraw: false });
    await render(element);

    const button = screen.getByRole('button', { name: 'Draw a card' });
    expect(button.props.accessibilityState).toMatchObject({
      disabled: true,
    });
    expect(screen.queryByText('Draw')).toBeNull();

    await fireEvent.press(button);
    expect(onDraw).not.toHaveBeenCalled();
  });

  it('disables the draw pile when the table is disabled, even if canDraw is true', async () => {
    const { onDraw, element } = renderTable({ disabled: true });
    await render(element);

    const button = screen.getByRole('button', { name: 'Draw a card' });
    expect(button.props.accessibilityState).toMatchObject({
      disabled: true,
    });
    expect(screen.queryByText('Draw')).toBeNull();

    await fireEvent.press(button);
    expect(onDraw).not.toHaveBeenCalled();
  });

  it('renders the discard top card tilted -4 degrees', async () => {
    const { element } = renderTable();
    await render(element);

    expect(screen.getByLabelText('Red 7')).toBeOnTheScreen();
    expect(styleOf('discard-pile').transform).toEqual([{ rotate: '-4deg' }]);
    expect(screen.queryByTestId('discard-placeholder')).toBeNull();
  });

  it('shows a placeholder instead of a card when there is no top card', async () => {
    const { element } = renderTable({ topCard: null });
    await render(element);

    expect(screen.getByTestId('discard-placeholder')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Red 7')).toBeNull();
    expect(screen.queryAllByTestId('card-oval')).toHaveLength(0);
  });

  it('shows the active color chip with a color dot and color name', async () => {
    const { element } = renderTable({ activeColor: 'blue' });
    await render(element);

    expect(screen.getByTestId('active-color-chip')).toBeOnTheScreen();
    expect(screen.getByText('Blue')).toBeOnTheScreen();
    expect(styleOf('active-color-dot').backgroundColor).toBe(suitColors.blue);
  });

  it('shows No color yet when the active color is null', async () => {
    const { element } = renderTable({ activeColor: null });
    await render(element);

    expect(screen.getByText('No color yet')).toBeOnTheScreen();
    expect(styleOf('active-color-dot').backgroundColor).toBe(
      lightTheme.background,
    );
  });

  it('omits the direction indicator arrows from the table center', async () => {
    const { element } = renderTable();
    await render(element);

    expect(screen.queryByTestId('direction-indicator')).toBeNull();
    expect(screen.queryByLabelText(/^Direction /)).toBeNull();
  });

  it('renders a compact draw pile with the draw card size', async () => {
    const { element } = renderTable();
    await render(element);

    for (const id of [
      'draw-pile-back-0',
      'draw-pile-back-1',
      'draw-pile-back-2',
    ]) {
      expect(styleOf(id)).toMatchObject({ width: 60, height: 84 });
    }
  });

  it('renders the draw pile stack wrapper and still draws with needsDraw true', async () => {
    const { onDraw, element } = renderTable({ needsDraw: true });
    const view = await render(element);

    const stack = screen.getByTestId('draw-pile-stack');
    expect(stack).toBeOnTheScreen();
    expect(within(stack).getByTestId('draw-pile-back-0')).toBeOnTheScreen();
    expect(within(stack).getByTestId('draw-pile-back-1')).toBeOnTheScreen();
    expect(within(stack).getByTestId('draw-pile-back-2')).toBeOnTheScreen();
    expect(screen.getByText('Draw')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Draw a card' }));
    expect(onDraw).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('renders the draw pile stack wrapper with needsDraw false and keeps draw active', async () => {
    const { onDraw, element } = renderTable({ needsDraw: false });
    await render(element);

    const stack = screen.getByTestId('draw-pile-stack');
    expect(stack).toBeOnTheScreen();
    expect(screen.getAllByTestId(/^draw-pile-back-/)).toHaveLength(3);

    await fireEvent.press(screen.getByRole('button', { name: 'Draw a card' }));
    expect(onDraw).toHaveBeenCalledTimes(1);
  });

  it('keeps the draw pile static and pressable under reduced motion', async () => {
    const spy = jest
      .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
      .mockResolvedValue(true);
    try {
      const { onDraw, element } = renderTable({ needsDraw: true });
      const view = await render(element);
      await act(async () => {
        await Promise.resolve();
      });

      const stack = screen.getByTestId('draw-pile-stack');
      expect(stack).toBeOnTheScreen();
      expect(styleOf('draw-pile-stack').transform).toEqual([{ scale: 1 }]);

      await fireEvent.press(
        screen.getByRole('button', { name: 'Draw a card' }),
      );
      expect(onDraw).toHaveBeenCalledTimes(1);
      await view.unmount();
    } finally {
      spy.mockRestore();
    }
  });

  it('maps every active color to its name and suit color', async () => {
    const colors: [Color, string][] = [
      ['red', 'Red'],
      ['yellow', 'Yellow'],
      ['green', 'Green'],
      ['blue', 'Blue'],
    ];
    for (const [color, name] of colors) {
      const { element } = renderTable({ activeColor: color });
      const view = await render(element);
      expect(screen.getByText(name)).toBeOnTheScreen();
      expect(styleOf('active-color-dot').backgroundColor).toBe(
        suitColors[color],
      );
      await view.unmount();
    }
  });
});

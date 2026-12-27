import { type ComponentProps } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import {
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react-native';
import type { Card } from '@uno/protocol';

import { Hand } from '@/components/Hand';

const red5: Card = { id: 'red5', kind: 'number', color: 'red', value: 5 };
const wild: Card = { id: 'wild', kind: 'wild', color: null, value: null };
const blueSkip: Card = { id: 'blueSkip', kind: 'skip', color: 'blue', value: null };

function styleOf(testID: string): ViewStyle {
  const node = screen.getByTestId(testID);
  return (
    StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>) ??
    ({} as ViewStyle)
  );
}

function renderHand(
  overrides: Partial<ComponentProps<typeof Hand>> = {},
) {
  const onTapCard = jest.fn();
  const onPassTurn = jest.fn();
  const element = (
    <Hand
      hand={[red5, wild, blueSkip]}
      playableIds={['red5', 'wild']}
      selectedCardId={null}
      drawnCardId={null}
      canPass={false}
      disabled={false}
      onTapCard={onTapCard}
      onPassTurn={onPassTurn}
      {...overrides}
    />
  );
  return { onTapCard, onPassTurn, element };
}

describe('Hand', () => {
  it('renders playable and unplayable cards with accessibility labels and roles', async () => {
    const { element } = renderHand();
    await render(element);

    expect(
      screen.getByRole('button', { name: 'Red 5, playable' }),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Wild, playable' }),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Blue Skip' })).toBeOnTheScreen();

    expect(screen.getByTestId('hand-card-red5')).toBeOnTheScreen();
    expect(screen.getByTestId('hand-card-wild')).toBeOnTheScreen();
    expect(screen.getByTestId('hand-card-blueSkip')).toBeOnTheScreen();

    expect(
      screen.getByTestId('hand-card-red5').props.accessibilityState,
    ).toEqual({ selected: false, disabled: false });
    expect(
      screen.getByTestId('hand-card-blueSkip').props.accessibilityState,
    ).toEqual({ selected: false, disabled: true });

    expect(screen.queryAllByRole('image')).toHaveLength(0);
  });

  it('calls onTapCard only for playable cards', async () => {
    const { onTapCard, element } = renderHand();
    await render(element);

    await fireEvent.press(
      screen.getByTestId('hand-card-red5'),
    );
    expect(onTapCard).toHaveBeenCalledTimes(1);
    expect(onTapCard).toHaveBeenCalledWith('red5');

    await fireEvent.press(screen.getByTestId('hand-card-blueSkip'));
    expect(onTapCard).toHaveBeenCalledTimes(1);
  });

  it('disables every card when the hand is disabled', async () => {
    const { onTapCard, element } = renderHand({ disabled: true });
    await render(element);

    const redButton = screen.getByRole('button', {
      name: 'Red 5, playable',
    });
    expect(redButton.props.accessibilityState).toEqual({
      selected: false,
      disabled: true,
    });

    await fireEvent.press(redButton);
    expect(onTapCard).not.toHaveBeenCalled();
  });

  it('marks the selected card with selected state, label and higher zIndex', async () => {
    const { element } = renderHand({ selectedCardId: 'red5' });
    await render(element);

    const selected = screen.getByTestId('hand-card-red5');
    expect(selected.props.accessibilityLabel).toBe('Red 5, selected');
    expect(selected.props.accessibilityState).toEqual({
      selected: true,
      disabled: false,
    });

    const other = screen.getByTestId('hand-card-wild');
    expect(other.props.accessibilityLabel).toBe('Wild, playable');
    expect(other.props.accessibilityState).toEqual({
      selected: false,
      disabled: false,
    });

    const unplayable = screen.getByTestId('hand-card-blueSkip');
    expect(unplayable.props.accessibilityLabel).toBe('Blue Skip');
    expect(unplayable.props.accessibilityState).toEqual({
      selected: false,
      disabled: true,
    });

    expect(styleOf('hand-card-red5').zIndex).toBeGreaterThan(
      styleOf('hand-card-wild').zIndex ?? 0,
    );
    expect(styleOf('hand-card-red5').zIndex).toBeGreaterThan(
      styleOf('hand-card-blueSkip').zIndex ?? 0,
    );
  });

  it('overlaps cards using the measured-width step formula', async () => {
    const { element } = renderHand();
    await render(element);

    // Fallback width is 360: step = min(84, (360 - 76) / 2) = 84.
    expect(styleOf('hand-card-red5').marginLeft).toBe(0);
    expect(styleOf('hand-card-wild').marginLeft).toBe(8);
    expect(styleOf('hand-card-blueSkip').marginLeft).toBe(8);

    await fireEvent(screen.getByTestId('hand-row'), 'layout', {
      nativeEvent: { layout: { width: 200, height: 106, x: 0, y: 0 } },
    });

    // Width 200: step = min(84, (200 - 76) / 2) = 62 -> marginLeft = -14.
    expect(styleOf('hand-card-red5').marginLeft).toBe(0);
    expect(styleOf('hand-card-wild').marginLeft).toBe(-14);
    expect(styleOf('hand-card-blueSkip').marginLeft).toBe(-14);
  });

  it('caps the hand step at card width plus the 8dp gap on wide layouts', async () => {
    const cards: Card[] = Array.from({ length: 6 }, (_, index) => ({
      id: `c${index}`,
      kind: 'number',
      color: 'red',
      value: index,
    }));
    const { element } = renderHand({
      hand: cards,
      playableIds: cards.map((card) => card.id),
    });
    await render(element);

    await fireEvent(screen.getByTestId('hand-row'), 'layout', {
      nativeEvent: { layout: { width: 1000, height: 106, x: 0, y: 0 } },
    });

    expect(styleOf('hand-card-c0').marginLeft).toBe(0);
    expect(styleOf('hand-card-c1').marginLeft).toBe(8);
    expect(styleOf('hand-card-c5').marginLeft).toBe(8);
  });

  it('shows the drawn marker only on the drawn card', async () => {
    const withDrawn = renderHand({ drawnCardId: 'red5' });
    const view = await render(withDrawn.element);

    expect(
      within(screen.getByTestId('hand-card-red5')).getByTestId('drawn-marker'),
    ).toBeOnTheScreen();
    expect(within(screen.getByTestId('drawn-marker')).getByText('+')).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('hand-card-wild')).queryByTestId(
        'drawn-marker',
      ),
    ).toBeNull();
    await view.unmount();

    const withoutDrawn = renderHand({ drawnCardId: null });
    await render(withoutDrawn.element);
    expect(screen.queryByTestId('drawn-marker')).toBeNull();
  });

  it('shows Keep & pass only when canPass and calls onPassTurn', async () => {
    const hidden = renderHand({ canPass: false });
    const hiddenView = await render(hidden.element);
    expect(
      screen.queryByRole('button', { name: 'Keep and pass' }),
    ).toBeNull();
    await hiddenView.unmount();

    const { onPassTurn, element } = renderHand({ canPass: true });
    await render(element);

    const pass = screen.getByRole('button', { name: 'Keep and pass' });
    expect(pass).toBeOnTheScreen();
    expect(screen.getByText('Keep & pass')).toBeOnTheScreen();

    await fireEvent.press(pass);
    expect(onPassTurn).toHaveBeenCalledTimes(1);
  });

  it('disables Keep & pass when disabled and blocks presses', async () => {
    const { onPassTurn, element } = renderHand({
      canPass: true,
      disabled: true,
    });
    await render(element);

    const pass = screen.getByRole('button', { name: 'Keep and pass' });
    expect(pass.props.accessibilityState).toMatchObject({
      disabled: true,
    });

    await fireEvent.press(pass);
    expect(onPassTurn).not.toHaveBeenCalled();
  });
});

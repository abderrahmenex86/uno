import { type ComponentProps } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { RoomPlayerInfo } from '@uno/protocol';

import { Seat } from '@/components/Seat';
import { palette } from '@/theme/tokens';

const aya: RoomPlayerInfo = {
  id: 'p2',
  name: 'Aya',
  isHost: false,
  online: true,
  cardCount: 4,
  score: 0,
};

function styleOf(testID: string): ViewStyle {
  const node = screen.getByTestId(testID);
  return (
    StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>) ??
    ({} as ViewStyle)
  );
}

function renderSeat(
  overrides: Partial<ComponentProps<typeof Seat>> = {},
) {
  const onCatchUno = jest.fn();
  const element = (
    <Seat
      player={aya}
      tintIndex={1}
      isCurrent={false}
      unoWindowOpen={false}
      canCatchUno={false}
      autoPlayInMs={null}
      onCatchUno={onCatchUno}
      {...overrides}
    />
  );
  return { onCatchUno, element };
}

describe('Seat', () => {
  it('exposes the pinned accessible seat label with name, count and presence', async () => {
    const { element } = renderSeat();
    await render(element);

    expect(screen.getByLabelText('Aya, 4 cards, online')).toBeOnTheScreen();
    expect(screen.getByLabelText('Aya, 4 cards, online')).toBe(
      screen.getByTestId('seat-info-p2'),
    );
  });

  it('includes host and their turn in the seat accessibility label', async () => {
    const { element } = renderSeat({
      player: { ...aya, isHost: true },
      isCurrent: true,
    });
    await render(element);

    expect(
      screen.getByLabelText('Aya, 4 cards, online, host, their turn'),
    ).toBeOnTheScreen();
  });

  it('reports offline in the seat label and dims the seat', async () => {
    const { element } = renderSeat({
      player: { ...aya, online: false },
    });
    await render(element);

    expect(screen.getByLabelText('Aya, 4 cards, offline')).toBeOnTheScreen();
    expect(styleOf('seat-p2').opacity).toBeLessThan(1);
    expect(screen.getByText('offline')).toBeOnTheScreen();
    expect(styleOf('avatar-presence').backgroundColor).toBe(palette.cream);
  });

  it('renders the name, card count, mini card icon and presence dot', async () => {
    const { element } = renderSeat();
    await render(element);

    expect(screen.getByText('Aya')).toBeOnTheScreen();
    expect(screen.getByText('4')).toBeOnTheScreen();
    expect(screen.getByTestId('avatar-presence')).toBeOnTheScreen();
    expect(styleOf('avatar-presence').backgroundColor).toBe(palette.ink);
    expect(styleOf('seat-p2').opacity).toBeUndefined();
  });

  it('shows the host star only for the host', async () => {
    const hostView = renderSeat({ player: { ...aya, isHost: true } });
    const host = await render(hostView.element);
    expect(screen.getByTestId('host-star')).toBeOnTheScreen();
    await host.unmount();

    const guestView = renderSeat();
    await render(guestView.element);
    expect(screen.queryByTestId('host-star')).toBeNull();
  });

  it('shows the current-turn highlight only when it is their turn', async () => {
    const currentView = renderSeat({ isCurrent: true });
    const current = await render(currentView.element);
    expect(screen.getByTestId('seat-highlight')).toBeOnTheScreen();
    await current.unmount();

    const idleView = renderSeat({ isCurrent: false });
    await render(idleView.element);
    expect(screen.queryByTestId('seat-highlight')).toBeNull();
  });

  it('shows the auto-play countdown only for an offline current player with a delay', async () => {
    const { element } = renderSeat({
      player: { ...aya, online: false },
      isCurrent: true,
      autoPlayInMs: 12_000,
    });
    await render(element);

    expect(
      within(screen.getByTestId('seat-info-p2')).getByText(
        'auto-play in 12s',
      ),
    ).toBeOnTheScreen();
  });

  it('rounds the auto-play countdown up and clamps at zero', async () => {
    const roundedView = renderSeat({
      player: { ...aya, online: false },
      isCurrent: true,
      autoPlayInMs: 1_001,
    });
    const rounded = await render(roundedView.element);
    expect(screen.getByText('auto-play in 2s')).toBeOnTheScreen();
    await rounded.unmount();

    const zeroView = renderSeat({
      player: { ...aya, online: false },
      isCurrent: true,
      autoPlayInMs: 0,
    });
    await render(zeroView.element);
    expect(screen.getByText('auto-play in 0s')).toBeOnTheScreen();
  });

  it('hides the countdown when online, not current, or without a delay', async () => {
    const cases: Partial<ComponentProps<typeof Seat>>[] = [
      { player: { ...aya, online: true }, isCurrent: true, autoPlayInMs: 12_000 },
      { player: { ...aya, online: false }, isCurrent: false, autoPlayInMs: 12_000 },
      { player: { ...aya, online: false }, isCurrent: true, autoPlayInMs: null },
    ];
    for (const overrides of cases) {
      const { element } = renderSeat(overrides);
      const view = await render(element);
      expect(screen.queryByText(/auto-play in/)).toBeNull();
      await view.unmount();
    }
  });

  it('shows the UNO sticker when the player is down to one card and not catchable', async () => {
    const { element } = renderSeat({
      player: { ...aya, cardCount: 1 },
    });
    await render(element);

    expect(screen.getByTestId('uno-sticker')).toBeOnTheScreen();
    expect(screen.getByText('UNO!')).toBeOnTheScreen();
    expect(
      screen.queryByRole('button', { name: 'Catch UNO, Aya' }),
    ).toBeNull();
  });

  it('does not show the UNO sticker when cardCount is not 1', async () => {
    const { element } = renderSeat();
    await render(element);

    expect(screen.queryByTestId('uno-sticker')).toBeNull();
  });

  it('shows Catch UNO as a sibling outside the accessible seat block and sends catchUno', async () => {
    const { onCatchUno, element } = renderSeat({
      player: { ...aya, cardCount: 1 },
      unoWindowOpen: true,
      canCatchUno: true,
    });
    await render(element);

    const info = screen.getByTestId('seat-info-p2');
    expect(info).toBe(screen.getByLabelText('Aya, 1 cards, online'));
    expect(
      within(info).queryByRole('button', { name: 'Catch UNO, Aya' }),
    ).toBeNull();

    const button = screen.getByRole('button', { name: 'Catch UNO, Aya' });
    expect(button).toBeOnTheScreen();
    expect(screen.getByText('Catch UNO!')).toBeOnTheScreen();
    expect(screen.queryByTestId('uno-sticker')).toBeNull();

    await fireEvent.press(button);
    expect(onCatchUno).toHaveBeenCalledTimes(1);
    expect(onCatchUno).toHaveBeenCalledWith('p2');
  });

  it('requires both the window to be open and canCatchUno to show Catch UNO', async () => {
    const cases: Partial<ComponentProps<typeof Seat>>[] = [
      { unoWindowOpen: false, canCatchUno: true },
      { unoWindowOpen: true, canCatchUno: false },
    ];
    for (const overrides of cases) {
      const { element } = renderSeat(overrides);
      const view = await render(element);
      expect(
        screen.queryByRole('button', { name: 'Catch UNO, Aya' }),
      ).toBeNull();
      await view.unmount();
    }
  });

  it('disables Catch UNO and blocks callbacks when disabled', async () => {
    const { onCatchUno, element } = renderSeat({
      unoWindowOpen: true,
      canCatchUno: true,
      disabled: true,
    });
    await render(element);

    const button = screen.getByRole('button', { name: 'Catch UNO, Aya' });
    expect(button.props.accessibilityState).toMatchObject({
      disabled: true,
    });

    await fireEvent.press(button);
    expect(onCatchUno).not.toHaveBeenCalled();
  });
});

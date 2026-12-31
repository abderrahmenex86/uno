import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { Card, SeerPlayerHand } from '@uno/protocol';

import { SeerRevealModal } from '@/components/sheets/SeerRevealModal';

const red5: Card = { id: 'red5', kind: 'number', color: 'red', value: 5 };
const wild: Card = { id: 'wild', kind: 'wild', color: null, value: null };
const blueSkip: Card = {
  id: 'blueSkip',
  kind: 'skip',
  color: 'blue',
  value: null,
};
const green7: Card = { id: 'green7', kind: 'number', color: 'green', value: 7 };

const players: SeerPlayerHand[] = [
  { playerId: 'p2', name: 'Aya', cards: [red5, wild] },
  { playerId: 'p3', name: 'Yacine', cards: [blueSkip] },
  { playerId: 'p4', name: 'Sami', cards: [green7] },
];

describe('SeerRevealModal', () => {
  it('renders nothing when players is null', async () => {
    const onClose = jest.fn();
    const { toJSON } = await render(
      <SeerRevealModal players={null} onClose={onClose} />,
    );

    expect(toJSON()).toBeNull();
    expect(screen.queryByText('Seer')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('renders nothing when players is empty', async () => {
    const { toJSON } = await render(
      <SeerRevealModal players={[]} onClose={() => {}} />,
    );

    expect(toJSON()).toBeNull();
    expect(screen.queryByText('Seer')).toBeNull();
  });

  it('renders every opponent name and card label inside a scrollable modal', async () => {
    const onClose = jest.fn();
    await render(<SeerRevealModal players={players} onClose={onClose} />);

    const modal = screen.getByTestId('seer-reveal-modal');
    const title = within(modal).getByText('Seer');
    expect(title.props.accessibilityRole).toBe('header');
    expect(screen.getByTestId('seer-reveal-scroll')).toBeOnTheScreen();
    expect(screen.getByTestId('seer-reveal-backdrop')).toHaveProp(
      'accessibilityViewIsModal',
      true,
    );

    for (const player of players) {
      const block = within(modal).getByTestId(
        `seer-player-${player.playerId}`,
      );
      expect(within(block).getByText(player.name)).toBeOnTheScreen();
      for (const card of player.cards) {
        const label = card.id === 'red5'
          ? 'Red 5'
          : card.id === 'wild'
            ? 'Wild'
            : card.id === 'blueSkip'
              ? 'Blue Skip'
              : 'Green 7';
        expect(within(block).getByLabelText(label)).toBeOnTheScreen();
      }
    }
  });

  it('closes with the Close button and Android requestClose', async () => {
    const onClose = jest.fn();
    await render(<SeerRevealModal players={players} onClose={onClose} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    await fireEvent(
      screen.getByTestId('seer-reveal-modal'),
      'requestClose',
    );
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

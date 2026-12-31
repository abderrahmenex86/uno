import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ItemId } from '@uno/protocol';

import {
  ShopSheet,
  type ShopSheetProps,
} from '@/components/sheets/ShopSheet';

function makeProps(overrides: Partial<ShopSheetProps> = {}): ShopSheetProps {
  return {
    visible: true,
    canUse: true,
    points: 1000,
    inventory: { truth: 0, dare: 0, seer: 0, shield: 0, boost: 0 },
    onBuy: jest.fn(),
    onUse: jest.fn(),
    onClose: jest.fn(),
    ...overrides,
  };
}

function inventory(
  values: Partial<Record<ItemId, number>> = {},
): Record<ItemId, number> {
  return { truth: 0, dare: 0, seer: 0, shield: 0, boost: 0, ...values };
}

describe('ShopSheet', () => {
  it('renders nothing when hidden', async () => {
    const { toJSON } = await render(<ShopSheet {...makeProps({ visible: false })} />);

    expect(toJSON()).toBeNull();
    expect(screen.queryByTestId('sheet-backdrop')).toBeNull();
    expect(screen.queryByTestId('wallet-points')).toBeNull();
  });

  it('shows the title, balance, item details, prices, and owned counts', async () => {
    await render(
      <ShopSheet
        {...makeProps({
          points: 250,
          inventory: inventory({ truth: 1, dare: 0 }),
        })}
      />,
    );

    expect(screen.getByText('Shop')).toBeOnTheScreen();
    expect(screen.getByTestId('wallet-points')).toHaveTextContent('250 pts');

    const truth = screen.getByTestId('shop-item-truth');
    expect(within(truth).getByText('Truth')).toBeOnTheScreen();
    expect(
      within(truth).getByText(
        'Ask any player a question they must answer honestly.',
      ),
    ).toBeOnTheScreen();
    expect(within(truth).getByText('200 pts')).toBeOnTheScreen();
    expect(within(truth).getByText('Owned: 1')).toBeOnTheScreen();

    const dare = screen.getByTestId('shop-item-dare');
    expect(within(dare).getByText('Dare')).toBeOnTheScreen();
    expect(
      within(dare).getByText(
        'Challenge any player to do something they cannot refuse.',
      ),
    ).toBeOnTheScreen();
    expect(within(dare).getByText('700 pts')).toBeOnTheScreen();
    expect(within(dare).getByText('Owned: 0')).toBeOnTheScreen();
  });

  it('disables Buy buttons when points are below the price and ignores presses', async () => {
    const props = makeProps({ points: 100, inventory: inventory() });
    await render(<ShopSheet {...props} />);

    const buyTruth = screen.getByRole('button', { name: 'Buy Truth' });
    const buyDare = screen.getByRole('button', { name: 'Buy Dare' });
    expect(buyTruth).toBeDisabled();
    expect(buyDare).toBeDisabled();

    await fireEvent.press(buyTruth);
    await fireEvent.press(buyDare);
    expect(props.onBuy).not.toHaveBeenCalled();
  });

  it('enables affordable Buy buttons and calls onBuy with the item id', async () => {
    const props = makeProps({ points: 700, inventory: inventory() });
    await render(<ShopSheet {...props} />);

    const buyTruth = screen.getByRole('button', { name: 'Buy Truth' });
    const buyDare = screen.getByRole('button', { name: 'Buy Dare' });
    expect(buyTruth).toBeEnabled();
    expect(buyDare).toBeEnabled();

    await fireEvent.press(buyTruth);
    expect(props.onBuy).toHaveBeenLastCalledWith('truth');
    await fireEvent.press(buyDare);
    expect(props.onBuy).toHaveBeenLastCalledWith('dare');
    expect(props.onBuy).toHaveBeenCalledTimes(2);
  });

  it('shows Use only when use is allowed and the item is owned', async () => {
    const props = makeProps({
      canUse: true,
      inventory: inventory({ truth: 2, dare: 0 }),
    });
    const { rerender } = await render(<ShopSheet {...props} />);

    expect(screen.getByRole('button', { name: 'Use Truth' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Use Dare' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Use Truth' }));
    expect(props.onUse).toHaveBeenCalledWith('truth');

    await rerender(
      <ShopSheet
        {...props}
        canUse={false}
        inventory={inventory({ truth: 2, dare: 0 })}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Use Truth' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Use Dare' })).toBeNull();
  });

  it('calls onClose from Close, the backdrop, and modal requestClose', async () => {
    const props = makeProps();
    await render(<ShopSheet {...props} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(props.onClose).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByTestId('sheet-backdrop'));
    expect(props.onClose).toHaveBeenCalledTimes(2);

    await fireEvent(screen.getByTestId('shop-modal'), 'requestClose');
    expect(props.onClose).toHaveBeenCalledTimes(3);
  });
});

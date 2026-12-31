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
    permanentSpecialBoost: false,
    tableBoosted: false,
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

  it('renders all six shop entries with names, descriptions, prices, and owned states', async () => {
    await render(
      <ShopSheet
        {...makeProps({
          points: 2000,
          inventory: inventory({
            truth: 1,
            seer: 2,
            shield: 1,
            boost: 3,
          }),
          permanentSpecialBoost: true,
        })}
      />,
    );

    const entries = [
      [
        'truth',
        'Truth',
        'Ask any player a question they must answer honestly.',
        '200 pts',
        'Owned: 1',
      ],
      [
        'dare',
        'Dare',
        'Challenge any player to do something they cannot refuse.',
        '700 pts',
        'Owned: 0',
      ],
      [
        'seer',
        'Seer',
        "See every opponent's current hand once during a match.",
        '150 pts',
        'Owned: 2',
      ],
      [
        'shield',
        'Shield',
        'Discard the pending draw penalty aimed at you once during a match.',
        '200 pts',
        'Owned: 1',
      ],
      [
        'boost',
        'Special Boost',
        '50% more special cards in the deck for one match.',
        '250 pts',
        'Owned: 3',
      ],
      [
        'permanent_boost',
        'Permanent Boost',
        'Permanent 50% special-card boost in every match you play.',
        '1500 pts',
        'Owned: Yes',
      ],
    ] as const;

    for (const [id, name, description, price, owned] of entries) {
      const card = screen.getByTestId(`shop-item-${id}`);
      expect(within(card).getByText(name)).toBeOnTheScreen();
      expect(within(card).getByText(description)).toBeOnTheScreen();
      expect(within(card).getByText(price)).toBeOnTheScreen();
      expect(within(card).getByText(owned)).toBeOnTheScreen();
    }
  });

  it('shows the permanent boost as not owned and disables Buy once owned', async () => {
    const props = makeProps({ points: 5000, permanentSpecialBoost: false });
    const { rerender } = await render(<ShopSheet {...props} />);

    const permanent = screen.getByTestId('shop-item-permanent_boost');
    expect(within(permanent).getByText('Owned: No')).toBeOnTheScreen();

    await rerender(<ShopSheet {...props} permanentSpecialBoost />);

    expect(
      within(screen.getByTestId('shop-item-permanent_boost')).getByText(
        'Owned: Yes',
      ),
    ).toBeOnTheScreen();
    const buyPermanent = screen.getByRole('button', {
      name: 'Buy Permanent Boost',
    });
    expect(buyPermanent).toBeDisabled();

    await fireEvent.press(buyPermanent);
    expect(props.onBuy).not.toHaveBeenCalled();
  });

  it('buys affordable new items and passes their shop ids', async () => {
    const props = makeProps({ points: 2000 });
    await render(<ShopSheet {...props} />);

    const purchases = [
      ['Buy Seer', 'seer'],
      ['Buy Shield', 'shield'],
      ['Buy Special Boost', 'boost'],
      ['Buy Permanent Boost', 'permanent_boost'],
    ] as const;

    for (const [label, id] of purchases) {
      const button = screen.getByRole('button', { name: label });
      expect(button).toBeEnabled();
      await fireEvent.press(button);
      expect(props.onBuy).toHaveBeenLastCalledWith(id);
    }
    expect(props.onBuy).toHaveBeenCalledTimes(4);
  });

  it('offers Special Boost Use only in lobby when owned and not already boosted', async () => {
    const props = makeProps({
      canUse: true,
      inventory: inventory({ boost: 1 }),
    });
    const { rerender } = await render(<ShopSheet {...props} />);

    const useBoost = screen.getByRole('button', {
      name: 'Use Special Boost',
    });
    expect(useBoost).toBeOnTheScreen();
    await fireEvent.press(useBoost);
    expect(props.onUse).toHaveBeenCalledWith('boost');

    await rerender(<ShopSheet {...props} tableBoosted />);
    expect(
      screen.queryByRole('button', { name: 'Use Special Boost' }),
    ).toBeNull();
    expect(
      within(screen.getByTestId('shop-item-boost')).getByText(
        'Special boost active',
      ),
    ).toBeOnTheScreen();

    await rerender(<ShopSheet {...props} permanentSpecialBoost />);
    expect(
      screen.queryByRole('button', { name: 'Use Special Boost' }),
    ).toBeNull();
    expect(
      within(screen.getByTestId('shop-item-boost')).getByText(
        'Permanent boost active',
      ),
    ).toBeOnTheScreen();

    await rerender(<ShopSheet {...props} canUse={false} />);
    expect(
      screen.queryByRole('button', { name: 'Use Special Boost' }),
    ).toBeNull();
    expect(screen.queryByText('Special boost active')).toBeNull();
    expect(screen.queryByText('Permanent boost active')).toBeNull();

    await rerender(<ShopSheet {...props} inventory={inventory()} />);
    expect(
      screen.queryByRole('button', { name: 'Use Special Boost' }),
    ).toBeNull();
  });

  it('shows no Use button for Seer, Shield, or Permanent Boost', async () => {
    await render(
      <ShopSheet
        {...makeProps({
          canUse: true,
          points: 2000,
          inventory: inventory({ seer: 1, shield: 1 }),
          permanentSpecialBoost: true,
        })}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Use Seer' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Use Shield' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Use Permanent Boost' }),
    ).toBeNull();
  });

  it('disables Buy buttons when points are below the price and ignores presses', async () => {
    const props = makeProps({ points: 100, inventory: inventory() });
    await render(<ShopSheet {...props} />);

    const buyTruth = screen.getByRole('button', { name: 'Buy Truth' });
    const buyDare = screen.getByRole('button', { name: 'Buy Dare' });
    const buyPermanent = screen.getByRole('button', {
      name: 'Buy Permanent Boost',
    });
    expect(buyTruth).toBeDisabled();
    expect(buyDare).toBeDisabled();
    expect(buyPermanent).toBeDisabled();

    await fireEvent.press(buyTruth);
    await fireEvent.press(buyDare);
    await fireEvent.press(buyPermanent);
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

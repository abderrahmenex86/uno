import type { ItemId } from '@uno/protocol';

import { SHOP_ITEMS, shopItem, shopItemName } from '@/game/shop';

describe('shop catalog', () => {
  it('lists truth and dare with exact names, descriptions and prices', () => {
    expect(SHOP_ITEMS).toHaveLength(2);
    expect(SHOP_ITEMS).toEqual([
      {
        id: 'truth',
        name: 'Truth',
        description: 'Ask any player a question they must answer honestly.',
        price: 200,
      },
      {
        id: 'dare',
        name: 'Dare',
        description:
          'Challenge any player to do something they cannot refuse.',
        price: 700,
      },
    ]);
  });

  it('returns the catalog entry for each item id', () => {
    expect(shopItem('truth')).toEqual(SHOP_ITEMS[0]);
    expect(shopItem('dare')).toEqual(SHOP_ITEMS[1]);
  });

  it('throws for an unknown item id', () => {
    expect(() => shopItem('bogus' as ItemId)).toThrow();
  });

  it('returns catalog names for known item ids', () => {
    expect(shopItemName('truth')).toBe('Truth');
    expect(shopItemName('dare')).toBe('Dare');
  });

  it('humanizes unknown future item ids for display', () => {
    expect(shopItemName('mystery' as ItemId)).toBe('Mystery');
    expect(shopItemName('pick_your_poison' as ItemId)).toBe('Pick your poison');
    expect(shopItemName('group-truths' as ItemId)).toBe('Group truths');
  });
});

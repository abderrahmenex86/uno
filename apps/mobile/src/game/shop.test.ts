import type { ItemId } from '@uno/protocol';

import { SHOP_ITEMS, shopItem, shopItemName } from '@/game/shop';

describe('shop catalog', () => {
  it('lists all six shop entries with exact names, descriptions, prices and kinds', () => {
    expect(SHOP_ITEMS).toHaveLength(6);
    expect(SHOP_ITEMS).toEqual([
      {
        id: 'truth',
        name: 'Truth',
        description: 'Ask any player a question they must answer honestly.',
        price: 200,
        kind: 'social',
      },
      {
        id: 'dare',
        name: 'Dare',
        description:
          'Challenge any player to do something they cannot refuse.',
        price: 700,
        kind: 'social',
      },
      {
        id: 'seer',
        name: 'Seer',
        description: "See every opponent's current hand once during a match.",
        price: 150,
        kind: 'ingame',
      },
      {
        id: 'shield',
        name: 'Shield',
        description:
          'Discard the pending draw penalty aimed at you once during a match.',
        price: 200,
        kind: 'ingame',
      },
      {
        id: 'boost',
        name: 'Special Boost',
        description: '50% more special cards in the deck for one match.',
        price: 250,
        kind: 'boost',
      },
      {
        id: 'permanent_boost',
        name: 'Permanent Boost',
        description:
          'Permanent 50% special-card boost in every match you play.',
        price: 1500,
        kind: 'permanent',
      },
    ]);
  });

  it('returns the catalog entry for each item id', () => {
    expect(shopItem('truth')).toEqual(SHOP_ITEMS[0]);
    expect(shopItem('dare')).toEqual(SHOP_ITEMS[1]);
    expect(shopItem('seer')).toEqual(SHOP_ITEMS[2]);
    expect(shopItem('shield')).toEqual(SHOP_ITEMS[3]);
    expect(shopItem('boost')).toEqual(SHOP_ITEMS[4]);
    expect(shopItem('permanent_boost')).toEqual(SHOP_ITEMS[5]);
  });

  it('throws for an unknown item id', () => {
    expect(() => shopItem('bogus' as ItemId)).toThrow();
  });

  it('returns catalog names for known item ids', () => {
    expect(shopItemName('truth')).toBe('Truth');
    expect(shopItemName('dare')).toBe('Dare');
    expect(shopItemName('seer')).toBe('Seer');
    expect(shopItemName('shield')).toBe('Shield');
    expect(shopItemName('boost')).toBe('Special Boost');
    expect(shopItemName('permanent_boost')).toBe('Permanent Boost');
  });

  it('humanizes unknown future item ids for display', () => {
    expect(shopItemName('mystery' as ItemId)).toBe('Mystery');
    expect(shopItemName('pick_your_poison' as ItemId)).toBe('Pick your poison');
    expect(shopItemName('group-truths' as ItemId)).toBe('Group truths');
  });
});

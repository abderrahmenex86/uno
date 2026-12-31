import type { ItemId, ShopItemId, SocialItemId } from '@uno/protocol';

export interface ShopItemDef {
  id: ShopItemId;
  name: string;
  description: string;
  price: number;
  kind: 'social' | 'ingame' | 'boost' | 'permanent';
}

export const SHOP_ITEMS: readonly ShopItemDef[] = [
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
    description: 'Challenge any player to do something they cannot refuse.',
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
];

export function shopItem(id: ShopItemId): ShopItemDef {
  const item = SHOP_ITEMS.find((entry) => entry.id === id);
  if (item === undefined) {
    throw new Error(`Unknown shop item: ${id}`);
  }
  return item;
}

export function isConsumableItem(
  item: ShopItemDef,
): item is ShopItemDef & { id: ItemId } {
  return item.kind !== 'permanent';
}

export function isSocialItem(
  item: ShopItemDef,
): item is ShopItemDef & { id: SocialItemId } {
  return item.kind === 'social';
}

export function shopItemName(id: ShopItemId): string {
  const item = SHOP_ITEMS.find((entry) => entry.id === id);
  if (item !== undefined) {
    return item.name;
  }
  const cleaned = id.replace(/[_-]+/g, ' ').trim();
  if (cleaned.length === 0) {
    return 'Item';
  }
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

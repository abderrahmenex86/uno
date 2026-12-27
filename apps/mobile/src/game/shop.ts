import type { ItemId } from '@uno/protocol';

export interface ShopItemDef {
  id: ItemId;
  name: string;
  description: string;
  price: number;
}

export const SHOP_ITEMS: readonly ShopItemDef[] = [
  {
    id: 'truth',
    name: 'Truth',
    description: 'Ask any player a question they must answer honestly.',
    price: 200,
  },
  {
    id: 'dare',
    name: 'Dare',
    description: 'Challenge any player to do something they cannot refuse.',
    price: 700,
  },
];

export function shopItem(id: ItemId): ShopItemDef {
  const item = SHOP_ITEMS.find((entry) => entry.id === id);
  if (item === undefined) {
    throw new Error(`Unknown shop item: ${id}`);
  }
  return item;
}

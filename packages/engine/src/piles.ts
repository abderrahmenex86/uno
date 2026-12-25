import { shuffle } from './rng';
import type { Card } from './types';

export interface Piles {
  drawPile: Card[];
  discardPile: Card[];
  rngState: number;
}

export function takeCards(piles: Piles, count: number): { piles: Piles; cards: Card[] } {
  const drawPile = [...piles.drawPile];
  const discardPile = [...piles.discardPile];
  let rngState = piles.rngState;
  const cards: Card[] = [];

  while (cards.length < count) {
    if (drawPile.length === 0) {
      if (discardPile.length <= 1) break;
      const top = discardPile[discardPile.length - 1];
      const shuffled = shuffle(discardPile.slice(0, -1), rngState);
      drawPile.push(...shuffled.items);
      rngState = shuffled.rngState;
      discardPile.length = 0;
      discardPile.push(top);
    }

    const card = drawPile.pop();
    if (card === undefined) break;
    cards.push(card);
  }

  return { piles: { drawPile, discardPile, rngState }, cards };
}

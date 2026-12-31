import type { Card, CardKind, Color } from './types';

const COLORS: Color[] = ['red', 'yellow', 'green', 'blue'];
const ACTION_KINDS: CardKind[] = ['skip', 'reverse', 'draw2'];
const COPIES = ['a', 'b'] as const;

export function createDeck(options?: { specialBoost?: boolean }): Card[] {
  const specialBoost = options?.specialBoost === true;
  const maxNumber = specialBoost ? 7 : 9;
  const actionCopies = specialBoost ? [...COPIES, 'c'] : COPIES;
  const wildCount = specialBoost ? 6 : 4;
  const deck: Card[] = [];

  for (const color of COLORS) {
    deck.push({ id: `${color}:number:0:a`, kind: 'number', color, value: 0 });
    for (let value = 1; value <= maxNumber; value++) {
      for (const copy of COPIES) {
        deck.push({ id: `${color}:number:${value}:${copy}`, kind: 'number', color, value });
      }
    }
    for (const kind of ACTION_KINDS) {
      for (const copy of actionCopies) {
        deck.push({ id: `${color}:${kind}:${copy}`, kind, color, value: null });
      }
    }
  }

  for (let i = 1; i <= wildCount; i++) {
    deck.push({ id: `wild:${i}`, kind: 'wild', color: null, value: null });
    deck.push({ id: `wild4:${i}`, kind: 'wild4', color: null, value: null });
  }

  return deck;
}

export function cardPoints(card: Card): number {
  switch (card.kind) {
    case 'number':
      return card.value ?? 0;
    case 'skip':
    case 'reverse':
    case 'draw2':
      return 20;
    case 'wild':
    case 'wild4':
      return 50;
  }
}

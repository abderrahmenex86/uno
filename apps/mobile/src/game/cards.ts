import type { Card, Color } from '@uno/protocol';

export const COLOR_NAMES: Record<Color, string> = {
  red: 'Red',
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
};

export type CardVisualState =
  | 'default'
  | 'playable'
  | 'dim'
  | 'selected'
  | 'lifted';

export function cardLabel(card: Card): string {
  if (card.kind === 'wild') {
    return 'Wild';
  }
  if (card.kind === 'wild4') {
    return 'Wild Draw Four';
  }

  const colorName = card.color ? `${COLOR_NAMES[card.color]} ` : '';

  switch (card.kind) {
    case 'number':
      return `${colorName}${card.value}`;
    case 'skip':
      return `${colorName}Skip`;
    case 'reverse':
      return `${colorName}Reverse`;
    case 'draw2':
      return `${colorName}Draw Two`;
  }
}

export function cardAccessibilityLabel(
  card: Card,
  state: CardVisualState,
): string {
  const label = cardLabel(card);
  if (state === 'playable' || state === 'lifted') {
    return `${label}, playable`;
  }
  if (state === 'selected') {
    return `${label}, selected`;
  }
  return label;
}

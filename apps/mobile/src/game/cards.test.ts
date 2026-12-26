import type { Card } from '@uno/protocol';

import {
  COLOR_NAMES,
  cardAccessibilityLabel,
  cardLabel,
  type CardVisualState,
} from '@/game/cards';

function makeCard(overrides: Partial<Card>): Card {
  return {
    id: 'card-1',
    kind: 'number',
    color: 'red',
    value: 7,
    ...overrides,
  };
}

describe('COLOR_NAMES', () => {
  it('maps every suit color to its display name', () => {
    expect(COLOR_NAMES).toEqual({
      red: 'Red',
      yellow: 'Yellow',
      green: 'Green',
      blue: 'Blue',
    });
  });
});

describe('cardLabel', () => {
  it('labels number cards with color and value', () => {
    expect(cardLabel(makeCard({ color: 'red', value: 7 }))).toBe('Red 7');
    expect(cardLabel(makeCard({ color: 'blue', value: 0 }))).toBe('Blue 0');
  });

  it('labels colored action cards', () => {
    expect(cardLabel(makeCard({ kind: 'skip', color: 'blue', value: null }))).toBe(
      'Blue Skip',
    );
    expect(
      cardLabel(makeCard({ kind: 'reverse', color: 'green', value: null })),
    ).toBe('Green Reverse');
    expect(
      cardLabel(makeCard({ kind: 'draw2', color: 'yellow', value: null })),
    ).toBe('Yellow Draw Two');
  });

  it('labels wild cards without a color', () => {
    expect(cardLabel(makeCard({ kind: 'wild', color: null, value: null }))).toBe(
      'Wild',
    );
    expect(
      cardLabel(makeCard({ kind: 'wild4', color: null, value: null })),
    ).toBe('Wild Draw Four');
  });
});

describe('cardAccessibilityLabel', () => {
  const states: CardVisualState[] = [
    'default',
    'playable',
    'dim',
    'selected',
    'lifted',
  ];

  it('appends ", playable" for playable and lifted states', () => {
    const card = makeCard({ color: 'red', value: 7 });
    expect(cardAccessibilityLabel(card, 'playable')).toBe('Red 7, playable');
    expect(cardAccessibilityLabel(card, 'lifted')).toBe('Red 7, playable');
  });

  it('appends ", selected" for the selected state', () => {
    const card = makeCard({ color: 'red', value: 7 });
    expect(cardAccessibilityLabel(card, 'selected')).toBe('Red 7, selected');
  });

  it('leaves default and dim labels unchanged', () => {
    const card = makeCard({ kind: 'wild', color: null, value: null });
    expect(cardAccessibilityLabel(card, 'default')).toBe('Wild');
    expect(cardAccessibilityLabel(card, 'dim')).toBe('Wild');
  });

  it('handles every state for a wild draw four', () => {
    const card = makeCard({ kind: 'wild4', color: null, value: null });
    const labels = Object.fromEntries(
      states.map((state) => [state, cardAccessibilityLabel(card, state)]),
    );
    expect(labels).toEqual({
      default: 'Wild Draw Four',
      playable: 'Wild Draw Four, playable',
      dim: 'Wild Draw Four',
      selected: 'Wild Draw Four, selected',
      lifted: 'Wild Draw Four, playable',
    });
  });
});

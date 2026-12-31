import { describe, expect, it } from 'vitest';
import { cardPoints, createDeck } from '../src/index';
import type { Card, CardKind, Color } from '../src/index';

const COLORS: Color[] = ['red', 'yellow', 'green', 'blue'];
const ACTION_KINDS: CardKind[] = ['skip', 'reverse', 'draw2'];

function card(kind: CardKind, color: Color | null, value: number | null): Card {
  return { id: 'test', kind, color, value };
}

describe('createDeck', () => {
  it('returns 108 cards with 108 unique ids', () => {
    const deck = createDeck();
    expect(deck).toHaveLength(108);
    expect(new Set(deck.map((c) => c.id)).size).toBe(108);
  });

  it('builds 19 number cards per color (one 0, two each 1-9)', () => {
    const deck = createDeck();
    for (const color of COLORS) {
      const numbers = deck.filter((c) => c.color === color && c.kind === 'number');
      expect(numbers).toHaveLength(19);
      expect(numbers.filter((c) => c.value === 0)).toHaveLength(1);
      for (let value = 1; value <= 9; value++) {
        expect(numbers.filter((c) => c.value === value)).toHaveLength(2);
      }
    }
  });

  it('builds two Skip, two Reverse, and two Draw Two per color', () => {
    const deck = createDeck();
    for (const color of COLORS) {
      for (const kind of ACTION_KINDS) {
        const actions = deck.filter((c) => c.color === color && c.kind === kind);
        expect(actions).toHaveLength(2);
        expect(actions.every((c) => c.value === null)).toBe(true);
      }
    }
  });

  it('builds four Wild and four Wild Four cards with no color or value', () => {
    const deck = createDeck();
    for (const kind of ['wild', 'wild4'] as const) {
      const wilds = deck.filter((c) => c.kind === kind);
      expect(wilds).toHaveLength(4);
      expect(wilds.every((c) => c.color === null && c.value === null)).toBe(true);
    }
  });

  it('keeps the standard composition of 76 numbers and 32 specials by default', () => {
    const deck = createDeck();
    const numbers = deck.filter((c) => c.kind === 'number');
    const specials = deck.filter((c) => c.kind !== 'number');
    expect(numbers).toHaveLength(76);
    expect(specials).toHaveLength(32);
  });

  it('follows the card id convention', () => {
    const deck = createDeck();
    const expectedIds = new Set<string>();
    for (const color of COLORS) {
      expectedIds.add(`${color}:number:0:a`);
      for (let value = 1; value <= 9; value++) {
        expectedIds.add(`${color}:number:${value}:a`);
        expectedIds.add(`${color}:number:${value}:b`);
      }
      for (const kind of ACTION_KINDS) {
        expectedIds.add(`${color}:${kind}:a`);
        expectedIds.add(`${color}:${kind}:b`);
      }
    }
    for (let i = 1; i <= 4; i++) {
      expectedIds.add(`wild:${i}`);
      expectedIds.add(`wild4:${i}`);
    }
    expect(new Set(deck.map((c) => c.id))).toEqual(expectedIds);
  });
});

describe('createDeck with specialBoost', () => {
  it('returns 108 cards with unique ids', () => {
    const deck = createDeck({ specialBoost: true });
    expect(deck).toHaveLength(108);
    expect(new Set(deck.map((c) => c.id)).size).toBe(108);
  });

  it('builds 60 number cards with values 0-7 only (no 8 or 9)', () => {
    const deck = createDeck({ specialBoost: true });
    const numbers = deck.filter((c) => c.kind === 'number');
    expect(numbers).toHaveLength(60);
    expect(numbers.some((c) => c.value === 8 || c.value === 9)).toBe(false);
    for (const color of COLORS) {
      const colorNumbers = numbers.filter((c) => c.color === color);
      expect(colorNumbers).toHaveLength(15);
      expect(colorNumbers.filter((c) => c.value === 0)).toHaveLength(1);
      for (let value = 1; value <= 7; value++) {
        expect(colorNumbers.filter((c) => c.value === value)).toHaveLength(2);
      }
    }
  });

  it('builds three Skip, three Reverse, and three Draw Two per color (36 total)', () => {
    const deck = createDeck({ specialBoost: true });
    const actions = deck.filter((c) => ACTION_KINDS.includes(c.kind));
    expect(actions).toHaveLength(36);
    for (const color of COLORS) {
      for (const kind of ACTION_KINDS) {
        const cards = actions.filter((c) => c.color === color && c.kind === kind);
        expect(cards).toHaveLength(3);
        expect(new Set(cards.map((c) => c.id))).toEqual(
          new Set([`${color}:${kind}:a`, `${color}:${kind}:b`, `${color}:${kind}:c`]),
        );
        expect(cards.every((c) => c.value === null)).toBe(true);
      }
    }
  });

  it('builds six Wild and six Wild Four cards with ids 1-6', () => {
    const deck = createDeck({ specialBoost: true });
    for (const kind of ['wild', 'wild4'] as const) {
      const wilds = deck.filter((c) => c.kind === kind);
      expect(wilds).toHaveLength(6);
      expect(new Set(wilds.map((c) => c.id))).toEqual(
        new Set(Array.from({ length: 6 }, (_, index) => `${kind}:${index + 1}`)),
      );
      expect(wilds.every((c) => c.color === null && c.value === null)).toBe(true);
    }
  });

  it('has 48 non-number cards total', () => {
    const deck = createDeck({ specialBoost: true });
    expect(deck.filter((c) => c.kind !== 'number')).toHaveLength(48);
  });
});

describe('cardPoints', () => {
  it('scores number cards at face value', () => {
    expect(cardPoints(card('number', 'red', 0))).toBe(0);
    expect(cardPoints(card('number', 'yellow', 5))).toBe(5);
    expect(cardPoints(card('number', 'green', 9))).toBe(9);
  });

  it('scores Skip, Reverse, and Draw Two at 20', () => {
    expect(cardPoints(card('skip', 'red', null))).toBe(20);
    expect(cardPoints(card('reverse', 'blue', null))).toBe(20);
    expect(cardPoints(card('draw2', 'green', null))).toBe(20);
  });

  it('scores Wild and Wild Four at 50', () => {
    expect(cardPoints(card('wild', null, null))).toBe(50);
    expect(cardPoints(card('wild4', null, null))).toBe(50);
  });
});

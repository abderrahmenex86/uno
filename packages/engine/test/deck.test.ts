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

import { describe, expect, it } from 'vitest';
import { takeCards } from '../src/index';
import type { Card, Piles } from '../src/index';

function card(index: number): Card {
  return { id: `d${index}`, kind: 'number', color: 'red', value: index };
}

function ids(cards: Card[]): string[] {
  return cards.map((c) => c.id);
}

describe('takeCards', () => {
  it('draws from the end of drawPile and leaves discardPile and rngState unchanged', () => {
    const input: Piles = {
      drawPile: [card(0), card(1), card(2)],
      discardPile: [card(3)],
      rngState: 42,
    };
    const snapshot = structuredClone(input);

    const result = takeCards(input, 2);

    expect(ids(result.cards)).toEqual(['d2', 'd1']);
    expect(ids(result.piles.drawPile)).toEqual(['d0']);
    expect(ids(result.piles.discardPile)).toEqual(['d3']);
    expect(result.piles.rngState).toBe(42);
    expect(input).toEqual(snapshot);
  });

  it('reshuffles the discard pile except its top card when drawPile is empty', () => {
    const input: Piles = {
      drawPile: [],
      discardPile: [card(0), card(1), card(2)],
      rngState: 7,
    };
    const snapshot = structuredClone(input);

    const result = takeCards(input, 2);

    expect(result.cards).toHaveLength(2);
    expect(new Set(ids(result.cards))).toEqual(new Set(['d0', 'd1']));
    expect(ids(result.piles.discardPile)).toEqual(['d2']);
    expect(result.piles.drawPile).toEqual([]);
    expect(result.piles.rngState).not.toBe(7);
    expect(input).toEqual(snapshot);
  });

  it('stops early when the discard pile has no cards left to reshuffle', () => {
    const input: Piles = {
      drawPile: [],
      discardPile: [card(0), card(1), card(2)],
      rngState: 7,
    };

    const result = takeCards(input, 10);

    expect(result.cards).toHaveLength(2);
    const allIds = new Set([
      ...ids(result.cards),
      ...ids(result.piles.drawPile),
      ...ids(result.piles.discardPile),
    ]);
    expect(allIds).toEqual(new Set(['d0', 'd1', 'd2']));
    expect(ids(result.piles.discardPile)).toEqual(['d2']);
    expect(result.piles.drawPile).toEqual([]);
  });

  it('returns no cards when both piles are empty', () => {
    const input: Piles = { drawPile: [], discardPile: [], rngState: 7 };

    const result = takeCards(input, 3);

    expect(result.cards).toEqual([]);
    expect(result.piles).toEqual({ drawPile: [], discardPile: [], rngState: 7 });
  });
});

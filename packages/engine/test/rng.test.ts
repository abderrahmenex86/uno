import { describe, expect, it } from 'vitest';
import { nextRandom, shuffle } from '../src/index';

describe('nextRandom', () => {
  it('produces an identical 20-value sequence from the same state', () => {
    const sequence = (state: number): number[] => {
      const values: number[] = [];
      let rngState = state;
      for (let i = 0; i < 20; i++) {
        const step = nextRandom(rngState);
        values.push(step.value);
        rngState = step.rngState;
      }
      return values;
    };

    const first = sequence(12345);
    const second = sequence(12345);

    expect(first).toEqual(second);
    expect(first.every((value) => value >= 0 && value < 1)).toBe(true);
    expect(new Set(first).size).toBeGreaterThan(15);
  });

  it('returns different values for different initial states', () => {
    expect(nextRandom(1).value).not.toBe(nextRandom(2).value);
  });
});

describe('shuffle', () => {
  it('returns a deterministic permutation without mutating a frozen input', () => {
    const input = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    const first = shuffle(input, 7);
    const second = shuffle(input, 7);

    expect([...first.items].sort((a, b) => a - b)).toEqual([...input]);
    expect(first.items).toEqual(second.items);
    expect(first.rngState).toBe(second.rngState);
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(first.items).not.toEqual([...input]);
  });
});

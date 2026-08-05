import { describe, expect, it } from 'vitest';

import { nextFloat, nextInt, shuffle } from '../src/rng.js';

const RANGE = Array.from({ length: 50 }, (_, index) => index);

describe('PRNG', () => {
  it('produit des reels dans [0, 1)', () => {
    let state = 12345;
    for (let i = 0; i < 1000; i += 1) {
      const draw = nextFloat(state);
      expect(draw.value).toBeGreaterThanOrEqual(0);
      expect(draw.value).toBeLessThan(1);
      state = draw.state;
    }
  });

  it('garde un etat entier non signe sur 32 bits, donc serialisable en JSON', () => {
    let state = 0;
    for (let i = 0; i < 1000; i += 1) {
      state = nextFloat(state).state;
      expect(Number.isInteger(state)).toBe(true);
      expect(state).toBeGreaterThanOrEqual(0);
      expect(state).toBeLessThan(2 ** 32);
    }
  });

  it('reste dans les bornes de nextInt', () => {
    let state = 7;
    for (let i = 0; i < 1000; i += 1) {
      const draw = nextInt(state, 6);
      expect(draw.value).toBeGreaterThanOrEqual(0);
      expect(draw.value).toBeLessThan(6);
      state = draw.state;
    }
  });

  it('rejoue la meme sequence depuis la meme graine', () => {
    const runFrom = (seed: number): number[] => {
      let state = seed;
      return RANGE.map(() => {
        const draw = nextInt(state, 100);
        state = draw.state;
        return draw.value;
      });
    };
    expect(runFrom(2024)).toEqual(runFrom(2024));
    expect(runFrom(2024)).not.toEqual(runFrom(2025));
  });
});

describe('melange', () => {
  it('conserve exactement les memes elements', () => {
    const result = shuffle(RANGE, 99);
    expect([...result.value].sort((a, b) => a - b)).toEqual(RANGE);
  });

  it('ne modifie pas le tableau d entree', () => {
    const source = [...RANGE];
    shuffle(source, 99);
    expect(source).toEqual(RANGE);
  });

  it('rejoue le meme ordre depuis la meme graine', () => {
    expect(shuffle(RANGE, 7).value).toEqual(shuffle(RANGE, 7).value);
    expect(shuffle(RANGE, 7).value).not.toEqual(shuffle(RANGE, 8).value);
  });

  it('melange reellement', () => {
    const result = shuffle(RANGE, 3).value;
    const moved = result.filter((value, index) => value !== index).length;
    expect(moved).toBeGreaterThan(RANGE.length / 2);
  });

  it('supporte les tableaux vides et singletons', () => {
    expect(shuffle([], 1).value).toEqual([]);
    expect(shuffle(['a'], 1).value).toEqual(['a']);
  });
});

import { describe, expect, it } from 'vitest';
import { declutter } from './declutter';

const box = (id: string, x: number, y: number, w = 10, h = 10) => ({ id, x, y, w, h });

describe('declutter', () => {
  it('keeps the first of two overlapping boxes', () => {
    expect([...declutter([box('a', 0, 0), box('b', 5, 5)])]).toEqual(['a']);
  });

  it('keeps boxes that only touch', () => {
    expect([...declutter([box('a', 0, 0), box('b', 10, 0)])].sort()).toEqual(['a', 'b']);
  });

  it('lets the order decide which box wins', () => {
    expect([...declutter([box('b', 5, 5), box('a', 0, 0), box('c', 30, 30)])].sort()).toEqual(['b', 'c']);
  });
});

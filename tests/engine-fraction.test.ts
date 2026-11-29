import { describe, expect, it } from 'vitest';
import { add, cmp, display, div, gcd, norm } from '@/lib/engine/fraction';
import { hash01, mulberry32, shuffle } from '@/lib/engine/rng';

describe('fractions', () => {
  it('gcd and norm', () => {
    expect(gcd(12, 18)).toBe(6);
    expect(gcd(0, 5)).toBe(5);
    expect(norm(300, 4)).toEqual({ num: 75, den: 1 });
    expect(norm(0, 7)).toEqual({ num: 0, den: 1 });
    expect(norm(200, 6)).toEqual({ num: 100, den: 3 });
  });
  it('add, div, cmp', () => {
    expect(add(norm(100, 3), norm(200, 3))).toEqual({ num: 100, den: 1 });
    expect(add(norm(1, 2), norm(1, 3))).toEqual({ num: 5, den: 6 });
    expect(div(norm(100, 1), 3)).toEqual({ num: 100, den: 3 });
    expect(cmp(norm(1, 3), norm(2, 6))).toBe(0);
    expect(cmp(norm(1, 2), norm(1, 3))).toBe(1);
    expect(cmp(norm(1, 4), norm(1, 3))).toBe(-1);
  });
  it('display rounds half up', () => {
    expect(display(norm(100, 3))).toBe(33);
    expect(display(norm(200, 3))).toBe(67);
    expect(display(norm(1, 2))).toBe(1);
    expect(display(norm(5, 2))).toBe(3);
    expect(display(norm(0, 1))).toBe(0);
  });
});

describe('rng', () => {
  it('mulberry32 is deterministic and in [0,1)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 100; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
  it('hash01 and shuffle', () => {
    expect(hash01('abc')).toBe(hash01('abc'));
    expect(hash01('abc')).not.toBe(hash01('abd'));
    const s = shuffle([1, 2, 3, 4, 5], mulberry32(1));
    expect(s.slice().sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

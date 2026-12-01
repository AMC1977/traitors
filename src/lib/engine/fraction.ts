import type { Fraction } from '@/lib/types';

export const ZERO: Fraction = { num: 0, den: 1 };

export function gcd(a: number, b: number): number {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b !== 0) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a;
}

export function norm(num: number, den: number): Fraction {
  if (den === 0) throw new Error('fraction: zero denominator');
  if (den < 0) {
    num = -num;
    den = -den;
  }
  if (num === 0) return { num: 0, den: 1 };
  const g = gcd(Math.abs(num), den);
  return { num: num / g, den: den / g };
}

export function frac(num: number, den = 1): Fraction {
  return norm(num, den);
}

export function add(a: Fraction, b: Fraction): Fraction {
  return norm(a.num * b.den + b.num * a.den, a.den * b.den);
}

export function div(a: Fraction, n: number): Fraction {
  return norm(a.num, a.den * n);
}

export function cmp(a: Fraction, b: Fraction): number {
  return Math.sign(a.num * b.den - b.num * a.den);
}

/** Nearest whole number, halves rounded up. */
export function display(a: Fraction): number {
  return Math.floor((2 * a.num + a.den) / (2 * a.den));
}

export function eq(a: Fraction, b: Fraction): boolean {
  return cmp(a, b) === 0;
}

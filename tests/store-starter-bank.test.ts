import { describe, expect, it } from 'vitest';
import { STARTER_QUESTIONS, STARTER_SET } from '@/lib/questions/starter';

describe('starter question bank', () => {
  it('has enough questions with the right mix', () => {
    const n = STARTER_QUESTIONS.length;
    expect(n).toBeGreaterThanOrEqual(48);
    const christmas = STARTER_QUESTIONS.filter((q) => q.themes.includes('christmas')).length;
    expect(christmas).toBeGreaterThanOrEqual(14);
    const knowable = STARTER_QUESTIONS.filter((q) => q.tag === 'knowable').length;
    const share = knowable / n;
    expect(share).toBeGreaterThanOrEqual(0.25);
    expect(share).toBeLessThanOrEqual(0.35);
    for (const q of STARTER_QUESTIONS) expect(['knowable', 'unknowable']).toContain(q.tag);
  });

  it('every question fits a phone and is well formed', () => {
    const ids = new Set<string>();
    const texts = new Set<string>();
    for (const q of STARTER_QUESTIONS) {
      expect(q.id).toMatch(/^q_starter_\d{3}$/);
      expect(ids.has(q.id)).toBe(false);
      ids.add(q.id);
      expect(texts.has(q.text)).toBe(false);
      texts.add(q.text);
      expect(q.text.length, q.text).toBeLessThanOrEqual(120);
      expect(q.text.trim()).toBe(q.text);
      expect(q.options).toHaveLength(4);
      for (const o of q.options) {
        expect(o.trim().length, q.text).toBeGreaterThan(0);
        expect(o.length, o).toBeLessThanOrEqual(40);
      }
      expect(new Set(q.options.map((o) => o.toLowerCase())).size, q.text).toBe(4);
      expect([0, 1, 2, 3]).toContain(q.correctIndex);
      expect(typeof q.funFact).toBe('string');
      expect((q.funFact ?? '').length).toBeGreaterThan(10);
      expect(q.themes.every((t) => t === t.toLowerCase())).toBe(true);
      // House style: no em or en dashes.
      expect(q.text + q.funFact + q.options.join('')).not.toMatch(/[–—]/);
    }
  });

  it('spreads the correct answer across A to D', () => {
    const counts = [0, 0, 0, 0];
    for (const q of STARTER_QUESTIONS) counts[q.correctIndex]++;
    for (const c of counts) expect(c).toBeGreaterThanOrEqual(Math.floor(STARTER_QUESTIONS.length / 4) - 1);
  });

  it('exposes the read-only starter set', () => {
    expect(STARTER_SET).toMatchObject({ id: 'starter', name: 'Starter bank', updatedAt: 0, readOnly: true });
    expect(STARTER_SET.questions).toBe(STARTER_QUESTIONS);
  });

  it('keeps a few spot-checked answers right after option rotation', () => {
    const find = (s: string) => STARTER_QUESTIONS.find((q) => q.text.includes(s))!;
    const ans = (s: string) => {
      const q = find(s);
      return q.options[q.correctIndex];
    };
    expect(ans('Trafalgar Square')).toBe('Oslo');
    expect(ans('Twelve Days of Christmas')).toBe('364');
    expect(ans('octopus')).toBe('3');
    expect(ans('Hadrian')).toBe('73 miles');
    expect(ans('London Underground')).toBe('1863');
  });
});

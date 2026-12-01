import { describe, expect, it } from 'vitest';
import type { Question } from '@/lib/types';
import { FAMILY_SAFE_THEME, STARTER_QUESTIONS } from '@/lib/questions/starter';
import { DEMO_QUESTIONS, DEMO_SET } from '@/lib/questions/demo';

const EM_DASH = '—';

function wellFormed(q: Question) {
  expect(q.text.length, q.text).toBeLessThanOrEqual(120);
  expect(q.text.trim().length, q.id).toBeGreaterThan(0);
  expect(q.options, q.text).toHaveLength(4);
  for (const o of q.options) {
    expect(o.trim().length, q.text).toBeGreaterThan(0);
    expect(o.length, o).toBeLessThanOrEqual(40);
  }
  expect(new Set(q.options.map((o) => o.trim().toLowerCase())).size, q.text).toBe(4);
  expect([0, 1, 2, 3]).toContain(q.correctIndex);
  expect(typeof q.funFact, q.text).toBe('string');
  expect((q.funFact ?? '').trim().length, q.text).toBeGreaterThan(10);
  expect([q.text, ...q.options, q.funFact ?? ''].join(' '), q.text).not.toContain(EM_DASH);
}

describe('starter bank for house parties', () => {
  it('has at least 64 questions with unique ids and texts', () => {
    expect(STARTER_QUESTIONS.length).toBeGreaterThanOrEqual(64);
    expect(new Set(STARTER_QUESTIONS.map((q) => q.id)).size).toBe(STARTER_QUESTIONS.length);
    expect(new Set(STARTER_QUESTIONS.map((q) => q.text)).size).toBe(STARTER_QUESTIONS.length);
  });

  it('has enough family-safe questions for two blind draws that share nothing', () => {
    expect(FAMILY_SAFE_THEME).toBe('family-safe');
    const family = STARTER_QUESTIONS.filter((q) => q.themes.includes(FAMILY_SAFE_THEME));
    const knowable = family.filter((q) => q.tag === 'knowable').length;
    const unknowable = family.filter((q) => q.tag === 'unknowable').length;
    expect(knowable).toBeGreaterThanOrEqual(10);
    expect(unknowable).toBeGreaterThanOrEqual(30);
  });

  it('every starter question is well formed', () => {
    for (const q of STARTER_QUESTIONS) wellFormed(q);
  });
});

describe('demo set for rehearsals', () => {
  it('has exactly 11 well-formed questions with the expected ids and themes', () => {
    expect(DEMO_QUESTIONS).toHaveLength(11);
    DEMO_QUESTIONS.forEach((q, i) => {
      expect(q.id).toBe(`q_demo_${String(i + 1).padStart(3, '0')}`);
      expect(q.themes).toContain('demo');
      expect(q.themes).toContain(FAMILY_SAFE_THEME);
      wellFormed(q);
    });
  });

  it('follows the round mix: 1 knowable then 3 unknowable in rounds 1 and 2, all unknowable in round 3', () => {
    const tags = DEMO_QUESTIONS.map((q) => q.tag);
    const r1 = tags.slice(0, 4);
    const r2 = tags.slice(4, 8);
    const r3 = tags.slice(8, 11);
    for (const r of [r1, r2]) {
      expect(r.filter((t) => t === 'knowable')).toHaveLength(1);
      expect(r.filter((t) => t === 'unknowable')).toHaveLength(3);
    }
    expect(r3.every((t) => t === 'unknowable')).toBe(true);
  });

  it('spreads the correct answer across A to D', () => {
    const used = new Set(DEMO_QUESTIONS.map((q) => q.correctIndex));
    expect(used.size).toBe(4);
  });

  it('shares no question text with the starter bank', () => {
    const starter = new Set(STARTER_QUESTIONS.map((q) => q.text.toLowerCase()));
    for (const q of DEMO_QUESTIONS) expect(starter.has(q.text.toLowerCase()), q.text).toBe(false);
  });

  it('exposes the read-only demo set', () => {
    expect(DEMO_SET).toMatchObject({ id: 'demo', name: 'Demo questions (rehearsal only)', updatedAt: 0, readOnly: true });
    expect(DEMO_SET.questions).toBe(DEMO_QUESTIONS);
  });
});

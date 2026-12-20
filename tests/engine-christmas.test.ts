import { describe, expect, it } from 'vitest';
import { createSession } from '@/lib/engine';
import { blindDraw } from '@/lib/engine/house';
import { mulberry32 } from '@/lib/engine/rng';
import { STARTER_QUESTIONS } from '@/lib/questions/starter';
import { CHRISTMAS, type Question } from '@/lib/types';
import { fixtureQuestions, host, makeCtx, NAMES } from './engine-helpers';

const isXmas = (q: Question) => q.themes.includes(CHRISTMAS);

describe('Christmas questions toggle', () => {
  it('blind draw skips Christmas questions when they are off', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const qs = blindDraw(STARTER_QUESTIONS, { familySafeOnly: true, christmas: false, usage: {} }, mulberry32(seed));
      expect(qs).toHaveLength(11);
      expect(qs.some(isXmas)).toBe(false);
    }
  });

  it('blind draw can include them when on (the default)', () => {
    let seen = false;
    for (let seed = 1; seed <= 30 && !seen; seed++) {
      seen = blindDraw(STARTER_QUESTIONS, { familySafeOnly: true, usage: {} }, mulberry32(seed)).some(isXmas);
    }
    expect(seen).toBe(true);
  });

  it('team auto-fill skips Christmas questions when they are off', () => {
    const ctx = makeCtx(4);
    let s = createSession({ name: 'x', questions: STARTER_QUESTIONS }, ctx);
    expect(s.questionPool.some(isXmas)).toBe(true);
    s = host(s, { type: 'set_roster', names: NAMES.slice(0, 8) }, ctx);
    s = host(s, { type: 'update_settings', patch: { christmasQuestions: false } }, ctx);
    expect(s.settings.christmasQuestions).toBe(false);
    s = host(s, { type: 'auto_fill_slots' }, ctx);
    const byId = new Map(s.questionPool.map((q) => [q.id, q]));
    const slotted = s.slots.map((id) => byId.get(id!)!);
    expect(slotted.every(Boolean)).toBe(true);
    expect(slotted.some(isXmas)).toBe(false);
  });

  it('team auto-fill still fills every slot from an all-Christmas pool', () => {
    const ctx = makeCtx(5);
    const pool = fixtureQuestions().map((q) => ({ ...q, themes: [CHRISTMAS] }));
    let s = createSession({ name: 'x', questions: pool }, ctx);
    s = host(s, { type: 'set_roster', names: NAMES.slice(0, 8) }, ctx);
    s = host(s, { type: 'update_settings', patch: { christmasQuestions: false } }, ctx);
    s = host(s, { type: 'auto_fill_slots' }, ctx);
    expect(s.slots.every((id) => id != null)).toBe(true);
  });
});

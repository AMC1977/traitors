import { describe, expect, it } from 'vitest';
import { createSession } from '@/lib/engine';
import { CURRENT_AFFAIRS_THEME, STARTER_QUESTIONS } from '@/lib/questions/starter';
import type { GameState, Ms } from '@/lib/types';
import { host, makeCtx } from './engine-helpers';

function setup(seed = 1): { s: GameState; ctx: ReturnType<typeof makeCtx> } {
  const ctx = makeCtx(seed);
  let s = createSession({ name: 'Fresh' }, ctx);
  s = host(s, { type: 'load_question_set', setId: 'starter', mode: 'replace' }, ctx);
  return { s, ctx };
}

describe('auto-fill avoids questions already played (team parties)', () => {
  it('game after game shares no question until the bank runs low', async () => {
    const { applyHostAction } = await import('@/lib/engine');
    const { s, ctx } = setup();
    const usage: Record<string, Ms> = {};
    const seen = new Set<string>();
    for (let game = 0; game < 12; game++) {
      ctx.setNow(1_000_000 + game * 60_000);
      const r = applyHostAction(s, { type: 'auto_fill_slots', fresh: true }, ctx, { questionUsage: usage });
      if (!r.ok) throw new Error(r.message);
      const ids = r.state.slots.filter((x): x is string => x != null);
      expect(ids).toHaveLength(11);
      for (const id of ids) {
        expect(seen.has(id), `game ${game + 1} repeated ${id}`).toBe(false);
        seen.add(id);
        usage[id] = ctx.now;
      }
    }
    expect(seen.size).toBe(132);
  });

  it('when everything has been played, the longest-unplayed questions come back first', async () => {
    const { applyHostAction } = await import('@/lib/engine');
    const { s, ctx } = setup();
    const usage: Record<string, Ms> = {};
    STARTER_QUESTIONS.forEach((q, i) => (usage[q.id] = 5_000 + i));
    const old = STARTER_QUESTIONS.filter((q) => q.tag === 'unknowable' && !q.themes.includes('christmas') && !/^In which year/.test(q.text)).slice(-9);
    for (const q of old) usage[q.id] = 1;
    const r = applyHostAction(s, { type: 'auto_fill_slots', fresh: true }, ctx, { questionUsage: usage });
    if (!r.ok) throw new Error(r.message);
    for (const q of old) expect(r.state.slots, q.text).toContain(q.id);
  });

  it('plain fill keeps what is there, fresh replaces every slot', async () => {
    const { applyHostAction } = await import('@/lib/engine');
    const { s, ctx } = setup();
    const first = host(s, { type: 'auto_fill_slots' }, ctx);
    expect(first.slots.every((x) => x != null)).toBe(true);
    expect(host(first, { type: 'auto_fill_slots' }, ctx).slots).toEqual(first.slots);
    const usage: Record<string, Ms> = {};
    for (const id of first.slots) if (id) usage[id] = 1;
    const r = applyHostAction(first, { type: 'auto_fill_slots', fresh: true }, ctx, { questionUsage: usage });
    if (!r.ok) throw new Error(r.message);
    for (const id of r.state.slots) expect(first.slots).not.toContain(id);
  });

  it('the bank holds a current affairs set', () => {
    const news = STARTER_QUESTIONS.filter((q) => q.themes.includes(CURRENT_AFFAIRS_THEME));
    expect(news.length).toBeGreaterThanOrEqual(20);
    expect(STARTER_QUESTIONS.length).toBeGreaterThanOrEqual(424);
  });
});

import { describe, expect, it } from 'vitest';
import { createSession } from '@/lib/engine';
import { drawTraitorIds } from '@/lib/engine/publish';
import { effectiveTraitorCount, teamSize, traitorCap } from '@/lib/engine/setup';
import { mulberry32 } from '@/lib/engine/rng';
import { fixtureQuestions, host, makeCtx, NAMES } from './engine-helpers';

describe('teams and traitor draw', () => {
  it('cap(size) = min(2, ceil(size/2) - 1)', () => {
    expect([3, 4, 5, 6, 7, 8].map(traitorCap)).toEqual([1, 1, 2, 2, 2, 2]);
  });

  const expected: Record<number, [number, number]> = { 8: [2, 2], 11: [2, 2], 12: [3, 3], 16: [3, 4], 24: [3, 4] };
  for (const n of [8, 11, 12, 16, 24]) {
    it(`${n} players: balanced teams and traitor limits hold over 1,000 draws`, () => {
      const ctx = makeCtx(n);
      let s = createSession({ name: 'x', questions: fixtureQuestions() }, ctx);
      s = host(s, { type: 'set_roster', names: NAMES.slice(0, n) }, ctx);
      const sizes = s.teams.map((t) => teamSize(s, t.id));
      expect(s.teams).toHaveLength(expected[n][0]);
      expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
      const k = effectiveTraitorCount(s);
      expect(k).toBe(expected[n][1]);
      const rng = mulberry32(99 + n);
      const seen = new Set<string>();
      for (let i = 0; i < 1000; i++) {
        const ids = drawTraitorIds(s, k, rng)!;
        expect(ids).not.toBeNull();
        expect(new Set(ids).size).toBe(k);
        for (const t of s.teams) {
          const inTeam = ids.filter((id) => s.players.find((p) => p.id === id)!.teamId === t.id).length;
          expect(inTeam).toBeLessThanOrEqual(2);
          expect(inTeam * 2).toBeLessThan(teamSize(s, t.id));
        }
        ids.forEach((id) => seen.add(id));
      }
      // Every player can be drawn.
      expect(seen.size).toBe(n);
      // And a real publish respects the same limits.
      s = host(s, { type: 'auto_fill_slots' }, ctx);
      s = host(s, { type: 'publish' }, ctx);
      expect(s.players.filter((p) => p.role === 'traitor')).toHaveLength(k);
    });
  }

  it('rebalances on shuffle and team count change', () => {
    const ctx = makeCtx(3);
    let s = createSession({ name: 'x' }, ctx);
    s = host(s, { type: 'set_roster', names: NAMES.slice(0, 13) }, ctx);
    expect(s.teams).toHaveLength(3);
    s = host(s, { type: 'set_team_count', teamCount: 2 }, ctx);
    expect(s.teams).toHaveLength(2);
    const sizes = s.teams.map((t) => teamSize(s, t.id));
    expect(sizes.sort()).toEqual([6, 7]);
    expect(s.teams.map((t) => t.name)).toEqual(['Red', 'Blue']);
  });
});

import { describe, expect, it } from 'vitest';
import type { GameState, Phase } from '@/lib/types';
import { coach, createRehearsal, hostView, playerView, screenView, tick } from '@/lib/engine';
import { mulberry32 } from '@/lib/engine/rng';
import { host, makeCtx, rehearsal, T0 } from './engine-helpers';

const ROLE_WORDS = /\b(traitor|traitors|faithful)\b/i;

function nameRe(name: string): RegExp {
  return new RegExp(`\\b${name}\\b`);
}

/** Checks sayThis for leaks against the true state. Returns a problem or null. */
export function sayThisProblem(s: GameState, lines: string[]): string | null {
  for (const line of lines) {
    for (const p of s.players) {
      if (p.roleRevealedAt == null && nameRe(p.name).test(line) && ROLE_WORDS.test(line)) {
        return `role word with unrevealed ${p.name}: ${line}`;
      }
      if (nameRe(p.name).test(line) && /\b(voted|answered|chose|picked)\b/i.test(line)) {
        return `individual action for ${p.name}: ${line}`;
      }
    }
    for (const pq of s.playQuestions ?? []) {
      const revealed =
        s.status === 'ended' ||
        s.questionResults.some((r) => r.questionIndex === pq.index);
      if (!revealed && line.includes(pq.options[pq.correctIndex])) return `unrevealed answer: ${line}`;
    }
    if (/—/.test(line)) return `em dash: ${line}`;
  }
  return null;
}

function runRehearsal(seed: number) {
  const { state: s0, ctx } = rehearsal(seed);
  let now = T0 + 60_000;
  ctx.setNow(now);
  let s = host(s0, { type: 'start' }, ctx);
  const rng = mulberry32(seed * 101);
  const seen = new Set<Phase>();
  let lastRev = -1;
  const problems: string[] = [];
  let steps = 0;
  while (s.status !== 'ended' && steps++ < 4000) {
    now += 1000;
    s = tick(s, now, rng);
    if (s.rev !== lastRev) {
      lastRev = s.rev;
      const c = coach(s, now);
      seen.add(s.phase!.phase);
      if (!c.now || !c.next || c.sayThis.length === 0 || c.sayThis.some((l) => l.trim() === '')) {
        problems.push(`empty coach at ${s.phase!.phase}`);
      }
      const p = sayThisProblem(s, c.sayThis);
      if (p) problems.push(p);
      if (s.status === 'in_game' && s.phase!.phase !== 'ENDED' && !c.projection) problems.push('no projection');
    }
  }
  return { s, now, seen, problems };
}

describe('rehearsal: 8 bots, start pressed once, driven only by tick', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    it(`seed ${seed}: reaches ENDED in 28 to 33 minutes with a coach line at every phase`, () => {
      const { s, seen, problems } = runRehearsal(seed);
      expect(s.status).toBe('ended');
      expect(s.phase!.phase).toBe('ENDED');
      const run = s.settings.lobbyBudgetSeconds + (s.endedAt! - s.startedAt!) / 1000;
      expect(run).toBeGreaterThanOrEqual(28 * 60);
      expect(run).toBeLessThanOrEqual(33 * 60);
      expect(problems).toEqual([]);
      for (const ph of ['BRIEFING', 'ROLES', 'NEXT_UP', 'QUESTION_DISCUSS', 'QUESTION_ANSWER', 'QUESTION_REVEAL', 'TABLE_DISCUSS', 'TABLE_VOTE', 'TABLE_REVEAL', 'FINALE', 'ENDED'] as Phase[]) {
        expect(seen.has(ph)).toBe(true);
      }
      expect(s.finalResults).not.toBeNull();
      expect(s.questionResults).toHaveLength(11);
      // Final views build without throwing.
      for (const p of s.players) playerView(s, p.id, s.endedAt!);
      screenView(s, s.endedAt!);
      hostView(s, s.endedAt!);
      const c = coach(s, s.endedAt!);
      expect(c.now).toBe('Game over');
      expect(c.sayThis.length).toBeGreaterThan(0);
    });
  }

  it('lazy ticking (one big jump) gives the same end as per-second ticking', () => {
    const { state: s0, ctx } = rehearsal(3);
    const now = T0 + 60_000;
    ctx.setNow(now);
    const started = host(s0, { type: 'start' }, ctx);
    const big = tick(started, now + 3 * 3600_000);
    expect(big.status).toBe('ended');
    const run = big.settings.lobbyBudgetSeconds + (big.endedAt! - big.startedAt!) / 1000;
    expect(run).toBeGreaterThanOrEqual(28 * 60);
    expect(run).toBeLessThanOrEqual(33 * 60);
  });

  it('createRehearsal uses the starter bank and opens the lobby with bots joined', () => {
    const ctx = makeCtx(5);
    const s = createRehearsal({}, ctx);
    expect(s.status).toBe('lobby');
    expect(s.isRehearsal).toBe(true);
    expect(s.players).toHaveLength(8);
    expect(s.players.every((p) => p.isBot && p.joinedAt != null)).toBe(true);
    expect(s.slots.every((x) => x != null)).toBe(true);
    expect(s.players.filter((p) => p.role === 'traitor')).toHaveLength(2);
  });

  it('a 16-bot rehearsal with 3 teams also finishes', () => {
    const { state: s0, ctx } = rehearsal(11, 16);
    ctx.setNow(T0 + 1000);
    let s = host(s0, { type: 'start' }, ctx);
    let now = T0 + 1000;
    const rng = mulberry32(5);
    for (let i = 0; i < 4000 && s.status !== 'ended'; i++) s = tick(s, (now += 1000), rng);
    expect(s.status).toBe('ended');
    expect(s.teams).toHaveLength(3);
  });
});

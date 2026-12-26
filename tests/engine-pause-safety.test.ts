import { describe, expect, it } from 'vitest';
import type { Phase } from '@/lib/types';
import { computeFinalResults } from '@/lib/engine/finale';
import { LOG_KEEP } from '@/lib/engine/util';
import { mulberry32 } from '@/lib/engine/rng';
import { tick } from '@/lib/engine';
import { Game, host, rehearsal, T0 } from './engine-helpers';

/** Pause mid-phase, let everyone act during the pause, resume 2 minutes later, then tick once. */
function pauseActResume(g: Game, act: () => void, nextPhase: Phase, nextSeconds: number): void {
  g.wait(3000);
  g.host({ type: 'pause' });
  g.ctx.setNow(g.ctx.now + 5000);
  act();
  g.wait(120_000); // paused: nothing moves
  const seq = g.s.phase!.seq;
  g.host({ type: 'resume' });
  const resumedAt = g.ctx.now;
  g.wait(1000);
  expect(g.phase).toBe(nextPhase);
  expect(g.s.phase!.seq).toBe(seq + 1);
  expect(g.s.phase!.enteredAt).toBe(resumedAt);
  const firstEnd = g.s.phase!.endsAt;
  if (firstEnd != null) expect(firstEnd - resumedAt).toBe(nextSeconds * 1000);
  // Still there just before its full duration has passed.
  g.wait(nextSeconds * 1000 - 1500);
  expect(g.phase).toBe(nextPhase);
}

describe('pause and undo never skip a phase', () => {
  it('answers cast while paused: the reveal starts at resume and lasts its full time', () => {
    const g = Game.start(8);
    g.toPhase('QUESTION_ANSWER', 0);
    pauseActResume(g, () => g.s.players.forEach((p) => g.answer(p.name, true)), 'QUESTION_REVEAL', 15);
    expect(g.s.phase!.questionIndex).toBe(0);
    expect(g.s.questionResults.map((r) => r.questionIndex)).toEqual([0]);
  });

  it('votes cast while paused: the revote starts at resume', () => {
    const g = Game.start(8);
    const [a1, a2, a3, a4] = g.team(0);
    g.toPhase('TABLE_VOTE');
    pauseActResume(
      g,
      () => {
        g.vote(a1, a2);
        g.vote(a2, a1);
        g.vote(a3, a2);
        g.vote(a4, a1);
        g.banish(1, g.team(1)[0]);
      },
      'TABLE_REVOTE',
      20,
    );
  });

  it('revotes cast while paused: the reveal starts at resume with a full first beat', () => {
    const g = Game.start(8);
    const [a1, a2, a3, a4] = g.team(0);
    g.toPhase('TABLE_VOTE');
    g.vote(a1, a2);
    g.vote(a2, a1);
    g.vote(a3, a2);
    g.vote(a4, a1);
    g.banish(1, g.team(1)[0]);
    g.next();
    expect(g.phase).toBe('TABLE_REVOTE');
    pauseActResume(
      g,
      () => {
        g.vote(a1, a2);
        g.vote(a2, a1);
        g.vote(a3, a2);
        g.vote(a4, a2);
      },
      'TABLE_REVEAL',
      6,
    );
    expect(g.s.phase!.beatIndex).toBe(0);
  });

  it('final decisions cast while paused: the decision reveal starts at resume', () => {
    const g = Game.start(10);
    g.toPhase('FINAL_DECISION');
    pauseActResume(g, () => g.s.players.filter((p) => p.status === 'active').forEach((p) => g.act(p.name, { type: 'final_decision', choice: 'end' })), 'FINAL_DECISION_REVEAL', 12);
  });

  it('undo after early-exit answers, resume later: the next phase is shown again in full', () => {
    const g = Game.start(8);
    g.toPhase('ROLES');
    g.s.players.forEach((p) => g.act(p.name, { type: 'confirm_role' }));
    g.wait(100);
    expect(g.phase).toBe('NEXT_UP');
    g.host({ type: 'undo' });
    expect(g.phase).toBe('ROLES');
    g.wait(30_000);
    expect(g.phase).toBe('ROLES');
    g.host({ type: 'resume' });
    const resumedAt = g.ctx.now;
    g.wait(1000);
    expect(g.phase).toBe('NEXT_UP');
    expect(g.s.phase!.endsAt! - resumedAt).toBe(5_000);
  });

  it('undo with time left, resumed much later, gets its remaining time from the resume', () => {
    const g = Game.start(8);
    g.toPhase('QUESTION_DISCUSS', 0);
    g.next();
    g.host({ type: 'undo' });
    expect(g.phase).toBe('QUESTION_DISCUSS');
    const left = g.s.phase!.endsAt! - g.s.phase!.pausedAt!;
    g.wait(300_000);
    g.host({ type: 'resume' });
    expect(g.s.phase!.endsAt! - g.ctx.now).toBe(left);
    g.wait(1000);
    expect(g.phase).toBe('QUESTION_DISCUSS');
  });
});

describe('removed players in votes and the jury', () => {
  it('a player removed during the vote can never be banished; those who voted for them vote again', () => {
    const g = Game.start(8);
    const [a1, a2, a3, a4] = g.team(0);
    g.toPhase('TABLE_VOTE');
    g.vote(a1, a4);
    g.vote(a2, a4);
    g.vote(a3, a4);
    g.host({ type: 'remove_player', playerId: g.pid(a4) });
    // Their votes are void: the three left can vote again, for somebody still in the game.
    expect(g.s.votes).toHaveLength(0);
    g.vote(a1, a2);
    g.vote(a2, a1);
    g.vote(a3, a2);
    g.toPhase('TABLE_REVEAL');
    const tt = g.teamTable(1, 0);
    expect(tt.outcome).toEqual({ kind: 'banish', playerId: g.pid(a2) });
    expect(tt.mainTally!.find((e) => e.target === g.pid(a4))).toBeUndefined();
    expect(tt.mainTally!.reduce((n, e) => n + e.votes, 0)).toBe(3);
    g.toPhase('NEXT_UP');
    expect(g.s.players.find((p) => p.name === a4)!.status).toBe('removed');
  });

  it('a jury pick of a removed traitor does not count as correct', () => {
    const g = Game.start(8);
    const s = structuredClone(g.s);
    const juror = s.players[0];
    const t = s.players.find((p) => p.teamId !== juror.teamId)!;
    for (const p of s.players) p.role = p.id === t.id ? 'traitor' : 'faithful';
    juror.status = 'banished';
    t.status = 'removed';
    s.juryPicks = [{ juryPlayerId: juror.id, suspectIds: [t.id], updatedAt: 1 }];
    expect(computeFinalResults(s, 1).detective.awarded).toBe(false);
  });
});

describe('state size', () => {
  it('keeps at most the recent log in state; the undo snapshot holds no log or nested snapshot', () => {
    const { state, ctx } = rehearsal(9, 24);
    let s = host(state, { type: 'start' }, ctx);
    let now = T0;
    const rng = mulberry32(1);
    let maxBytes = 0;
    while (s.status !== 'ended') {
      s = tick(s, (now += 1000), rng);
      expect(s.log.length).toBeLessThanOrEqual(LOG_KEEP);
      if (s.undo) {
        const snap = s.undo.state as Record<string, unknown>;
        expect('log' in snap).toBe(false);
        expect('undo' in snap).toBe(false);
      }
      maxBytes = Math.max(maxBytes, JSON.stringify(s).length);
    }
    expect(s.logSeq).toBeGreaterThan(LOG_KEEP);
    expect(s.log[s.log.length - 1].seq).toBe(s.logSeq);
    expect(maxBytes).toBeLessThan(120_000);
  });
});

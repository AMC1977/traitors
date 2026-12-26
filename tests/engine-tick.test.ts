import { describe, expect, it } from 'vitest';
import type { GameState } from '@/lib/types';
import { tick } from '@/lib/engine';
import { mulberry32 } from '@/lib/engine/rng';
import { Game, host, rehearsal, T0 } from './engine-helpers';

describe('tick', () => {
  it('returns the same object when nothing changes', () => {
    const g = Game.start(8);
    const s = g.s;
    expect(tick(s, g.ctx.now + 1000)).toBe(s);
  });

  it('the answer step ends as soon as the last living player answers', () => {
    const g = Game.start(8);
    g.toPhase('QUESTION_ANSWER', 0);
    const all = g.s.players.map((p) => p.name);
    all.slice(0, -1).forEach((n) => g.answer(n, true));
    g.wait(1000);
    expect(g.phase).toBe('QUESTION_ANSWER');
    g.ctx.setNow(g.ctx.now + 500);
    const lastAt = g.ctx.now;
    g.answer(all[all.length - 1], false);
    g.wait(100);
    expect(g.phase).toBe('QUESTION_REVEAL');
    expect(g.s.phase!.enteredAt).toBe(lastAt);
  });

  it('a vote ends as soon as the last living voter votes', () => {
    const g = Game.start(8);
    g.toPhase('TABLE_VOTE');
    const all = g.s.players.map((p) => p.name);
    for (const i of [0, 1]) g.banish(i, g.team(i)[0]);
    expect(g.s.votes).toHaveLength(all.length);
    g.wait(10);
    expect(g.phase).toBe('TABLE_REVEAL');
  });

  it('roles end early when everyone confirms; final decision ends when every eligible player chose', () => {
    const g = Game.start(10);
    g.toPhase('ROLES');
    for (const p of g.s.players) g.act(p.name, { type: 'confirm_role' });
    g.wait(10);
    expect(g.phase).toBe('NEXT_UP');
    g.toPhase('FINAL_DECISION');
    for (const p of g.s.players) if (p.status === 'active') g.act(p.name, { type: 'final_decision', choice: 'end' });
    g.wait(10);
    expect(g.phase).toBe('FINAL_DECISION_REVEAL');
  });

  it('with one phone switched off for the whole game, every phase still advances on its timer', () => {
    const { state, ctx } = rehearsal(21);
    // The first bot's phone is "on" a device that never polls: it never acts.
    const silent = state.players[0].id;
    let s: GameState = {
      ...state,
      players: state.players.map((p) => (p.id === silent ? { ...p, isBot: false } : p)),
    };
    ctx.setNow(T0 + 1000);
    s = host(s, { type: 'start' }, ctx);
    let now = T0 + 1000;
    const rng = mulberry32(3);
    const phases: string[] = [];
    const entered: Record<string, number> = {};
    for (let i = 0; i < 4000 && s.status !== 'ended'; i++) {
      s = tick(s, (now += 1000), rng);
      if (phases[phases.length - 1] !== s.phase!.phase) phases.push(s.phase!.phase);
      if (s.phase!.questionIndex === 0) entered[s.phase!.phase] ??= s.phase!.enteredAt;
    }
    expect(s.status).toBe('ended');
    expect(s.answers.some((a) => a.playerId === silent)).toBe(false);
    // Answer windows ran their full length while the silent player was living.
    expect(entered.QUESTION_REVEAL - entered.QUESTION_ANSWER).toBe(15_000);
    expect(phases).toContain('FINALE');
  });

  it('autoRun off: timers run out, the step waits for next, and early exits do not advance', () => {
    const g = Game.start(8);
    g.host({ type: 'update_settings', patch: { autoRun: false } });
    g.toPhase('QUESTION_ANSWER', 0);
    for (const p of g.s.players) g.answer(p.name, true);
    g.wait(1000);
    expect(g.phase).toBe('QUESTION_ANSWER');
    g.wait(20_000);
    expect(g.phase).toBe('QUESTION_ANSWER');
    expect(g.s.phase!.waitingForHost).toBe(true);
    const late = g.tryAct(g.s.players[0].name, { type: 'answer', questionIndex: 0, option: 0 });
    expect(late.ok ? null : late.error).toBe('too_late');
    g.next();
    expect(g.phase).toBe('QUESTION_REVEAL');
  });

  it('manual reveals: beats are untimed and wait for next', () => {
    const g = Game.start(8);
    g.host({ type: 'update_settings', patch: { manualReveals: true } });
    g.toPhase('TABLE_REVEAL');
    expect(g.s.phase!.endsAt).toBeNull();
    const idx = g.s.phase!.beatIndex;
    g.wait(600_000);
    expect(g.s.phase!.beatIndex).toBe(idx);
    g.next();
    expect(g.s.phase!.beatIndex).toBe(idx! + 1);
  });

  it('a lazy tick replays expiries at their scheduled times', () => {
    const g = Game.start(8);
    g.toPhase('QUESTION_DISCUSS', 0);
    const entered = g.s.phase!.enteredAt;
    g.s = tick(g.s, entered + 30_000 + 15_000 + 15_000 + 1000);
    expect(g.phase).toBe('QUESTION_DISCUSS');
    expect(g.s.phase!.questionIndex).toBe(1);
    expect(g.s.phase!.enteredAt).toBe(entered + 60_000);
  });
});

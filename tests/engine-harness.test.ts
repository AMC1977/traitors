import { describe, expect, it } from 'vitest';
import { applyHostAction, applyPlayerAction, claimDevice, coach, hostView, QUICK_REHEARSAL_SETTINGS, tick, touchPlayer } from '@/lib/engine';
import { mulberry32 } from '@/lib/engine/rng';
import { Game, host, makeCtx, rehearsal, T0 } from './engine-helpers';

function startedRehearsal(seed = 1) {
  const { state, ctx } = rehearsal(seed);
  ctx.setNow(T0);
  return { s: host(state, { type: 'start' }, ctx), ctx };
}

function untilPhase(s: ReturnType<typeof startedRehearsal>['s'], now: number, phase: string, rng = mulberry32(1)) {
  while (s.phase!.phase !== phase) s = tick(s, (now += 1000), rng);
  return { s, now };
}

describe('rehearsal harness: auto play', () => {
  it('rehearsal bots start with autoPlay on, shown in the host view', () => {
    const { s } = startedRehearsal();
    expect(hostView(s, T0).players.every((p) => p.isBot && p.autoPlay)).toBe(true);
  });

  it('with autoPlay off a bot never acts and the phase ends on its timer', () => {
    let { s, ctx } = startedRehearsal(2);
    const quiet = s.players[0].id;
    s = host(s, { type: 'set_auto_play', playerId: quiet, on: false }, ctx);
    expect(hostView(s, T0).players.find((p) => p.id === quiet)!.autoPlay).toBe(false);
    let r = untilPhase(s, T0, 'QUESTION_ANSWER');
    const entered = r.s.phase!.enteredAt;
    r = untilPhase(r.s, r.now, 'QUESTION_REVEAL');
    expect(r.s.phase!.enteredAt - entered).toBe(15_000);
    expect(r.s.answers.some((a) => a.playerId === quiet)).toBe(false);
    expect(r.s.answers.filter((a) => a.questionIndex === 0)).toHaveLength(7);
  });

  it('all bots off: nobody acts; turning them back on resumes play', () => {
    let { s, ctx } = startedRehearsal(3);
    s = host(s, { type: 'set_auto_play', on: false }, ctx);
    let r = untilPhase(s, T0, 'QUESTION_REVEAL');
    expect(r.s.answers).toHaveLength(0);
    s = host(r.s, { type: 'set_auto_play', playerId: null, on: true }, makeCtx(1, r.now));
    r = untilPhase(s, r.now, 'QUESTION_ANSWER');
    r = untilPhase(r.s, r.now, 'QUESTION_REVEAL');
    expect(r.s.phase!.questionIndex).toBe(1);
    expect(r.s.answers.filter((a) => a.questionIndex === 1)).toHaveLength(8);
  });

  it("a human action through the bot's phone switches its autoPlay off; the bot never overwrites it", () => {
    const { s: s0 } = startedRehearsal(4);
    let r = untilPhase(s0, T0, 'QUESTION_ANSWER');
    const bot = r.s.players[1];
    const pq = r.s.playQuestions![0];
    const mine = ((pq.correctIndex + 2) % 4) as 0 | 1 | 2 | 3;
    const res = applyPlayerAction(r.s, bot.id, null, { type: 'answer', questionIndex: 0, option: mine }, makeCtx(1, r.now));
    if (!res.ok) throw new Error(res.message);
    expect(res.state.players[1].autoPlay).toBe(false);
    expect(res.state.log.some((l) => l.action === 'auto_play_off')).toBe(true);
    r = untilPhase(res.state, r.now, 'QUESTION_REVEAL');
    expect(r.s.answers.find((a) => a.playerId === bot.id)!.option).toBe(mine);
    // And it stays out of later windows.
    r = untilPhase(r.s, r.now, 'QUESTION_DISCUSS');
    r = untilPhase(r.s, r.now, 'QUESTION_REVEAL');
    expect(r.s.answers.some((a) => a.playerId === bot.id && a.questionIndex === 1)).toBe(false);
    // A rejected action does not switch auto play off.
    const bot2 = r.s.players[2];
    const bad = applyPlayerAction(r.s, bot2.id, null, { type: 'answer', questionIndex: 0, option: 0 }, makeCtx(1, r.now));
    expect(bad.ok).toBe(false);
  });

  it('bots with a connected phone (table view) still play while autoPlay is on, and answers end early', () => {
    let { s } = startedRehearsal(7);
    let now = T0;
    for (const p of s.players) {
      const r = claimDevice(s, p.id, `dev-${p.id}`, makeCtx(1, now));
      if (!r.ok) throw new Error(r.message);
      s = r.state;
    }
    const rng = mulberry32(7);
    while (s.phase!.phase !== 'QUESTION_ANSWER') {
      s = tick(s, (now += 1000), rng);
      for (const p of s.players) s = touchPlayer(s, p.id, now) ?? s;
    }
    const entered = s.phase!.enteredAt;
    while (s.phase!.phase === 'QUESTION_ANSWER') {
      s = tick(s, (now += 1000), rng);
      for (const p of s.players) s = touchPlayer(s, p.id, now) ?? s;
      expect(s.players.every((p) => now - p.lastSeenAt! < 40_000)).toBe(true);
    }
    expect(s.answers.filter((a) => a.questionIndex === 0)).toHaveLength(8);
    expect(s.phase!.enteredAt - entered).toBeLessThan(15_000);
  });

  it('set_auto_play and apply_quick_timings are rejected outside rehearsals', () => {
    const g = Game.start(8);
    for (const action of [{ type: 'set_auto_play', on: false }, { type: 'apply_quick_timings' }] as const) {
      const r = applyHostAction(g.s, action, g.ctx);
      expect(r.ok ? null : r.error).toBe('not_allowed');
    }
  });
});

describe('rehearsal harness: quick timings', () => {
  it('a quick-timings rehearsal runs START to ENDED by tick alone in under 10 minutes, on time', () => {
    const { state, ctx } = rehearsal(5);
    let s = host(state, { type: 'apply_quick_timings' }, ctx);
    for (const [k, v] of Object.entries(QUICK_REHEARSAL_SETTINGS)) expect(s.settings[k as keyof typeof s.settings]).toBe(v);
    expect(s.settings.targetRunMinutes).toBeLessThanOrEqual(10);
    ctx.setNow(T0);
    s = host(s, { type: 'start' }, ctx);
    let now = T0;
    const rng = mulberry32(5);
    let late = false;
    while (s.status !== 'ended') {
      s = tick(s, (now += 1000), rng);
      const c = coach(s, now);
      if (c.projection?.status === 'late' || c.messages.some((m) => m.id === 'late')) late = true;
    }
    expect((s.endedAt! - s.startedAt!) / 1000).toBeLessThan(600);
    expect(late).toBe(false);
  });

  it('quick timings are refused once the game has started', () => {
    const { s, ctx } = startedRehearsal(6);
    const r = applyHostAction(s, { type: 'apply_quick_timings' }, ctx);
    expect(r.ok ? null : r.error).toBe('wrong_status');
  });
});

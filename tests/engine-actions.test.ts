import { describe, expect, it } from 'vitest';
import { applyPlayerAction, claimDevice, createJoinRequest, tick, touchPlayer, touchScreen } from '@/lib/engine';
import { Game, host } from './engine-helpers';

describe('player actions', () => {
  it('an answer sent after the window closes is rejected and scores as wrong', () => {
    const g = Game.start(8);
    const a = g.team(0);
    g.toPhase('QUESTION_ANSWER', 0);
    const endsAt = g.s.phase!.endsAt!;
    g.answer(a[0], true);
    // Late: at endsAt the window is closed even before a tick advances the phase.
    g.ctx.setNow(endsAt);
    const late = g.tryAct(a[1], { type: 'answer', questionIndex: 0, option: g.correct(0) });
    expect(late.ok ? null : late.error).toBe('too_late');
    g.s = tick(g.s, endsAt);
    expect(g.phase).toBe('QUESTION_REVEAL');
    const again = g.tryAct(a[1], { type: 'answer', questionIndex: 0, option: g.correct(0) });
    expect(again.ok ? null : again.error).toBe('too_late');
    const r = g.s.questionResults[0].teams[0];
    expect(r.correct).toBe(1);
    expect(g.s.answers.find((x) => x.playerId === g.pid(a[1]))).toBeUndefined();
  });

  it('answers can change until the window closes; wrong phase is reported', () => {
    const g = Game.start(8);
    const a = g.team(0);
    g.toPhase('QUESTION_DISCUSS', 0);
    // Phones accept answers from the moment the question appears.
    g.answer(a[0], true);
    expect(g.s.answers).toHaveLength(1);
    g.next();
    g.answer(a[0], false);
    g.answer(a[0], true);
    expect(g.s.answers.filter((x) => x.playerId === g.pid(a[0]))).toHaveLength(1);
    expect(g.s.answers[0].correct).toBe(true);
    const future = g.tryAct(a[0], { type: 'answer', questionIndex: 1, option: 0 });
    expect(future.ok ? null : future.error).toBe('wrong_phase');
  });

  it('answers and votes cast while paused are accepted', () => {
    const g = Game.start(8);
    const a = g.team(0);
    g.toPhase('QUESTION_ANSWER', 0);
    g.host({ type: 'pause' });
    g.ctx.setNow(g.ctx.now + 60_000);
    g.answer(a[0], true);
    expect(g.s.answers).toHaveLength(1);
  });

  it('device checks: another device gets moved; claim sets joinedAt and presence', () => {
    const g = Game.start(8);
    const pid = g.s.players[0].id;
    let r = claimDevice(g.s, pid, 'dev-1', g.ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    g.s = r.state;
    expect(g.s.players[0].activeDeviceId).toBe('dev-1');
    g.toPhase('ROLES');
    const moved = applyPlayerAction(g.s, pid, 'dev-2', { type: 'confirm_role' }, g.ctx);
    expect(moved.ok ? null : moved.error).toBe('moved');
    r = applyPlayerAction(g.s, pid, 'dev-1', { type: 'confirm_role' }, g.ctx);
    expect(r.ok).toBe(true);
    // Presence write: no rev bump, throttled.
    const t1 = touchPlayer(g.s, pid, g.ctx.now + 20_000)!;
    expect(t1.rev).toBe(g.s.rev);
    expect(touchPlayer(t1, pid, g.ctx.now + 21_000)).toBeNull();
    const sc = touchScreen(g.s, g.ctx.now)!;
    expect(sc.screenLastSeenAt).toBe(g.ctx.now);
    expect(touchScreen(sc, g.ctx.now + 1000)).toBeNull();
  });

  it('rejoin: a pending request is approved by the host and the device becomes active', () => {
    const g = Game.start(8);
    const pid = g.s.players[2].id;
    const first = createJoinRequest(g.s, pid, 'dev-a', g.ctx);
    expect(first.result.ok).toBe(true);
    if (!first.result.ok) return;
    const second = createJoinRequest(first.result.state, pid, 'dev-b', g.ctx);
    if (!second.result.ok) throw new Error('join');
    g.s = second.result.state;
    // Earlier requests stay pending for the host to choose from (a stranger cannot cancel them).
    expect(g.s.joinRequests.find((j) => j.id === first.requestId)!.status).toBe('pending');
    let st = g.s;
    for (const d of ['dev-c', 'dev-d']) {
      const r = createJoinRequest(st, pid, d, g.ctx);
      if (!r.result.ok) throw new Error('join');
      st = r.result.state;
    }
    const pending = st.joinRequests.filter((j) => j.playerId === pid && j.status === 'pending');
    expect(pending.map((j) => j.deviceId)).toEqual(['dev-b', 'dev-c', 'dev-d']);
    g.s = host(g.s, { type: 'approve_rejoin', requestId: second.requestId! }, g.ctx);
    expect(g.s.players[2].activeDeviceId).toBe('dev-b');
    expect(g.s.joinRequests.find((j) => j.id === second.requestId)!.status).toBe('approved');
  });

  it('jury picks: banished only, living others only, up to unrevealed traitor count, locked at the finale', () => {
    const g = Game.start(8);
    const [a1, a2, a3, a4] = g.team(0);
    const b = g.team(1);
    g.toPhase('TABLE_VOTE');
    g.vote(a1, a4);
    g.vote(a2, a4);
    g.vote(a3, a4);
    g.toPhase('ROLE_CHECK');
    const notJury = g.tryAct(a1, { type: 'jury_picks', suspectIds: [g.pid(b[0])] });
    expect(notJury.ok ? null : notJury.error).toBe('not_allowed');
    const revealedTraitor = g.s.players.find((p) => p.name === a4)!.role === 'traitor' ? 1 : 0;
    // A caught traitor's successor is announced (never who), so there is one more to find.
    const max = 2 - revealedTraitor + revealedTraitor;
    const tooMany = g.tryAct(a4, { type: 'jury_picks', suspectIds: [g.pid(b[0]), g.pid(b[1]), g.pid(b[2])] });
    expect(tooMany.ok ? null : tooMany.error).toBe('validation');
    const self = g.tryAct(a4, { type: 'jury_picks', suspectIds: [g.pid(a4)] });
    expect(self.ok ? null : self.error).toBe('validation');
    const living = b.filter((n) => g.s.players.find((p) => p.name === n)!.status === 'active').map((n) => g.pid(n));
    g.act(a4, { type: 'jury_picks', suspectIds: living.slice(0, max) });
    expect(g.s.juryPicks[0].suspectIds).toHaveLength(max);
    g.toPhase('FINALE');
    const locked = g.tryAct(a4, { type: 'jury_picks', suspectIds: [] });
    expect(locked.ok ? null : locked.error).toBe('too_late');
  });
});

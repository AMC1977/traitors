import { describe, expect, it } from 'vitest';
import type { GameState, Phase } from '@/lib/types';
import { applyHostAction, canUndo, hostView, playerView, screenView, tick, undoStatus } from '@/lib/engine';
import { mulberry32 } from '@/lib/engine/rng';
import { Game, host, makeCtx, rehearsal, T0 } from './engine-helpers';

function timersInStep(s: GameState, now: number): void {
  const st = screenView(s, now).timer;
  expect(hostView(s, now).timer).toEqual(st);
  for (const p of s.players) expect(playerView(s, p.id, now).timer).toEqual(st);
}

describe('pause, add time and undo in every phase', () => {
  it('works at the start of every phase of a rehearsal, and all views share the timer', () => {
    const { state, ctx } = rehearsal(31);
    let now = T0 + 5000;
    ctx.setNow(now);
    let s = host(state, { type: 'start' }, ctx);
    const rng = mulberry32(8);
    let lastSeq = -1;
    let prev = s;
    const checked = new Set<Phase>();
    const undone = new Set<Phase>();
    for (let i = 0; i < 4000 && s.status !== 'ended'; i++) {
      if (s.phase!.seq !== lastSeq) {
        lastSeq = s.phase!.seq;
        const ph = s.phase!;
        const c = makeCtx(1, now);
        checked.add(ph.phase);
        timersInStep(s, now);
        // Pause: time stands still.
        let p = host(s, { type: 'pause' }, c);
        expect(p.phase!.pausedAt).toBe(now);
        expect(tick(p, now + 500_000, rng)).toBe(p);
        timersInStep(p, now + 500_000);
        expect(screenView(p, now + 500_000).timer!.remainingMsAtPause).toBe(ph.endsAt! - now);
        c.setNow(now + 100_000);
        p = host(p, { type: 'resume' }, c);
        expect(p.phase!.endsAt).toBe(ph.endsAt! + 100_000);
        expect(p.phase!.phase).toBe(ph.phase);
        // Add time.
        const a = host(s, { type: 'add_time' }, makeCtx(1, now));
        expect(a.phase!.endsAt).toBe(ph.endsAt! + 15_000);
        expect(a.phase!.durationMs).toBe(ph.durationMs! + 15_000);
        // Undo returns to the previous phase, paused.
        if (canUndo(s)) {
          const u = host(s, { type: 'undo' }, makeCtx(1, now));
          const key = (x: { playerId: string; at: number }) => `${x.playerId}:${x.at}:${JSON.stringify(x)}`;
          const has = (list: { playerId: string; at: number }[], x: { playerId: string; at: number }) => list.some((y) => key(y) === key(x));
          // Everything that existed before the tick is back; nothing newer than the snapshot appears.
          for (const a of prev.answers) expect(has(u.answers, a)).toBe(true);
          for (const v of prev.votes) expect(has(u.votes, v)).toBe(true);
          for (const a of u.answers) expect(has(s.answers, a)).toBe(true);
          for (const v of u.votes) expect(has(s.votes, v)).toBe(true);
          expect(u.questionResults.length).toBeLessThanOrEqual(s.questionResults.length);
          expect(u.phase!.seq).toBe(s.undo!.phaseSeq);
          expect(u.phase!.pausedAt === now || u.phase!.endsAt == null).toBe(true);
          expect(u.rev).toBeGreaterThan(s.rev);
          expect(u.logSeq).toBeGreaterThan(s.logSeq);
          if (ph.phase === 'BRIEFING') {
            expect(u.status).toBe('lobby');
            expect(u.phase!.phase).toBe('LOBBY');
          } else {
            expect(u.phase!.endsAt! - now).toBeGreaterThanOrEqual(10_000);
            timersInStep(u, now);
            // Resume and carry on: the game advances again.
            const r = host(u, { type: 'resume' }, makeCtx(1, now + 1000));
            const t = tick(r, r.phase!.endsAt! + 1, rng);
            expect(t.phase!.seq).toBeGreaterThan(u.phase!.seq);
          }
          undone.add(ph.phase);
        }
      }
      prev = s;
      s = tick(s, (now += 1000), rng);
    }
    expect(s.status).toBe('ended');
    for (const ph of ['BRIEFING', 'ROLES', 'NEXT_UP', 'QUESTION_DISCUSS', 'QUESTION_ANSWER', 'QUESTION_REVEAL', 'TABLE_DISCUSS', 'TABLE_VOTE', 'TABLE_REVEAL', 'FINALE'] as Phase[]) {
      expect(checked.has(ph)).toBe(true);
    }
    for (const ph of ['BRIEFING', 'ROLES', 'NEXT_UP', 'QUESTION_DISCUSS', 'QUESTION_ANSWER', 'TABLE_DISCUSS', 'TABLE_VOTE'] as Phase[]) {
      expect(undone.has(ph)).toBe(true);
    }
    // Once something has been revealed to the room, undo is refused with a reason.
    for (const ph of ['QUESTION_REVEAL', 'TABLE_REVEAL', 'FINALE'] as Phase[]) expect(undone.has(ph)).toBe(false);
    // ENDED: no timer controls and no undo.
    const c = makeCtx(1, now);
    expect(applyHostAction(s, { type: 'pause' }, c).ok).toBe(false);
    expect(applyHostAction(s, { type: 'add_time' }, c).ok).toBe(false);
    expect(applyHostAction(s, { type: 'undo' }, c).ok).toBe(false);
  });

  it('undo is refused once an answer has arrived in the new phase', () => {
    const g = Game.start(8);
    g.toPhase('QUESTION_ANSWER', 0);
    expect(canUndo(g.s)).toBe(true);
    g.answer(g.s.players[0].name, true);
    expect(canUndo(g.s)).toBe(false);
    const r = applyHostAction(g.s, { type: 'undo' }, g.ctx);
    expect(r.ok ? null : r.error).toBe('wrong_phase');
  });

  it('undo is refused once a reveal has been shown, with a reason; allowed from the next step back into it', () => {
    const g = Game.start(8);
    g.toPhase('QUESTION_ANSWER', 0);
    for (const p of g.s.players) g.answer(p.name, true);
    g.next();
    expect(g.phase).toBe('QUESTION_REVEAL');
    const hv = hostView(g.s, g.ctx.now);
    expect(hv.canUndo).toBe(false);
    expect(hv.undoBlockedReason).toMatch(/already seen a reveal/);
    g.next(); // QUESTION_DISCUSS 1: nothing new revealed since this step began
    g.host({ type: 'rename_player', playerId: g.s.players[0].id, name: 'Renamed' });
    expect(undoStatus(g.s)).toEqual({ ok: true, reason: null });
    g.host({ type: 'undo' });
    expect(g.phase).toBe('QUESTION_REVEAL');
    expect(g.s.questionResults).toHaveLength(1);
    expect(g.s.players[0].name).toBe('Renamed');
    expect(g.s.phase!.pausedAt).toBe(g.ctx.now);
    // Undo is one level deep.
    expect(canUndo(g.s)).toBe(false);
    expect(undoStatus(g.s).reason).not.toBeNull();
  });

  it('end now closes the window and advances; add time while waiting restarts the timer', () => {
    const g = Game.start(8);
    g.toPhase('QUESTION_ANSWER', 0);
    g.host({ type: 'end_now' });
    expect(g.phase).toBe('QUESTION_REVEAL');
    g.host({ type: 'update_settings', patch: { autoRun: false } });
    g.wait(20_000);
    expect(g.s.phase!.waitingForHost).toBe(true);
    g.host({ type: 'add_time', seconds: 30 });
    expect(g.s.phase!.waitingForHost).toBe(false);
    expect(g.s.phase!.endsAt).toBe(g.ctx.now + 30_000);
    const pause = applyHostAction(g.s, { type: 'pause' }, g.ctx);
    expect(pause.ok).toBe(true);
  });
});

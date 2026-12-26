import { describe, expect, it } from 'vitest';
import type { GameState } from '@/lib/types';
import { applyHostAction, coach, createSession, projectRun, screenView, tick } from '@/lib/engine';
import { sayThis } from '@/lib/engine/coach/sayThis';
import { mulberry32 } from '@/lib/engine/rng';
import { Game, host, makeCtx, publishedSession, rehearsal, T0 } from './engine-helpers';

describe('coach projection and timing fix', () => {
  it('the default schedule projects 30:13 for 8 players from the lobby', () => {
    const { state } = rehearsal(1);
    const p = projectRun(state, T0)!;
    // Two 15 s role checks. Teams of four are down to two after two banishments, so no final vote.
    expect(p.projectedRunSeconds).toBe(1813);
    expect(p.status).toBe('on_time');
  });

  it('a rehearsal four minutes late gets a fix that brings it back inside 33 minutes', () => {
    const { state, ctx } = rehearsal(2);
    let now = T0 + 1000;
    ctx.setNow(now);
    let s = host(state, { type: 'start' }, ctx);
    const rng = mulberry32(2);
    while (s.phase!.phase !== 'QUESTION_DISCUSS') s = tick(s, (now += 1000), rng);
    s = host(s, { type: 'pause' }, makeCtx(1, now));
    now += 240_000;
    const c = coach(s, now);
    expect(c.projection!.status).toBe('late');
    // 34:13 nominal, minus whatever the bots saved in ROLES.
    expect(c.projection!.projectedRunSeconds).toBeGreaterThan(2040);
    expect(c.projection!.projectedRunSeconds).toBeLessThanOrEqual(2053);
    expect(c.fix).not.toBeNull();
    // Target 33 min: two round tables of 140 s in place of 180 s are enough.
    expect(c.fix!.changes).toEqual({ tableDiscussSeconds: 140 });
    expect(c.fix!.id).toBe('fix:tableDiscussSeconds=140');
    expect(c.fix!.label).toBe('Shorten round-table discussion to 140 s');
    expect(c.fix!.label).not.toMatch(/—/);
    const late = c.messages.find((m) => m.id === 'late')!;
    expect(late.severity).toBe('problem');
    expect(late.actions[0]).toMatchObject({ kind: 'host_action', action: { type: 'apply_coach_fix', fixId: c.fix!.id } });
    const stale = applyHostAction(s, { type: 'apply_coach_fix', fixId: 'fix:nope=1' }, makeCtx(1, now));
    expect(stale.ok ? null : stale.error).toBe('validation');
    s = host(s, { type: 'apply_coach_fix', fixId: c.fix!.id }, makeCtx(1, now));
    expect(s.settings.tableDiscussSeconds).toBe(140);
    const after = projectRun(s, now)!;
    expect(after.projectedRunSeconds).toBeLessThanOrEqual(33 * 60);
    expect(after.projectedRunSeconds).toBeGreaterThan(29 * 60);
    // Run the rest: the real finish is inside 33 minutes too.
    s = host(s, { type: 'resume' }, makeCtx(1, now));
    while (s.status !== 'ended') s = tick(s, (now += 1000), rng);
    expect(s.settings.lobbyBudgetSeconds + (s.endedAt! - s.startedAt!) / 1000).toBeLessThanOrEqual(33 * 60);
  });

  it('the briefing lever is offered only from the lobby', () => {
    const { state } = rehearsal(3);
    const slow: GameState = { ...state, settings: { ...state.settings, nextUpSeconds: 60, rolesSeconds: 500 } };
    const c = coach(slow, T0);
    expect(c.fix).not.toBeNull();
    expect(Object.keys(c.fix!.changes)).toContain('briefingSeconds');
    const started = host(slow, { type: 'start' }, makeCtx(1, T0));
    const c2 = coach(started, T0);
    expect(c2.fix).not.toBeNull();
    expect(Object.keys(c2.fix!.changes)).not.toContain('briefingSeconds');
  });
});

describe('coach lines and messages', () => {
  it('setup shows a checklist with the first open step current', () => {
    const ctx = makeCtx(1);
    const s = createSession({ name: 'x' }, ctx);
    const c = coach(s, ctx.now);
    expect(c.now).toBe('Setting up');
    expect(c.checklist![0]).toMatchObject({ id: 'roster', current: true, done: false });
    expect(c.next).toBe(c.checklist![0].label);
    expect(c.sayThis).toEqual([]);
    expect(c.projection).toBeNull();
  });

  it('published: link reminder counts traitors briefed without naming them', () => {
    const ctx = makeCtx(2);
    let s = publishedSession(8, ctx);
    s = { ...s, players: s.players.map((p, i) => (i < 3 ? { ...p, briefingOpenedAt: ctx.now } : p)) };
    const m = coach(s, ctx.now).messages.find((x) => x.id === 'links-unopened')!;
    expect(m.text).toMatch(/^5 of 8 players have not opened their link: /);
    expect(m.text).toMatch(/Traitors briefed: \d of 2\. Send everyone a reminder\./);
  });

  it('lobby: missing players, screen, rejoin and traitor-short messages; dismiss hides them', () => {
    const ctx = makeCtx(3);
    let s = publishedSession(8, ctx);
    s = host(s, { type: 'open_lobby' }, ctx);
    const t = s.players.find((p) => p.role === 'traitor')!;
    s = host(s, { type: 'remove_player', playerId: t.id }, ctx);
    let c = coach(s, ctx.now);
    expect(c.now).toMatch(/^Lobby: 0 of 7 phones joined$/);
    expect(c.nextNeedsHost).toBe(true);
    expect(c.sayThis[0]).toBe(`Scan the QR code or open your link. Code ${s.joinCode}.`);
    // One message lists every missing player with the combined effect.
    const missing = c.messages.filter((m) => m.id.startsWith('missing'));
    expect(missing).toHaveLength(1);
    expect(missing[0].id).toBe('missing-players');
    expect(missing[0].text).toMatch(/have not joined\..*start anyway.*If you remove all of them: .* 0, .* 0; 0 traitors\./);
    expect(missing[0].actions.map((a) => a.kind === 'host_action' && a.action.type)).toEqual(['start', ...Array(7).fill('remove_player')]);
    expect(c.messages.find((m) => m.id === 'traitor-short')!.actions[0]).toMatchObject({ action: { type: 'appoint_replacement_traitor' } });
    expect(c.forYourEyes[0]).toBe('Only 1 traitor is here. Consider appointing a replacement.');
    expect(c.messages.some((m) => m.id === 'open-screen')).toBe(true);
    s = host(s, { type: 'dismiss_coach_message', messageId: 'open-screen' }, ctx);
    c = coach(s, ctx.now);
    expect(c.messages.some((m) => m.id === 'open-screen')).toBe(false);
    expect(c.projection).not.toBeNull();
  });

  it('start with players not joined needs confirmation', () => {
    const ctx = makeCtx(4);
    let s = publishedSession(8, ctx);
    s = host(s, { type: 'open_lobby' }, ctx);
    const r = applyHostAction(s, { type: 'start' }, ctx);
    expect(r.ok ? null : r.error).toBe('confirm_required');
    s = host(s, { type: 'start', force: true }, ctx);
    expect(s.phase!.phase).toBe('BRIEFING');
  });

  it('in play: answer chase names appear only in the last 5 seconds; a team of two gets a message', () => {
    const g = Game.start(8);
    g.toPhase('QUESTION_ANSWER', 0);
    expect(coach(g.s, g.ctx.now).forYourEyes).toEqual([]);
    const end = g.s.phase!.endsAt!;
    const c = coach(g.s, end - 4000);
    expect(c.forYourEyes[0]).toMatch(/^Not answered: /);
    expect(c.sayThis).toEqual(['Last chance to answer. You have 15 seconds.', 'Your answer is your own. You do not have to follow the team.']);
    const a = g.team(0);
    g.host({ type: 'remove_player', playerId: g.pid(a[0]) });
    g.host({ type: 'remove_player', playerId: g.pid(a[1]) });
    const m = coach(g.s, g.ctx.now).messages.find((x) => x.id === `two-left:${g.s.teams[0].id}`)!;
    expect(m.text).toBe(`${g.s.teams[0].name} can no longer vote and will sit out round tables.`);
  });

  it('say-this lines for reveals, ties and verdicts come from the screen', () => {
    const g = Game.start(8);
    const [a1, a2, a3, a4] = g.team(0);
    g.toPhase('QUESTION_ANSWER', 0);
    g.answer(a1, true);
    g.answer(a2, false);
    g.answer(a3, false);
    g.next();
    const pq = g.s.playQuestions![0];
    const lines = sayThis(screenView(g.s, g.ctx.now));
    expect(lines[0]).toBe(`The answer is ${'ABCD'[pq.correctIndex]}, ${pq.options[pq.correctIndex]}.`);
    expect(lines).toContain(`${g.s.teams[0].name} got 1 of 4.`);
    expect(lines).toContain(`Somebody on ${g.s.teams[0].name} knew something.`);
    g.toPhase('TABLE_VOTE');
    g.vote(a1, a2);
    g.vote(a2, a1);
    g.vote(a3, a2);
    g.vote(a4, a1);
    const b1 = g.team(1)[0];
    g.banish(1, b1);
    g.next();
    expect(sayThis(screenView(g.s, g.ctx.now))[0]).toBe(`${g.s.teams[0].name} is tied. A 20-second revote starts now.`);
    g.vote(a1, a2);
    g.vote(a2, a1);
    g.vote(a3, a2);
    g.vote(a4, a2);
    g.next();
    const seen: string[] = [];
    while (g.phase === 'TABLE_REVEAL') {
      seen.push(...sayThis(screenView(g.s, g.ctx.now)));
      g.next();
    }
    const role = g.s.players.find((p) => p.name === a2)!.role === 'traitor' ? 'a traitor' : 'faithful';
    expect(seen).toContain(`${g.s.teams[0].name} has banished ${a2}.`);
    expect(seen).toContain(`${a2} was…`);
    expect(seen).toContain(`${a2} was ${role}.`);
    expect(seen).toContain(`${a2}, welcome to the jury.`);
    expect(seen).toContain(`${g.s.teams[1].name} has banished ${b1}.`);
  });
});

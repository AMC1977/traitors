import { describe, expect, it } from 'vitest';
import { applyHostAction, playerView } from '@/lib/engine';
import { host, makeCtx, publishedSession } from './engine-helpers';

const traitorIds = (s: { players: { id: string; role: string | null }[] }) =>
  s.players.filter((p) => p.role === 'traitor').map((p) => p.id).sort();

describe('publishing', () => {
  it('unpublish and republish keep the same traitors unless a redraw is requested', () => {
    const ctx = makeCtx(8);
    let s = publishedSession(10, ctx);
    const first = traitorIds(s);
    const tokens = s.players.map((p) => p.token);
    expect(tokens.every((t) => t != null)).toBe(true);
    for (let i = 0; i < 5; i++) {
      s = host(s, { type: 'unpublish' }, ctx);
      expect(s.status).toBe('setup');
      s = host(s, { type: 'publish' }, ctx);
      expect(traitorIds(s)).toEqual(first);
    }
    expect(s.players.map((p) => p.token)).toEqual(tokens);
    expect(s.publish!.revision).toBe(1);
    let changed = false;
    for (let i = 0; i < 10 && !changed; i++) {
      s = host(s, { type: 'redraw_roles' }, ctx);
      changed = traitorIds(s).join() !== first.join();
    }
    expect(changed).toBe(true);
  });

  it('questions lock after publish; editing after unpublish bumps the revision and keeps unchanged shuffles', () => {
    const ctx = makeCtx(9);
    let s = publishedSession(8, ctx);
    const pq0 = s.playQuestions!;
    const edit = applyHostAction(s, { type: 'upsert_question', question: { ...s.questionPool[0] } }, ctx);
    expect(edit.ok ? null : edit.error).toBe('wrong_status');
    s = host(s, { type: 'unpublish' }, ctx);
    const slot0 = s.questionPool.find((q) => q.id === s.slots[0])!;
    s = host(s, { type: 'upsert_question', question: { ...slot0, text: 'A brand new question?' } }, ctx);
    s = host(s, { type: 'publish' }, ctx);
    expect(s.publish!.revision).toBe(2);
    expect(s.publish!.questionsChanged).toBe(true);
    expect(s.playQuestions![0].text).toBe('A brand new question?');
    for (let i = 1; i < 11; i++) expect(s.playQuestions![i].options).toEqual(pq0[i].options);
    // A traitor's briefing shows the notice; a faithful one has no briefing questions.
    const t = s.players.find((p) => p.role === 'traitor')!;
    const f = s.players.find((p) => p.role === 'faithful')!;
    const tv = playerView(s, t.id, ctx.now).screen;
    expect(tv.type === 'briefing' && tv.traitorBriefing?.questionsChanged).toBe(true);
    expect(tv.type === 'briefing' && tv.traitorBriefing?.questions).toHaveLength(11);
    const fv = playerView(s, f.id, ctx.now).screen;
    expect(fv.type === 'briefing' && fv.traitorBriefing).toBeNull();
  });

  it('publish check blocks bad sessions', () => {
    const ctx = makeCtx(1);
    let s = publishedSession(8, ctx);
    s = host(s, { type: 'unpublish' }, ctx);
    s = host(s, { type: 'set_slot', slot: 3, questionId: null }, ctx);
    const r = applyHostAction(s, { type: 'publish' }, ctx);
    expect(r.ok ? null : r.error).toBe('validation');
  });

  it('moving a player after publish is allowed only within the traitor limits', () => {
    const ctx = makeCtx(12);
    let s = publishedSession(10, ctx);
    // Craft: both traitors on team A (5 players, cap 2).
    const A = s.teams[0].id;
    const B = s.teams[1].id;
    const inA = s.players.filter((p) => p.teamId === A);
    s = { ...s, players: s.players.map((p) => ({ ...p, role: p.id === inA[0].id || p.id === inA[1].id ? 'traitor' : 'faithful' })) };
    // Moving a faithful out leaves 4 with 2 traitors: over the cap.
    const r = applyHostAction(s, { type: 'move_player', playerId: inA[2].id, teamId: B }, ctx);
    expect(r.ok ? null : r.error).toBe('validation');
    // Moving a traitor out is fine (A: 4 with 1, B: 6 with 1).
    const ok = applyHostAction(s, { type: 'move_player', playerId: inA[0].id, teamId: B }, ctx);
    expect(ok.ok).toBe(true);
  });

  it('replacement traitor: appointed in the lobby within the caps, sees the briefing at ROLES', () => {
    const ctx = makeCtx(13);
    let s = publishedSession(8, ctx);
    const t = s.players.find((p) => p.role === 'traitor')!;
    s = host(s, { type: 'remove_player', playerId: t.id }, ctx);
    s = host(s, { type: 'open_lobby' }, ctx);
    s = host(s, { type: 'appoint_replacement_traitor' }, ctx);
    const rep = s.players.find((p) => p.replacementTraitor)!;
    expect(rep.role).toBe('traitor');
    expect(rep.teamId).toBe(t.teamId);
    s = { ...s, players: s.players.map((p) => ({ ...p, joinedAt: ctx.now })) };
    const r = applyHostAction(s, { type: 'start' }, ctx);
    // Team lost a player: 3 active, start check fails; add a late faithful to fill.
    expect(r.ok).toBe(false);
    s = host(s, { type: 'add_player', name: 'Late', teamId: t.teamId }, ctx);
    s = { ...s, players: s.players.map((p) => ({ ...p, joinedAt: ctx.now })) };
    s = host(s, { type: 'start' }, ctx);
    expect(s.publicTraitorCount).toBe(2);
    s = host(s, { type: 'next' }, ctx);
    const v = playerView(s, rep.id, ctx.now).screen;
    expect(v.type === 'role' && v.replacementBriefing).toHaveLength(11);
    const other = playerView(s, s.players.find((p) => p.role === 'traitor' && !p.replacementTraitor && p.status === 'active')!.id, ctx.now).screen;
    expect(other.type === 'role' && other.replacementBriefing).toBeNull();
  });
});

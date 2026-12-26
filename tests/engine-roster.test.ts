import { describe, expect, it } from 'vitest';
import { applyHostAction, createSession, duplicateSession, playerView } from '@/lib/engine';
import { fixtureQuestions, Game, host, makeCtx, NAMES, publishedSession } from './engine-helpers';

describe('roster changes', () => {
  it('a player renamed in the lobby and again mid-game keeps team, role, answers and votes', () => {
    const ctx = makeCtx(4);
    let s = publishedSession(8, ctx);
    s = host(s, { type: 'open_lobby' }, ctx);
    const p0 = s.players[0];
    s = host(s, { type: 'rename_player', playerId: p0.id, name: 'Lobby Name' }, ctx);
    s = { ...s, players: s.players.map((p) => ({ ...p, joinedAt: ctx.now })) };
    s = host(s, { type: 'start' }, ctx);
    const g = new Game(s, ctx);
    g.toPhase('QUESTION_ANSWER', 0);
    g.answer('Lobby Name', true);
    g.toPhase('TABLE_VOTE');
    const mate = g.s.players.find((p) => p.teamId === p0.teamId && p.id !== p0.id)!;
    g.vote('Lobby Name', mate.name);
    g.host({ type: 'rename_player', playerId: p0.id, name: 'Game Name' });
    const after = g.s.players.find((p) => p.id === p0.id)!;
    expect(after.name).toBe('Game Name');
    expect(after.teamId).toBe(p0.teamId);
    expect(after.role).toBe(p0.role);
    expect(g.s.answers.find((a) => a.playerId === p0.id)).toBeDefined();
    expect(g.s.votes.find((v) => v.playerId === p0.id)!.target).toBe(mate.id);
    expect(playerView(g.s, p0.id, ctx.now).me.name).toBe('Game Name');
    const dup = applyHostAction(g.s, { type: 'rename_player', playerId: p0.id, name: g.s.players[1].name.toUpperCase() }, ctx);
    expect(dup.ok ? null : dup.error).toBe('validation');
  });

  it('late arrivals: faithful and active before question 1 opens, a watcher afterwards', () => {
    const g = Game.start(8);
    g.host({ type: 'add_player', name: 'Early' });
    const early = g.s.players.find((p) => p.name === 'Early')!;
    expect(early).toMatchObject({ role: 'faithful', status: 'active', addedLate: true });
    expect(early.token).not.toBeNull();
    g.toPhase('QUESTION_DISCUSS', 0);
    g.host({ type: 'add_player', name: 'Later' });
    expect(g.s.players.find((p) => p.name === 'Later')!.status).toBe('watcher');
    const v = playerView(g.s, g.pid('Later'), g.ctx.now);
    expect(v.screen.type === 'question' && v.screen.readOnly).toBe(true);
  });

  it('remove in setup deletes; after publish marks removed and the phone shows removed', () => {
    const ctx = makeCtx(2);
    let s = createSession({ name: 'x' }, ctx);
    s = host(s, { type: 'set_roster', names: NAMES.slice(0, 9) }, ctx);
    s = host(s, { type: 'remove_player', playerId: s.players[0].id }, ctx);
    expect(s.players).toHaveLength(8);
    const pub = publishedSession(9, makeCtx(3));
    const c2 = makeCtx(4);
    const r = host(pub, { type: 'remove_player', playerId: pub.players[0].id }, c2);
    expect(r.players[0].status).toBe('removed');
    expect(playerView(r, r.players[0].id, 0).screen.type).toBe('removed');
  });

  it('two sessions are isolated; duplicate copies setup only', () => {
    const ctx = makeCtx(6);
    let a = createSession({ name: 'A', questions: fixtureQuestions() }, ctx);
    let b = createSession({ name: 'B', questions: fixtureQuestions() }, ctx);
    a = host(a, { type: 'set_roster', names: NAMES.slice(0, 8) }, ctx);
    b = host(b, { type: 'set_roster', names: NAMES.slice(8, 18) }, ctx);
    const q = a.questionPool[0];
    a = host(a, { type: 'upsert_question', question: { ...q, text: 'Edited in A only?', correctIndex: 3 } }, ctx);
    expect(a.questionPool[0].text).toBe('Edited in A only?');
    expect(b.questionPool[0].text).toBe(q.text);
    expect(b.players.map((p) => p.name)).toEqual(NAMES.slice(8, 18));
    expect(a.joinCode).not.toBe(b.joinCode);
    const d = duplicateSession(a, { name: 'A2' }, ctx);
    expect(d.id).not.toBe(a.id);
    expect(d.status).toBe('setup');
    expect(d.players.map((p) => p.name).sort()).toEqual(a.players.map((p) => p.name).sort());
    expect(d.players.every((p) => p.role == null && p.token == null)).toBe(true);
    expect(d.questionPool[0].text).toBe('Edited in A only?');
  });
});

import { describe, expect, it } from 'vitest';
import type { GameState } from '@/lib/types';
import { buildReplay, hostView, markReplayed, playerView, replayLink, replayProblem, screenView } from '@/lib/engine';
import { Game, host, makeCtx, T0, tickUntil, fixtureQuestions } from './engine-helpers';
import { createHouseRehearsal, createSession } from '@/lib/engine';

/** A finished house party of people (a bot game with the bot and rehearsal flags taken off). */
function endedHouse(seed = 3, players = 7): GameState {
  const ctx = makeCtx(seed);
  const s = host(createHouseRehearsal({ players }, ctx), { type: 'start' }, ctx);
  const done = tickUntil(s, T0, (x) => x.status === 'ended', seed).state;
  return {
    ...done,
    name: "Sam's house party",
    isRehearsal: false,
    houseSource: { kind: 'sealed', sealed: { code: 'ABCDEF', name: 'Gran', count: 11, problems: [] } },
    players: done.players.map((p) => ({ ...p, isBot: false, autoPlay: undefined, activeDeviceId: `dev-${p.name}` })),
  };
}

function endedTeams(n = 9): GameState {
  const g = Game.start(n);
  g.until((x) => x.s.status === 'ended', 600);
  return g.s;
}

/** Everything a game writes while it is played must be absent. */
function expectUnplayed(s: GameState) {
  for (const k of ['answers', 'votes', 'finalDecisions', 'juryPicks', 'questionResults', 'tables', 'joinRequests'] as const) expect(s[k]).toEqual([]);
  expect(s.finalResults).toBeNull();
  expect(s.startedAt).toBeNull();
  expect(s.endedAt).toBeNull();
  expect(s.teams.every((t) => t.pot.num === 0)).toBe(true);
  expect(s.players.every((p) => p.status === 'active' && p.banishedAtTable == null && p.roleRevealedAt == null && p.joinedAt == null && p.activeDeviceId == null)).toBe(true);
}

describe('replay', () => {
  it('is only for a finished, real game', () => {
    const ctx = makeCtx(1);
    expect(replayProblem(createSession({ name: 'x', mode: 'house' }, ctx))).toMatch(/finish/);
    expect(replayProblem({ ...endedHouse(), isRehearsal: true })).toMatch(/rehearsal/i);
    expect(replayProblem(endedHouse())).toBeNull();
    expect(() => buildReplay(createSession({ name: 'x', mode: 'house' }, ctx), ctx)).toThrow();
  });

  it('house: a new open lobby with everyone, the same host, PIN and settings, and nothing carried over', () => {
    const src = endedHouse();
    src.settings.potTarget = 480;
    expect(src.players.some((p) => p.status === 'banished')).toBe(true);
    const ctx = makeCtx(99);
    // The test ids are counters: keep the new game's apart from the old one's.
    const { newId, newToken } = ctx;
    const { state: s } = buildReplay(src, { ...ctx, newId: (x) => `new_${newId(x)}`, newToken: () => `new_${newToken()}` });
    expect(s.status).toBe('lobby');
    expect(s.name).toBe("Sam's house party");
    expect(s.id).not.toBe(src.id);
    expect(s.joinCode).not.toBe(src.joinCode);
    expect(s.players.map((p) => p.name)).toEqual(src.players.map((p) => p.name));
    expect(s.players.filter((p) => p.isHost).map((p) => p.name)).toEqual(src.players.filter((p) => p.isHost).map((p) => p.name));
    expect(s.hostPin).toBe(src.hostPin);
    expect(s.settings.potTarget).toBe(480);
    expect(s.players.every((p) => p.role === null)).toBe(true);
    expect(s.playQuestions).toBeNull();
    // A sealed set's answers are known by now.
    expect(s.houseSource).toEqual({ kind: 'blind', sealed: null });
    expect(s.questionPool).toEqual([]);
    const old = new Set(src.players.flatMap((p) => [p.id, p.token]));
    expect(s.players.some((p) => old.has(p.id) || old.has(p.token))).toBe(false);
    expectUnplayed(s);
  });

  it('house: traitors are drawn again, evenly, with last game\'s traitors neither kept nor spared', () => {
    const src = endedHouse();
    const before = new Set(src.players.filter((p) => p.role === 'traitor').map((p) => p.name));
    const counts = new Map<string, number>();
    const runs = 700;
    for (let i = 0; i < runs; i++) {
      const ctx = makeCtx(1000 + i);
      const { state } = buildReplay(src, ctx);
      const s = host({ ...state, players: state.players.map((p) => ({ ...p, joinedAt: T0 })) }, { type: 'start' }, ctx);
      const t = s.players.filter((p) => p.role === 'traitor');
      expect(t).toHaveLength(2);
      for (const p of t) counts.set(p.name, (counts.get(p.name) ?? 0) + 1);
    }
    expect(before.size).toBe(2);
    // 2 of 7 each time: 200 expected, about 12 standard deviation.
    for (const p of src.players) {
      expect(counts.get(p.name)).toBeGreaterThan(145);
      expect(counts.get(p.name)).toBeLessThan(255);
    }
  });

  it('leaves out removed players and brings in late arrivals', () => {
    const src = endedHouse(5, 8);
    src.players[7].status = 'removed';
    src.players[6].status = 'watcher';
    src.players[6].addedLate = true;
    const { state } = buildReplay(src, makeCtx(2));
    expect(state.players.map((p) => p.name)).toEqual(src.players.slice(0, 7).map((p) => p.name));
    expect(state.players.every((p) => p.status === 'active' && !p.addedLate)).toBe(true);
  });

  it('teams: published straight away with new questions and a new draw, same teams', () => {
    const src = endedTeams();
    const { state: s } = buildReplay(src, makeCtx(50));
    expect(s.status).toBe('published');
    expect(s.teams.map((t) => t.name)).toEqual(src.teams.map((t) => t.name));
    for (const p of src.players) {
      const teamOf = (g: GameState) => g.teams.find((t) => t.id === g.players.find((x) => x.name === p.name)!.teamId)!.name;
      expect(teamOf(s)).toBe(teamOf(src));
    }
    expect(s.players.filter((p) => p.role === 'traitor')).toHaveLength(2);
    const played = new Set(src.playQuestions!.map((q) => q.text));
    expect(s.playQuestions).toHaveLength(11);
    expect(s.playQuestions!.some((q) => played.has(q.text))).toBe(false);
    expectUnplayed(s);
  });

  it('teams: with enough unplayed questions of its own, it does not dip into the starter bank', () => {
    const src = endedTeams();
    src.questionPool = [...src.questionPool, ...fixtureQuestions(40).map((q) => ({ ...q, id: `own_${q.id}`, text: `Own ${q.text}` }))];
    const { state } = buildReplay(src, makeCtx(51));
    expect(state.questionPool.some((q) => q.id.startsWith('q_starter'))).toBe(false);
  });

  it('teams: too few players left stays in setup, with links ready', () => {
    const src = endedTeams(8);
    src.players[0].status = 'removed';
    const { state } = buildReplay(src, makeCtx(52));
    expect(state.status).toBe('setup');
    expect(state.players).toHaveLength(7);
    expect(state.players.every((p) => p.token)).toBe(true);
  });

  it('shows each player only their own new link', () => {
    const src = endedHouse();
    const me = src.players.find((p) => !p.isHost)!;
    const hostP = src.players.find((p) => p.isHost)!;
    expect(playerView(src, me.id, T0).replay).toEqual({ path: null, canCreate: false });
    expect(playerView(src, hostP.id, T0).replay).toEqual({ path: null, canCreate: true });
    const ctx = makeCtx(77);
    ctx.newToken = ((n) => () => `new-token-${String(++n).padStart(3, '0')}`)(0);
    const built = buildReplay(src, ctx);
    const link = replayLink(built, built.state, T0);
    const r = markReplayed(src, link, ctx);
    if (!r.ok) throw new Error(r.message);
    expect(r.state.rev).toBe(src.rev + 1);
    expect(r.state.finalResults).toEqual(src.finalResults);
    for (const p of src.players) {
      const v = playerView(r.state, p.id, T0);
      const mine = built.state.players.find((x) => x.name === p.name)!.token!;
      expect(v.replay?.path).toBe(`/play/${mine}`);
      const text = JSON.stringify(v);
      for (const other of built.state.players) if (other.token !== mine) expect(text).not.toContain(other.token!);
    }
    const screen = screenView(r.state, T0);
    expect(screen.nextScreenToken).toBe(built.state.screenToken);
    for (const p of built.state.players) expect(JSON.stringify(screen)).not.toContain(p.token!);
    expect(hostView(r.state, T0).replay).toEqual({ sessionId: built.state.id });
  });
});

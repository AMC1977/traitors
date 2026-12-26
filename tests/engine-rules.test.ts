/** The 26 December rules (SPEC section 3 and its acceptance tests), in both modes. */
import { describe, expect, it } from 'vitest';
import type { GameState, PlayerScreen } from '@/lib/types';
import { applyHostAction, coach, createSession, hostView, houseEnter, playerView, resultsCsv, screenView, tick } from '@/lib/engine';
import { undoStatus } from '@/lib/engine/actions';
import { applyInputs, validateInput } from '@/lib/engine/inputs';
import { inputCounted } from '@/lib/server/inputCheck';
import { sayThis } from '@/lib/engine/coach/sayThis';
import { mulberry32 } from '@/lib/engine/rng';
import { Game, host, makeCtx, NAMES, rehearsal } from './engine-helpers';

const screenOf = (g: Game, name: string): PlayerScreen => playerView(g.s, g.pid(name), g.ctx.now).screen;
const stage = (g: Game) => screenView(g.s, g.ctx.now).stage;
const role = (g: Game, name: string) => g.s.players.find((p) => p.name === name)!.role;
const status = (g: Game, name: string) => g.s.players.find((p) => p.name === name)!.status;
const traitorIn = (g: Game, team: number) => g.team(team).find((n) => role(g, n) === 'traitor')!;
const faithfulIn = (g: Game, team: number) => g.team(team).filter((n) => role(g, n) === 'faithful');

/** A started house party (not a rehearsal) of n human players, at ROLES. */
function houseGame(n = 7, seed = 1): Game {
  const ctx = makeCtx(seed);
  let s = createSession({ name: 'Rules', mode: 'house' }, ctx);
  s = host(s, { type: 'open_lobby' }, ctx);
  for (const [i, name] of NAMES.slice(0, n).entries()) {
    const r = houseEnter(s, { name, deviceId: `d-${name}`, asHost: i === 0 }, ctx).result;
    if (!r.ok) throw new Error(r.message);
    s = r.state;
  }
  // Tests act without a device id.
  s = { ...s, players: s.players.map((p) => ({ ...p, activeDeviceId: null })) };
  s = host(s, { type: 'start' }, ctx);
  return new Game(s, ctx);
}

/** Expire the current timed step without anybody acting. */
function runOut(g: Game): void {
  g.ctx.setNow(g.s.phase!.endsAt!);
  g.s = tick(g.s, g.ctx.now);
}

describe('compulsory voting', () => {
  for (const mode of ['teams', 'house'] as const) {
    const make = () => (mode === 'house' ? houseGame() : Game.start(8));

    it(`${mode}: no phone offers "nobody", and the server refuses it, a self vote and a stranger`, () => {
      const g = make();
      g.toPhase('TABLE_VOTE');
      for (const n of g.team(0)) {
        const v = screenOf(g, n);
        if (v.type !== 'vote') throw new Error(v.type);
        expect(v.options.map((o) => o.label).sort()).toEqual(g.team(0).filter((x) => x !== n).sort());
        for (const target of ['nobody', g.pid(n), 'p_unknown']) {
          expect(g.tryAct(n, { type: 'vote', table: 1, stage: 'main', target }).ok).toBe(false);
        }
      }
    });

    it(`${mode}: missing voters are named for 20 s, can still vote, then the game votes for them`, () => {
      const g = make();
      g.toPhase('TABLE_VOTE');
      const team = g.team(0);
      const [late, never] = team;
      for (const n of team.slice(2)) g.vote(n, late);
      if (mode === 'teams') g.banish(1, g.team(1)[0]);
      runOut(g);
      expect(g.phase).toBe('VOTE_GRACE');
      expect(g.s.phase!.endsAt! - g.s.phase!.startedAt).toBe(20_000);
      const st = stage(g);
      expect(st.type === 'tableVote' && st.waitingFor).toEqual([late, never]);
      expect(sayThis(screenView(g.s, g.ctx.now)).join(' ')).toContain(`We are waiting for ${late} and ${never}.`);
      const mine = screenOf(g, late);
      expect(mine).toMatchObject({ type: 'vote', voting: true, grace: true, myVote: null });
      g.vote(late, never);
      expect(stage(g)).toMatchObject({ waitingFor: [never] });
      runOut(g);
      expect(g.phase).not.toBe('VOTE_GRACE');
      const cast = g.s.votes.filter((v) => v.byGame);
      expect(cast.map((v) => v.playerId)).toEqual([g.pid(never)]);
      expect(cast[0].target).not.toBe(g.pid(never));
      expect(team.map((n) => g.pid(n))).toContain(cast[0].target);
      expect(g.teamTable(1, 0).mainTally!.reduce((a, e) => a + e.votes, 0)).toBe(team.length);
      g.toPhase('TABLE_REVEAL');
      expect(screenOf(g, never)).toMatchObject({ type: 'verdict', gameVotedFor: g.name(cast[0].target) });
      expect(screenOf(g, late)).not.toHaveProperty('gameVotedFor');
    });

    it(`${mode}: the grace period ends as soon as the last vote is in, and a full vote skips it`, () => {
      const g = make();
      g.toPhase('TABLE_VOTE');
      if (mode === 'teams') g.banish(1, g.team(1)[0]);
      runOut(g);
      expect(g.phase).toBe('VOTE_GRACE');
      g.banish(0, g.team(0)[0]);
      g.wait(1);
      expect(g.phase).toBe('TABLE_REVEAL');
      expect(g.s.votes.some((v) => v.byGame)).toBe(false);
    });
  }

  it('every round table that runs banishes exactly one player per voting team, with nobody voting at all', () => {
    for (let seed = 1; seed <= 12; seed++) {
      for (const g of [Game.start(8 + (seed % 5), seed), houseGame(5 + (seed % 4), seed)]) {
        g.until((x) => x.s.status === 'ended', 600);
        for (const rec of g.s.tables) {
          for (const tt of rec.teams) {
            if (!tt.voting) continue;
            expect(tt.outcome!.kind).toBe('banish');
            const voters = tt.options.length;
            expect(tt.mainTally!.reduce((a, e) => a + e.votes, 0)).toBe(voters);
            if (tt.revoteTally) expect(tt.revoteTally.reduce((a, e) => a + e.votes, 0)).toBeGreaterThanOrEqual(voters - 1);
          }
        }
        const tables = g.s.tables.flatMap((r) => r.teams).filter((tt) => tt.voting).length;
        expect(g.s.players.filter((p) => p.status === 'banished')).toHaveLength(tables);
      }
    }
  });

  it('a second tie is drawn between the tied players only, the same way on every replay, and the room is told', () => {
    const picked = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      const g = houseGame(6, seed);
      const [a, b, c, d, e, f] = g.team(0);
      const tie = () => {
        g.vote(a, b);
        g.vote(b, a);
        g.vote(c, a);
        g.vote(d, b);
        g.vote(e, a);
        g.vote(f, b);
      };
      g.toPhase('TABLE_VOTE');
      tie();
      g.next();
      expect(g.phase).toBe('TABLE_REVOTE');
      expect(screenOf(g, a)).not.toHaveProperty('gameVotedFor');
      tie();
      const before = g.s;
      const at = g.ctx.now + 1;
      g.next();
      const out = g.teamTable(1, 0).outcome!;
      if (out.kind !== 'banish') throw new Error('nobody banished');
      expect(out.byDraw).toBe(true);
      expect([g.pid(a), g.pid(b)]).toContain(out.playerId);
      picked.add(out.playerId === g.pid(a) ? 'a' : 'b');
      const again = applyHostAction(before, { type: 'next' }, makeCtx(99, at));
      expect(again.ok && again.state.tables[0].teams[0].outcome).toEqual(out);
      g.until(() => {
        const st = stage(g);
        return st.type === 'tableReveal' && st.beat === 'NAME';
      });
      const st = stage(g);
      expect(st.type === 'tableReveal' && st.teams[0].byDraw).toBe(true);
      expect(sayThis(screenView(g.s, g.ctx.now))[0]).toMatch(/drew a name at random/);
      expect(screenOf(g, c)).toMatchObject({ result: { byDraw: true } });
    }
    expect(picked).toEqual(new Set(['a', 'b']));
  });

  it('the export marks votes cast by the game and successors', () => {
    const g = Game.start(8);
    g.toPhase('TABLE_VOTE');
    const t = traitorIn(g, 0);
    const mate = g.team(0).find((n) => n !== t)!;
    for (const n of g.team(0)) if (n !== mate) g.vote(n, n === t ? mate : t);
    g.toPhase('TABLE_SUCCESSOR');
    const heir = g.team(0)[0];
    g.act(t, { type: 'name_successor', table: 1, target: g.pid(heir) });
    g.toPhase('ENDED');
    const lines = resultsCsv(g.s).slice(1).split('\r\n').map((l) => l.split(','));
    const col = (n: string) => lines[0].indexOf(n);
    const row = (n: string) => lines.find((l) => l[1] === n)!;
    expect(row(mate)[col('votes_cast_by_game')]).toMatch(/^table 1/);
    expect(row(t)[col('votes_cast_by_game')]).not.toMatch(/table 1/);
    expect(row(heir)[col('successor_of')]).toBe(t);
  });
});

describe('the successor', () => {
  /** Leaves one traitor in a house party: only the last one names a successor. */
  function lastTraitor(g: Game): void {
    if (g.s.teams.length > 1) return;
    const keep = g.pid(traitorIn(g, 0));
    g.s = { ...g.s, publicTraitorCount: 1, players: g.s.players.map((p) => (p.role === 'traitor' && p.id !== keep ? { ...p, role: 'faithful' as const } : p)) };
  }

  /** The table's first traitor is caught at table 1 and the game is at TABLE_SUCCESSOR. */
  function caught(g: Game): string {
    g.toPhase('TABLE_VOTE');
    lastTraitor(g);
    const t = traitorIn(g, 0);
    g.banish(0, t);
    if (g.s.teams.length > 1) g.banish(1, faithfulIn(g, 1)[0]);
    g.toPhase('TABLE_SUCCESSOR');
    return t;
  }

  for (const mode of ['teams', 'house'] as const) {
    const make = (seed = 1) => (mode === 'house' ? houseGame(7, seed) : Game.start(8, seed));

    it(`${mode}: the banished traitor names somebody, who is a traitor from the next question`, () => {
      const g = make();
      const t = caught(g);
      expect(g.s.phase!.endsAt! - g.s.phase!.startedAt).toBe(20_000);
      const heir = faithfulIn(g, 0)[0];
      const mine = screenOf(g, t);
      expect(mine.type === 'successor' && mine.naming!.options.map((o) => o.name).sort()).toEqual(g.team(0).sort());
      expect(screenOf(g, heir)).toEqual({ type: 'successor', table: 1, naming: null });
      expect(stage(g)).toEqual({ type: 'successor', table: 1, traitorNames: [t] });
      // Nobody else can name one, and not a banished or unknown player.
      expect(g.tryAct(heir, { type: 'name_successor', table: 1, target: g.pid(heir) }).ok).toBe(false);
      expect(g.tryAct(t, { type: 'name_successor', table: 1, target: g.pid(t) }).ok).toBe(false);
      g.act(t, { type: 'name_successor', table: 1, target: g.pid(heir) });
      expect(role(g, heir)).toBe('faithful');
      g.wait(1);
      expect(g.phase).toBe('ROLE_CHECK');
      expect(role(g, heir)).toBe('traitor');
      expect(g.s.phase!.endsAt! - g.s.phase!.startedAt).toBe(15_000);
      // Everyone gets the same kind of screen; only the heir's says anything new.
      expect(screenOf(g, heir)).toMatchObject({
        type: 'roleCheck',
        check: { role: 'traitor', recruited: true, howToWin: 'You are now a traitor. A green tick marks each right answer. Survive to the end and the pot is yours.', briefing: null },
      });
      for (const n of g.team(0)) expect(Object.keys((screenOf(g, n) as { check: object }).check)).toEqual(['role', 'howToWin', 'recruited', 'briefing']);
      expect(screenOf(g, t)).toEqual({ type: 'roleCheck', table: 1, check: null });
      // The room hears that it happened, never who.
      const sv = screenView(g.s, g.ctx.now);
      expect(sv.stage).toEqual({ type: 'roleCheck', table: 1, successors: 1 });
      expect(sayThis(sv)[0]).toBe('The traitor has named a successor.');
      expect(JSON.stringify(sayThis(sv))).not.toContain(heir);
      g.toPhase('QUESTION_DISCUSS', 4);
      expect(screenOf(g, heir)).toMatchObject({ aidCorrectIndex: g.correct(4), aidMode: 'always' });
    });

    it(`${mode}: no choice in 20 s means the game picks one of the list`, () => {
      const g = make(3);
      caught(g);
      runOut(g);
      expect(g.phase).toBe('ROLE_CHECK');
      const rec = g.teamTable(1, 0).successor!;
      expect(rec.auto).toBe(true);
      expect(g.team(0).map((n) => g.pid(n))).toContain(rec.playerId);
    });
  }

  it('naming a player who is already a traitor changes nothing and tells nobody', () => {
    const g = Game.start(10);
    const [x, y] = g.team(0).filter((n) => role(g, n) === 'faithful');
    // Two traitors on one team.
    g.s = { ...g.s, players: g.s.players.map((p) => ([x, y].includes(p.name) ? { ...p, role: 'traitor' as const } : p)) };
    const t = caught(g);
    const other = traitorIn(g, 0);
    const before = g.s.players.map((p) => p.role);
    g.act(t, { type: 'name_successor', table: 1, target: g.pid(other) });
    const chooser = screenOf(g, t);
    expect(JSON.stringify(chooser)).not.toMatch(/already|traitor/);
    g.wait(1);
    expect(g.s.players.map((p) => p.role)).toEqual(before);
    expect(screenOf(g, other)).toMatchObject({ check: { role: 'traitor', recruited: false } });
    expect(stage(g)).toEqual({ type: 'roleCheck', table: 1, successors: 1 });
  });

  it('two traitors caught at the same table each name one', () => {
    let seed = 1;
    let g = Game.start(10, seed);
    while (!traitorIn(g, 0) || !traitorIn(g, 1)) g = Game.start(10, ++seed);
    g.toPhase('TABLE_VOTE');
    const ts = [0, 1].map((i) => traitorIn(g, i));
    ts.forEach((t, i) => g.banish(i, t));
    g.toPhase('TABLE_SUCCESSOR');
    expect(stage(g)).toMatchObject({ traitorNames: ts });
    g.act(ts[0], { type: 'name_successor', table: 1, target: g.pid(g.team(0)[0]) });
    g.wait(1);
    expect(g.phase).toBe('TABLE_SUCCESSOR'); // still waiting for the other
    // Only from their own team.
    expect(g.tryAct(ts[1], { type: 'name_successor', table: 1, target: g.pid(g.team(0)[1]) }).ok).toBe(false);
    g.act(ts[1], { type: 'name_successor', table: 1, target: g.pid(g.team(1)[0]) });
    g.wait(1);
    expect(g.phase).toBe('ROLE_CHECK');
    expect(g.s.players.filter((p) => p.successorOf != null)).toHaveLength(2);
    expect(stage(g)).toMatchObject({ successors: 2 });
  });

  it('is offered only while a later vote can still happen', () => {
    // House: 5 players never, 6 after table 1 only, 7 and 8 after both.
    const offered = (n: number, table: 1 | 2): boolean => {
      const g = houseGame(n);
      lastTraitor(g);
      for (let t = 1; t <= table; t++) {
        g.until((x) => x.s.status === 'ended' || (x.phase === 'TABLE_VOTE' && x.s.phase!.table === t));
        if (g.s.status === 'ended') return false;
        g.banish(0, t === table ? traitorIn(g, 0) : faithfulIn(g, 0)[0]);
        g.until((x) => x.phase === 'TABLE_SUCCESSOR' || x.phase === 'ROLE_CHECK');
      }
      return g.phase === 'TABLE_SUCCESSOR';
    };
    expect([5, 6, 7, 8].map((n) => offered(n, 1))).toEqual([false, true, true, true]);
    expect([6, 7, 8].map((n) => offered(n, 2))).toEqual([false, true, true]);
    // Final vote: straight to the finale.
    const g = houseGame(7);
    g.toPhase('FINAL_DECISION');
    g.team(0).forEach((n) => g.act(n, { type: 'final_decision', choice: 'banish' }));
    g.toPhase('TABLE_VOTE');
    g.banish(0, traitorIn(g, 0));
    g.until((x) => x.phase !== 'TABLE_VOTE' && x.phase !== 'TABLE_REVEAL');
    expect(g.s.phase!.nextUp).toEqual({ kind: 'finale' });
  });

  it('house: no successor while another traitor is at the table; the last one names one', () => {
    const g = houseGame(7);
    g.toPhase('TABLE_VOTE');
    g.banish(0, traitorIn(g, 0));
    g.until((x) => x.phase === 'TABLE_SUCCESSOR' || x.phase === 'ROLE_CHECK');
    expect(g.phase).toBe('ROLE_CHECK');
    expect(stage(g)).toEqual({ type: 'roleCheck', table: 1, successors: 0 });
    g.until((x) => x.phase === 'TABLE_VOTE' && x.s.phase!.table === 2);
    const last = traitorIn(g, 0);
    g.banish(0, last);
    g.toPhase('TABLE_SUCCESSOR');
    expect(stage(g)).toMatchObject({ table: 2, traitorNames: [last] });
  });

  it('house: a table that catches a traitor at every vote always clears it', () => {
    for (const n of [5, 6, 7, 8]) {
      for (let seed = 1; seed <= 10; seed++) {
        const g = houseGame(n, seed);
        let seen = -1;
        while (g.s.status !== 'ended') {
          const ph = g.s.phase!;
          if (ph.seq !== seen) {
            seen = ph.seq;
            if (ph.phase === 'FINAL_DECISION') g.team(0).forEach((x) => g.act(x, { type: 'final_decision', choice: 'banish' }));
            if (ph.phase === 'TABLE_VOTE' && traitorIn(g, 0)) g.banish(0, traitorIn(g, 0));
            if (ph.phase === 'TABLE_SUCCESSOR') {
              const by = g.teamTable(ph.table!, 0).successor!.byId;
              g.act(g.name(by), { type: 'name_successor', table: ph.table!, target: g.pid(faithfulIn(g, 0)[0]) });
            }
          }
          g.next();
        }
        expect(g.s.players.filter((p) => p.role === 'traitor' && p.status === 'active')).toEqual([]);
      }
    }
  });

  it('every round table ends with a role check, a faithful banishment included', () => {
    for (const g of [Game.start(8), houseGame(7)]) {
      g.toPhase('TABLE_VOTE');
      g.s.teams.forEach((_, i) => g.banish(i, faithfulIn(g, i)[0]));
      g.until((x) => x.phase !== 'TABLE_VOTE' && x.phase !== 'TABLE_REVEAL');
      expect(g.phase).toBe('ROLE_CHECK');
      expect(stage(g)).toEqual({ type: 'roleCheck', table: 1, successors: 0 });
      expect(undoStatus(g.s).ok).toBe(false);
    }
  });

  it('a surviving successor takes the pot, and the traitor who chose them gets no detective credit for it', () => {
    const g = houseGame(7);
    const t = caught(g);
    const heir = faithfulIn(g, 0)[0];
    g.act(t, { type: 'name_successor', table: 1, target: g.pid(heir) });
    g.toPhase('QUESTION_DISCUSS', 4);
    // The one traitor is caught and one successor was announced: one left to find.
    expect(playerView(g.s, g.pid(t), g.ctx.now).jury!.maxPicks).toBe(1);
    g.act(t, { type: 'jury_picks', suspectIds: [g.pid(heir)] });
    // Keep the heir at the table and lift the pot over the target.
    g.skipTables = true;
    g.s = { ...g.s, teams: g.s.teams.map((x) => ({ ...x, pot: { num: 900, den: 1 } })) };
    g.toPhase('FINALE');
    expect(g.s.finalResults!.house!.outcome).toBe('traitors');
    expect(g.s.finalResults!.house!.winnerIds).toContain(g.pid(heir));
    expect(g.s.finalResults!.detective.scores.find((x) => x.juryPlayerId === g.pid(t))!.correct).toBe(0);
  });

  it('a playing host learns nothing: the console is redacted and the finish time does not jump at a reveal', () => {
    const g = houseGame(7);
    const t = caught(g);
    const heir = faithfulIn(g, 0)[0];
    g.act(t, { type: 'name_successor', table: 1, target: g.pid(heir) });
    g.wait(1);
    const v = hostView(g.s, g.ctx.now);
    expect(v.tables).toEqual([]);
    expect(v.players.every((p) => p.role === null && p.recruited === false)).toBe(true);
    expect(JSON.stringify(v)).not.toContain('successorOf');
    expect(JSON.stringify(v.coach)).not.toContain(heir);

    const at = (target: 'traitor' | 'faithful') => {
      const h = houseGame(7);
      h.toPhase('TABLE_VOTE');
      h.banish(0, target === 'traitor' ? traitorIn(h, 0) : faithfulIn(h, 0)[0]);
      h.toPhase('TABLE_REVEAL');
      return coach(h.s, h.ctx.now).projection!.projectedRunSeconds;
    };
    expect(at('traitor')).toBe(at('faithful'));
  });

  it('inputs folded late give the same successor as inputs applied at once', () => {
    const g = houseGame(7);
    const t = caught(g);
    const heir = faithfulIn(g, 0)[1];
    const now = g.ctx.now + 500;
    const v = validateInput(g.s, g.pid(t), { type: 'name_successor', table: 1, target: g.pid(heir) }, now);
    if (!v.ok) throw new Error(v.message);
    expect(v.input).toMatchObject({ kind: 'successor', key: 's1' });
    const later = tick(applyInputs(g.s, [v.input], now + 60_000), now + 60_000);
    expect(later.players.find((p) => p.name === heir)!.successorOf).toBe(g.pid(t));
    expect(later.tables[0].teams[0].successor!.auto).toBe(false);
    // The server tells the phone it counted, and tells a too-late choice that it did not.
    expect(inputCounted(later, v.input)).toBe(true);
    expect(inputCounted(tick(g.s, now + 60_000), v.input)).toBe(false);
  });
});

describe('answers open with the question, and the host can skip', () => {
  for (const mode of ['teams', 'house'] as const) {
    const make = () => (mode === 'house' ? houseGame() : Game.start(8));

    it(`${mode}: phones answer during the discussion, the choice can change, and the big screen shows no count`, () => {
      const g = make();
      g.toPhase('QUESTION_DISCUSS', 0);
      const [a] = g.team(0);
      expect(screenOf(g, a)).toMatchObject({ type: 'question', stage: 'discuss', canAnswer: true });
      const before = JSON.stringify(stage(g));
      g.answer(a, false);
      g.answer(a, true);
      expect(g.s.answers).toHaveLength(1);
      expect(g.s.answers[0].correct).toBe(true);
      expect(JSON.stringify(stage(g))).toBe(before);
      g.next();
      const st = stage(g);
      expect(st.type === 'question' && st.teams[0].answered).toBe(1);
    });

    it(`${mode}: the prompt appears only once everyone is in, and one tap opens the reveal`, () => {
      const g = make();
      g.toPhase('QUESTION_DISCUSS', 0);
      const all = g.s.players.map((p) => p.name);
      all.slice(0, -1).forEach((n) => g.answer(n, true));
      const hostName = all[0];
      const panel = () => playerView(g.s, g.pid(hostName), g.ctx.now).hostPanel;
      expect(hostView(g.s, g.ctx.now).everyoneIn).toBe(false);
      expect(applyHostAction(g.s, { type: 'close_answers' }, g.ctx).ok).toBe(false);
      g.answer(all[all.length - 1], false);
      expect(hostView(g.s, g.ctx.now).everyoneIn).toBe(true);
      if (mode === 'house') expect(panel()!.everyoneIn).toBe(true);
      else expect(panel()).toBeNull();
      expect(coach(g.s, g.ctx.now).next).toMatch(/Everyone is in/);
      g.host({ type: 'close_answers' });
      expect(g.phase).toBe('QUESTION_REVEAL');
      expect(g.s.questionResults[0].teams[0].living).toBe(g.team(0).length);
      expect(hostView(g.s, g.ctx.now).everyoneIn).toBe(false);
    });
  }

  it('ignored, the discussion and the last 15 seconds run to their normal end', () => {
    const g = Game.start(8);
    g.toPhase('QUESTION_DISCUSS', 0);
    const end = g.s.phase!.endsAt!;
    g.s.players.forEach((p) => g.answer(p.name, true));
    g.ctx.setNow(end - 1);
    g.s = tick(g.s, end - 1);
    expect(g.phase).toBe('QUESTION_DISCUSS');
    runOut(g);
    expect(g.phase).toBe('QUESTION_ANSWER');
    // Changing your mind in the last seconds does not cut them short either.
    g.wait(5_000);
    g.answer(g.team(0)[0], false);
    g.wait(9_000);
    expect(g.phase).toBe('QUESTION_ANSWER');
    expect(hostView(g.s, g.ctx.now).everyoneIn).toBe(true);
    g.wait(1_000);
    expect(g.phase).toBe('QUESTION_REVEAL');
    expect(g.s.phase!.enteredAt).toBe(end + 15_000);
  });

  it('the last player to answer for the first time in the answer step still ends it at once', () => {
    const g = Game.start(8);
    g.toPhase('QUESTION_DISCUSS', 0);
    const all = g.s.players.map((p) => p.name);
    all.slice(1).forEach((n) => g.answer(n, true));
    runOut(g);
    g.wait(2_000);
    g.answer(all[0], true);
    g.wait(1);
    expect(g.phase).toBe('QUESTION_REVEAL');
  });

  it('manual running: answers stay open while the discussion waits for the host', () => {
    const g = Game.start(8);
    g.host({ type: 'update_settings', patch: { autoRun: false } });
    g.toPhase('QUESTION_DISCUSS', 0);
    g.wait(60_000);
    expect(g.s.phase!.waitingForHost).toBe(true);
    g.s.players.forEach((p) => g.answer(p.name, true));
    g.host({ type: 'close_answers' });
    expect(g.phase).toBe('QUESTION_REVEAL');
  });
});

describe('the green tick', () => {
  it('always, hold and off; never on a faithful phone; gone after the reveal', () => {
    for (const make of [() => Game.start(8), () => houseGame()]) {
      for (const tickMode of ['always', 'hold', 'off'] as const) {
        const g = make();
        g.host({ type: 'update_settings', patch: { traitorTick: tickMode } });
        for (const phase of ['QUESTION_DISCUSS', 'QUESTION_ANSWER'] as const) {
          g.toPhase(phase, 0);
          for (const p of g.s.players) {
            const v = screenOf(g, p.name);
            if (p.role === 'traitor' && tickMode !== 'off') expect(v).toMatchObject({ aidCorrectIndex: g.correct(0), aidMode: tickMode });
            else expect(JSON.stringify(playerView(g.s, p.id, g.ctx.now))).not.toMatch(/correctIndex|aidCorrectIndex|aidMode/i);
          }
          expect(JSON.stringify(screenView(g.s, g.ctx.now))).not.toMatch(/correctIndex|aid/);
        }
      }
    }
    expect(applyHostAction(Game.start(8).s, { type: 'update_settings', patch: { traitorTick: 'loud' as never } }, makeCtx(1)).ok).toBe(false);
  });

  it('with the tick off and no eyes down, a successor gets the answers still to come', () => {
    const g = Game.start(8);
    g.host({ type: 'update_settings', patch: { traitorTick: 'off' } });
    g.toPhase('TABLE_VOTE');
    const t = traitorIn(g, 0);
    g.banish(0, t);
    g.toPhase('TABLE_SUCCESSOR');
    const heir = g.team(0)[0];
    g.act(t, { type: 'name_successor', table: 1, target: g.pid(heir) });
    g.toPhase('ROLE_CHECK');
    const v = screenOf(g, heir);
    if (v.type !== 'roleCheck') throw new Error(v.type);
    expect(v.check!.howToWin).toBe('You are now a traitor. Survive to the end and the pot is yours.');
    expect(v.check!.briefing!.map((q) => q.number)).toEqual([5, 6, 7, 8, 9, 10, 11]);
  });
});

describe('older games', () => {
  it('a finished game with "nobody" votes and the old settings still opens', () => {
    const { state, ctx } = rehearsal(5);
    let s = host(state, { type: 'start' }, ctx);
    let now = ctx.now;
    const rng = mulberry32(5);
    while (s.status !== 'ended') s = tick(s, (now += 1000), rng);
    const old = structuredClone(s) as GameState;
    const set = old.settings as unknown as Record<string, unknown>;
    for (const k of ['traitorTick', 'voteGraceSeconds', 'successorSeconds']) delete set[k];
    set.answerAid = false;
    set.recruitWhenAllCaught = true;
    const tt = old.tables[0].teams[0];
    tt.options = [...tt.options, 'nobody'];
    tt.mainTally = [{ target: 'nobody', votes: 4 }];
    tt.outcome = { kind: 'nobody', reason: 'most_votes' };
    delete tt.successor;
    old.votes[0].target = 'nobody';
    expect(resultsCsv(old)).toContain('nobody');
    expect(hostView(old, now).tables[0].teams[0].outcome).toEqual({ kind: 'nobody', reason: 'most_votes' });
    for (const p of old.players) expect(playerView(old, p.id, now).screen.type).toBe('ended');
  });
});

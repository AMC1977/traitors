import { describe, expect, it } from 'vitest';
import type { GameState, SplitStealChoice } from '@/lib/types';
import { applyHostAction, playerView, resultsCsv, screenView, tick } from '@/lib/engine';
import { norm } from '@/lib/engine/fraction';
import { mulberry32 } from '@/lib/engine/rng';
import { Game, host, makeCtx, rehearsal } from './engine-helpers';

/** A human game stopped at the finale card, with crafted roles and pots, then entered into FINALE. */
function craft(n: number, traitorsPerTeam: number[], pots: number[], mode: 'split_steal' | 'number' = 'split_steal', seed = 1): Game {
  const g = Game.start(n, seed);
  g.skipTables = true;
  if (mode === 'number') g.s = { ...g.s, settings: { ...g.s.settings, tieMode: 'number' } };
  g.until((x) => x.phase === 'NEXT_UP' && x.s.phase!.nextUp!.kind === 'finale');
  const s: GameState = structuredClone(g.s);
  s.teams.forEach((t, i) => {
    t.pot = norm(pots[i], 1);
    const members = s.players.filter((p) => p.teamId === t.id);
    members.forEach((p, j) => (p.role = j < traitorsPerTeam[i] ? 'traitor' : 'faithful'));
  });
  g.s = s;
  g.next();
  expect(g.phase).toBe('FINALE');
  return g;
}

const beat = (g: Game) => g.s.phase!.finaleBeats?.[g.s.phase!.beatIndex!]?.kind;

function toTalk(g: Game): void {
  g.until((x) => beat(x) === 'LEADERBOARD');
  g.next();
  expect(g.s.phase!.nextUp).toEqual({ kind: 'splitsteal' });
  g.next();
  expect(g.phase).toBe('SPLITSTEAL_TALK');
}

function traitors(g: Game, team: number): string[] {
  return g.s.players.filter((p) => p.teamId === g.s.teams[team].id && p.role === 'traitor').map((p) => p.name);
}
function faithful(g: Game, team: number): string[] {
  return g.s.players.filter((p) => p.teamId === g.s.teams[team].id && p.role === 'faithful').map((p) => p.name);
}

/** Choose (names -> choice), close CHOOSE and play out the reveal to the end of the game. */
function showdown(g: Game, picks: Record<string, SplitStealChoice>): void {
  g.next();
  expect(g.phase).toBe('SPLITSTEAL_CHOOSE');
  for (const [name, choice] of Object.entries(picks)) g.act(name, { type: 'split_steal_choice', choice });
  g.next();
  expect(g.phase).toBe('SPLITSTEAL_REVEAL');
}

function finish(g: Game): void {
  g.until((x) => x.phase === 'ENDED' || x.phase === 'TIEBREAK_QUESTION');
}

const holds = (g: Game, name: string) => g.s.finalResults!.players.find((p) => p.playerId === g.pid(name))!;
const winners = (g: Game) => g.s.finalResults!.leaderboard.filter((e) => e.winner).map((e) => e.label).sort();

describe('split or steal: two parties', () => {
  it('both split: each keeps an equal share and they share the win', () => {
    const g = craft(8, [1, 1], [100, 100]);
    toTalk(g);
    const [a] = traitors(g, 0);
    const [b] = traitors(g, 1);
    expect(g.s.splitSteal!.jackpotDisplay).toBe(200);
    showdown(g, { [a]: 'split', [b]: 'split' });
    expect(g.s.splitSteal!.outcome).toBe('all_split');
    finish(g);
    expect(holds(g, a)).toMatchObject({ display: 100, won: true });
    expect(holds(g, b)).toMatchObject({ display: 100, won: true });
    expect(g.s.finalResults!.decidedBy).toBe('split_steal');
  });

  it('one steals: the stealer takes the jackpot and wins', () => {
    const g = craft(8, [1, 1], [100, 100]);
    toTalk(g);
    const [a] = traitors(g, 0);
    const [b] = traitors(g, 1);
    showdown(g, { [a]: 'steal' }); // b does not choose: counts as split
    finish(g);
    expect(g.s.splitSteal!.outcome).toBe('one_steals');
    expect(holds(g, a)).toMatchObject({ display: 200, won: true, rank: 1 });
    expect(holds(g, b)).toMatchObject({ display: 0, won: false });
    expect(winners(g)).toEqual([a]);
  });

  it('both steal with nobody else on the board: nobody wins', () => {
    const g = craft(8, [1, 1], [100, 100]);
    toTalk(g);
    const [a] = traitors(g, 0);
    const [b] = traitors(g, 1);
    showdown(g, { [a]: 'steal', [b]: 'steal' });
    finish(g);
    expect(g.s.splitSteal!.outcome).toBe('all_steal');
    expect(winners(g)).toEqual([]);
    expect(g.phase).toBe('ENDED');
  });

  it('traitor against a clean team: the traitor steals, the team splits', () => {
    const g = craft(8, [0, 1], [100, 100]);
    toTalk(g);
    const [b] = traitors(g, 1);
    expect(g.s.splitSteal!.parties.map((p) => p.kind).sort()).toEqual(['team', 'traitor']);
    const team = faithful(g, 0);
    showdown(g, { [b]: 'steal', [team[0]]: 'split', [team[1]]: 'steal' });
    finish(g);
    expect(holds(g, b).display).toBe(200);
    for (const n of team) expect(holds(g, n)).toMatchObject({ display: 0, won: false });
  });
});

describe('split or steal: three parties', () => {
  const three = (picks: (SplitStealChoice | null)[]) => {
    const g = craft(12, [1, 1, 1], [100, 100, 100]);
    toTalk(g);
    const names = [0, 1, 2].map((i) => traitors(g, i)[0]);
    const chosen: Record<string, SplitStealChoice> = {};
    names.forEach((n, i) => {
      if (picks[i]) chosen[n] = picks[i]!;
    });
    showdown(g, chosen);
    finish(g);
    return { g, names };
  };
  it('all split', () => {
    const { g, names } = three(['split', 'split', 'split']);
    expect(g.s.splitSteal!.outcome).toBe('all_split');
    expect(winners(g)).toEqual(names.slice().sort());
    for (const n of names) expect(holds(g, n).display).toBe(100);
  });
  it('one steals', () => {
    const { g, names } = three(['split', 'steal', null]);
    expect(g.s.splitSteal!.outcome).toBe('one_steals');
    expect(holds(g, names[1]).display).toBe(300);
    expect(winners(g)).toEqual([names[1]]);
  });
  it('two steal: the splitter takes it all', () => {
    const { g, names } = three(['steal', 'steal', 'split']);
    expect(g.s.splitSteal!.outcome).toBe('splitter_takes');
    expect(holds(g, names[2]).display).toBe(300);
    expect(holds(g, names[0]).display).toBe(0);
    expect(winners(g)).toEqual([names[2]]);
  });
  it('all steal: nobody holds anything', () => {
    const { g, names } = three(['steal', 'steal', 'steal']);
    expect(g.s.splitSteal!.outcome).toBe('all_steal');
    for (const n of names) expect(holds(g, n).display).toBe(0);
    expect(winners(g)).toEqual([]);
  });
});

describe('split or steal: team decisions and the crown', () => {
  it('team majority: steal votes must be more than half of the living members; no-shows count as split', () => {
    const g = craft(8, [0, 0], [100, 100]);
    toTalk(g);
    const a = faithful(g, 0);
    const b = faithful(g, 1);
    showdown(g, {
      [a[0]]: 'steal', [a[1]]: 'steal', [a[2]]: 'steal', // 3 of 4 living: steal
      [b[0]]: 'steal', [b[1]]: 'steal', // 2 of 4 living (2 no-shows): split
    });
    const res = g.s.splitSteal!.results!;
    expect(res.find((r) => r.key === `team:${g.s.teams[0].id}`)).toMatchObject({ decision: 'steal', chose: 3, steals: 3 });
    expect(res.find((r) => r.key === `team:${g.s.teams[1].id}`)).toMatchObject({ decision: 'split', chose: 2, steals: 2 });
    finish(g);
    for (const n of a) expect(holds(g, n)).toMatchObject({ display: 200, won: true });
  });

  it('a team where nobody chooses splits; one steal and three no-shows is a split', () => {
    const g = craft(8, [0, 0], [100, 100]);
    toTalk(g);
    showdown(g, { [faithful(g, 1)[0]]: 'steal' });
    expect(g.s.splitSteal!.results!.find((r) => r.key === `team:${g.s.teams[0].id}`)).toMatchObject({ decision: 'split', chose: 0 });
    expect(g.s.splitSteal!.results!.find((r) => r.key === `team:${g.s.teams[1].id}`)).toMatchObject({ decision: 'split', chose: 1, steals: 1 });
    expect(g.s.splitSteal!.outcome).toBe('all_split');
  });

  it('all steal passes the crown to the next entry', () => {
    const g = craft(12, [1, 1, 1], [200, 200, 100]);
    toTalk(g);
    const [a] = traitors(g, 0);
    const [b] = traitors(g, 1);
    const [c] = traitors(g, 2);
    showdown(g, { [a]: 'steal', [b]: 'steal' });
    expect(g.s.splitSteal!.crownPassedTo).toEqual([c]);
    finish(g);
    expect(g.phase).toBe('ENDED');
    expect(winners(g)).toEqual([c]);
    expect(holds(g, c)).toMatchObject({ display: 100, rank: 1, won: true });
  });

  it('all steal with a tied next place goes to the number tie-break among them', () => {
    const g = craft(16, [2, 1, 1], [200, 150, 150]);
    toTalk(g);
    const [b] = traitors(g, 1);
    const [c] = traitors(g, 2);
    const [a1, a2] = traitors(g, 0);
    showdown(g, { [b]: 'steal', [c]: 'steal' });
    finish(g);
    expect(g.phase).toBe('TIEBREAK_QUESTION');
    expect(g.s.tiebreak!.parties.map((p) => p.label).sort()).toEqual([a1, a2].sort());
    g.act(a1, { type: 'tiebreak_guess', value: g.s.tiebreak!.question.answer });
    g.until((x) => x.phase === 'ENDED');
    expect(winners(g)).toEqual([a1]);
    expect(g.s.finalResults!.decidedBy).toBe('number');
  });

  it('a four-way tie uses the number tie-break', () => {
    const g = craft(16, [2, 1, 1], [200, 100, 100]);
    expect(g.s.splitSteal).toBeNull();
    expect(g.s.tiebreak!.parties).toHaveLength(4);
  });

  it("tieMode 'number' uses the number tie-break; the mode is fixed once the finale starts", () => {
    const g = craft(8, [1, 1], [100, 100], 'number');
    expect(g.s.splitSteal).toBeNull();
    expect(g.s.tiebreak!.parties).toHaveLength(2);
    const r = applyHostAction(g.s, { type: 'set_tie_mode', mode: 'split_steal' }, g.ctx);
    expect(r.ok ? null : r.error).toBe('wrong_status');
  });

  it('no tie skips it all', () => {
    const g = craft(8, [1, 1], [100, 90]);
    expect(g.s.splitSteal ?? null).toBeNull();
    expect(g.s.tiebreak ?? null).toBeNull();
    const seen = new Set<string>();
    g.until((x) => {
      seen.add(x.phase);
      return x.phase === 'ENDED';
    });
    expect([...seen]).toEqual(['FINALE', 'ENDED']);
  });
});

describe('split or steal: running', () => {
  it('pause and undo in TALK and CHOOSE; choices during a pause; the reveal starts at resume', () => {
    const g = craft(8, [0, 1], [100, 100]);
    toTalk(g);
    expect(applyHostAction(g.s, { type: 'undo' }, g.ctx).ok).toBe(true);
    g.host({ type: 'pause' });
    g.wait(60_000);
    expect(g.phase).toBe('SPLITSTEAL_TALK');
    g.host({ type: 'resume' });
    g.next();
    expect(g.phase).toBe('SPLITSTEAL_CHOOSE');
    expect(g.s.phase!.endsAt! - g.s.phase!.startedAt).toBe(15_000);
    g.host({ type: 'undo' });
    expect(g.phase).toBe('SPLITSTEAL_TALK');
    g.host({ type: 'resume' });
    g.next();
    g.host({ type: 'pause' });
    const eligible = [...faithful(g, 0), ...traitors(g, 1)];
    for (const n of eligible) g.act(n, { type: 'split_steal_choice', choice: 'split' });
    g.act(eligible[0], { type: 'split_steal_choice', choice: 'steal' }); // changeable
    expect(applyHostAction(g.s, { type: 'undo' }, g.ctx).ok).toBe(false);
    g.wait(120_000);
    expect(g.phase).toBe('SPLITSTEAL_CHOOSE');
    g.host({ type: 'resume' });
    const at = g.ctx.now;
    g.wait(1000);
    expect(g.phase).toBe('SPLITSTEAL_REVEAL');
    expect(g.s.phase!.enteredAt).toBe(at);
    expect(g.s.splitSteal!.picks.find((p) => p.playerId === g.pid(eligible[0]))!.choice).toBe('steal');
    // Only tied players may choose.
    expect(g.s.phase!.splitStealBeats!.map((b) => b.kind)).toEqual(['JACKPOT', 'CHOICE', 'CHOICE', 'OUTCOME']);
  });

  it('only tied players choose; others watch', () => {
    const g = craft(8, [0, 1], [100, 100]);
    toTalk(g);
    g.next();
    const outsider = faithful(g, 1)[0];
    expect(g.tryAct(outsider, { type: 'split_steal_choice', choice: 'steal' }).ok).toBe(false);
    expect(playerView(g.s, g.pid(outsider), g.ctx.now).screen).toMatchObject({ type: 'splitStealChoose', inParty: false, canChoose: false });
    const insider = faithful(g, 0)[0];
    g.act(insider, { type: 'split_steal_choice', choice: 'steal' });
    expect(playerView(g.s, g.pid(insider), g.ctx.now).screen).toMatchObject({ inParty: true, myChoice: 'steal' });
  });

  it('rehearsal bots complete a showdown by tick alone', () => {
    const { state, ctx } = rehearsal(12);
    let s = host(state, { type: 'set_auto_play', on: false }, ctx);
    s = host(s, { type: 'start' }, ctx);
    let now = ctx.now;
    const rng = mulberry32(3);
    const g = new Game(s, ctx);
    g.skipTables = true;
    g.toPhase('FINALE');
    s = g.s;
    now = g.ctx.now;
    expect(s.splitSteal).not.toBeNull();
    s = host(s, { type: 'set_auto_play', on: true }, makeCtx(1, now));
    while (s.status !== 'ended') s = tick(s, (now += 1000), rng);
    expect(s.splitSteal!.picks.length).toBe(s.splitSteal!.parties.flatMap((p) => p.memberIds).length);
    expect(s.splitSteal!.outcome).not.toBeNull();
    const csv = resultsCsv(s);
    expect(csv).toContain('split_steal');
  });
});

describe('split or steal: visibility', () => {
  function twin(s: GameState, viewer: string | null, flipKeys: string[]): GameState {
    const t: GameState = structuredClone(s);
    const ss = t.splitSteal!;
    // Permute individual choices within each party (same counts, same decision).
    for (const party of ss.parties) {
      const picks = ss.picks.filter((p) => party.memberIds.includes(p.playerId) && p.playerId !== viewer);
      const vals = picks.map((p) => p.choice);
      picks.forEach((p, i) => (p.choice = vals[(i + 1) % vals.length]));
    }
    // Flip whole decisions of parties whose CHOICE is not shown yet (and that the viewer is not in).
    for (const key of flipKeys) {
      const party = ss.parties.find((p) => p.key === key)!;
      if (viewer && party.memberIds.includes(viewer)) continue;
      for (const p of ss.picks) if (party.memberIds.includes(p.playerId)) p.choice = p.choice === 'steal' ? 'split' : 'steal';
      const r = ss.results?.find((x) => x.key === key);
      if (r) r.decision = r.decision === 'steal' ? 'split' : 'steal';
    }
    return t;
  }
  const same = (a: GameState, b: GameState, now: number) => {
    expect(JSON.stringify(screenView(b, now))).toBe(JSON.stringify(screenView(a, now)));
    for (const p of a.players) {
      if (p.status === 'removed') continue;
      expect(JSON.stringify(playerView(b, p.id, now))).toBe(JSON.stringify(playerView(a, p.id, now)));
    }
  };

  it('individual choices never show; a decision shows only from its CHOICE beat', () => {
    const g = craft(8, [0, 0], [100, 100]);
    toTalk(g);
    g.next();
    const a = faithful(g, 0);
    const b = faithful(g, 1);
    for (const [n, c] of [[a[0], 'steal'], [a[1], 'split'], [a[2], 'steal'], [b[0], 'split'], [b[1], 'steal']] as const) {
      g.act(n, { type: 'split_steal_choice', choice: c });
    }
    const keys = g.s.splitSteal!.parties.map((p) => p.key);
    // CHOOSE: nothing but counts.
    for (const viewer of [null, ...g.s.players.map((p) => p.id)]) {
      const t = twin(g.s, viewer, keys);
      if (viewer === null) expect(JSON.stringify(screenView(t, g.ctx.now))).toBe(JSON.stringify(screenView(g.s, g.ctx.now)));
      else expect(JSON.stringify(playerView(t, viewer, g.ctx.now))).toBe(JSON.stringify(playerView(g.s, viewer, g.ctx.now)));
    }
    g.next();
    // REVEAL, beat by beat: parties whose CHOICE beat is not reached can be flipped invisibly.
    while (g.phase === 'SPLITSTEAL_REVEAL') {
      const ph = g.s.phase!;
      const beats = ph.splitStealBeats!;
      const outcomeShown = beats[ph.beatIndex!].kind === 'OUTCOME';
      const hidden = keys.filter((k) => beats.findIndex((b) => b.kind === 'CHOICE' && b.partyKey === k) > ph.beatIndex!);
      if (!outcomeShown) {
        for (const viewer of [null, ...g.s.players.map((p) => p.id)]) {
          const t = twin(g.s, viewer, hidden);
          if (viewer === null) expect(JSON.stringify(screenView(t, g.ctx.now))).toBe(JSON.stringify(screenView(g.s, g.ctx.now)));
          else expect(JSON.stringify(playerView(t, viewer, g.ctx.now))).toBe(JSON.stringify(playerView(g.s, viewer, g.ctx.now)));
        }
      } else {
        same(g.s, twin(g.s, null, []), g.ctx.now);
      }
      g.next();
    }
  });
});

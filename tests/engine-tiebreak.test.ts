import { describe, expect, it } from 'vitest';
import type { GameState, TiebreakQuestion } from '@/lib/types';
import { applyHostAction, playerView, resultsCsv, screenView, tick } from '@/lib/engine';
import { median } from '@/lib/engine/tiebreak';
import { mulberry32 } from '@/lib/engine/rng';
import { TIEBREAK_QUESTIONS } from '@/lib/questions/tiebreak';
import { Game, host, makeCtx, publishedSession, rehearsal } from './engine-helpers';

const Q: TiebreakQuestion = { id: 'tb_test', text: 'Zebra tie-break question?', answer: 123457, unit: 'zebras', funFact: 'Zebra fact.' };

/** A human game with a fixed tie-break question. */
function game(seed = 1): Game {
  const g = Game.start(8, seed);
  g.skipTables = true;
  // Pots stay level (nobody answers) so first place ties; the catch bonus would break that.
  g.s = { ...g.s, tiebreakQuestion: { ...Q }, settings: { ...g.s.settings, tieMode: 'number', traitorCatchBonus: 0 } };
  return g;
}

function traitorOf(g: Game, team: number): string {
  return g.s.players.find((p) => p.teamId === g.s.teams[team].id && p.role === 'traitor')!.name;
}

/** The traitor of each listed team is already out, caught at round table 1 with no successor. */
function banishTraitors(g: Game, teams: number[]): void {
  const names = teams.map((t) => traitorOf(g, t));
  g.toPhase('QUESTION_DISCUSS', 4);
  g.s = {
    ...g.s,
    players: g.s.players.map((p) =>
      names.includes(p.name) ? { ...p, status: 'banished', banishedAtTable: 1, banishedAt: g.ctx.now, roleRevealedAt: g.ctx.now } : p,
    ),
  };
}

function toTiebreak(g: Game): void {
  g.toPhase('FINALE');
  g.until((x) => x.phase === 'NEXT_UP' || x.phase === 'ENDED');
}

const beatKind = (g: Game) => g.s.phase!.finaleBeats?.[g.s.phase!.beatIndex!]?.kind;

describe('tie-break', () => {
  it('median: odd and even counts', () => {
    expect(median([5, 1, 9])).toBe(5);
    expect(median([10, 40, 20, 30])).toBe(25);
    expect(median([7])).toBe(7);
    expect(median([])).toBeNull();
  });

  it('the bank has at least 10 questions, about half Christmas, with units or years and fun facts', () => {
    expect(TIEBREAK_QUESTIONS.length).toBeGreaterThanOrEqual(10);
    expect(new Set(TIEBREAK_QUESTIONS.map((q) => q.id)).size).toBe(TIEBREAK_QUESTIONS.length);
    const xmas = TIEBREAK_QUESTIONS.filter((q) => /christmas|jingle|rudolph|twelve days/i.test(q.text)).length;
    expect(xmas).toBeGreaterThanOrEqual(5);
    for (const q of TIEBREAK_QUESTIONS) {
      expect(Number.isFinite(q.answer)).toBe(true);
      expect(q.funFact).toBeTruthy();
      expect(q.text + q.funFact).not.toMatch(/—/);
    }
  });

  it('two surviving traitors tied at the top: tie-break after the leaderboard, closest wins, then winner and detective', () => {
    const g = game(1);
    const tA = traitorOf(g, 0);
    const tB = traitorOf(g, 1);
    g.toPhase('FINALE');
    expect(g.s.tiebreak!.parties.map((p) => p.label).sort()).toEqual([tA, tB].sort());
    g.until((x) => beatKind(x) === 'LEADERBOARD');
    g.next();
    expect(g.phase).toBe('NEXT_UP');
    expect(g.s.phase!.nextUp).toEqual({ kind: 'tiebreak' });
    g.next();
    expect(g.phase).toBe('TIEBREAK_QUESTION');
    expect(g.s.phase!.endsAt! - g.s.phase!.startedAt).toBe(30_000);
    // Faithful players are not in a party.
    const faithful = g.s.players.find((p) => p.role === 'faithful')!;
    expect(g.tryAct(faithful.name, { type: 'tiebreak_guess', value: 5 }).ok).toBe(false);
    expect(playerView(g.s, faithful.id, g.ctx.now).screen).toMatchObject({ type: 'tiebreakQuestion', inParty: false, canGuess: false });
    g.act(tA, { type: 'tiebreak_guess', value: 1 });
    g.act(tA, { type: 'tiebreak_guess', value: 120000 }); // changeable
    g.act(tB, { type: 'tiebreak_guess', value: 200000 });
    expect(playerView(g.s, g.pid(tA), g.ctx.now).screen).toMatchObject({ inParty: true, myGuess: 120000 });
    g.wait(10); // early exit: everyone eligible has guessed
    expect(g.phase).toBe('TIEBREAK_REVEAL');
    expect(g.s.phase!.tiebreakBeats!.map((b) => b.kind)).toEqual(['ANSWER', 'GUESS', 'GUESS', 'WINNER']);
    expect(g.s.tiebreak!.winnerKeys).toEqual([`traitor:${g.pid(tA)}`]);
    g.until((x) => x.phase === 'FINALE');
    expect(beatKind(g)).toBe('WINNER');
    const lb = screenView(g.s, g.ctx.now).stage;
    expect(lb.type === 'finale' && lb.leaderboard!.filter((e) => e.winner).map((e) => e.label)).toEqual([tA]);
    expect(g.s.finalResults!.decidedByTiebreak).toBe(true);
    g.next();
    expect(beatKind(g)).toBe('AWARDS');
    g.next();
    expect(beatKind(g)).toBe('DETECTIVE');
    g.next();
    expect(g.phase).toBe('ENDED');
    const csv = resultsCsv(g.s);
    expect(csv).toContain('Zebra tie-break question?');
    expect(csv).toContain('120000');
  });

  it('clean teams tied: each team guesses the median of its living members; members who do not submit are ignored', () => {
    const g = game(2);
    banishTraitors(g, [0, 1]);
    toTiebreak(g);
    g.next();
    expect(g.phase).toBe('TIEBREAK_QUESTION');
    const [a1, a2, a3] = g.team(0);
    const [b1, b2] = g.team(1);
    g.act(a1, { type: 'tiebreak_guess', value: 10 });
    g.act(a2, { type: 'tiebreak_guess', value: 20 });
    g.act(a3, { type: 'tiebreak_guess', value: 90 });
    g.act(b1, { type: 'tiebreak_guess', value: 30 });
    g.act(b2, { type: 'tiebreak_guess', value: 50 });
    g.next();
    const res = g.s.tiebreak!.results!;
    expect(res.find((r) => r.key === `team:${g.s.teams[0].id}`)).toMatchObject({ guess: 20, submissions: 3 });
    expect(res.find((r) => r.key === `team:${g.s.teams[1].id}`)).toMatchObject({ guess: 40, submissions: 2 });
    expect(g.s.tiebreak!.winnerKeys).toEqual([`team:${g.s.teams[1].id}`]);
    g.until((x) => x.phase === 'ENDED');
    // The banished faithful? (none here) and all of team B share the win.
    const won = g.s.finalResults!.players.filter((p) => p.won).map((p) => g.name(p.playerId));
    expect(won.sort()).toEqual(g.s.players.filter((p) => p.teamId === g.s.teams[1].id && p.role === 'faithful').map((p) => p.name).sort());
  });

  it('traitor against a clean team; a party with no guess loses', () => {
    const g = game(3);
    banishTraitors(g, [0]);
    toTiebreak(g);
    expect(g.s.tiebreak!.parties.map((p) => p.kind).sort()).toEqual(['team', 'traitor']);
    g.next();
    g.act(g.team(0)[0], { type: 'tiebreak_guess', value: -5 });
    g.next();
    expect(g.s.tiebreak!.winnerKeys).toEqual([`team:${g.s.teams[0].id}`]);
    expect(g.s.tiebreak!.results!.find((r) => r.key.startsWith('traitor'))).toMatchObject({ guess: null, distance: null });
  });

  it('an exact-distance tie goes to the party that submitted earlier', () => {
    const g = game(4);
    const tA = traitorOf(g, 0);
    const tB = traitorOf(g, 1);
    toTiebreak(g);
    g.next();
    g.ctx.setNow(g.ctx.now + 1000);
    g.act(tB, { type: 'tiebreak_guess', value: Q.answer + 100 });
    g.ctx.setNow(g.ctx.now + 1000);
    g.act(tA, { type: 'tiebreak_guess', value: Q.answer - 100 });
    g.next();
    expect(g.s.tiebreak!.winnerKeys).toEqual([`traitor:${g.pid(tB)}`]);
  });

  it('rejects non-numbers and clamps absurd values', () => {
    const g = game(5);
    const tA = traitorOf(g, 0);
    toTiebreak(g);
    g.next();
    const bad = g.tryAct(tA, { type: 'tiebreak_guess', value: Number.NaN });
    expect(bad.ok ? null : bad.error).toBe('validation');
    const inf = g.tryAct(tA, { type: 'tiebreak_guess', value: Number.POSITIVE_INFINITY });
    expect(inf.ok ? null : inf.error).toBe('validation');
    g.act(tA, { type: 'tiebreak_guess', value: 1e15 });
    expect(g.s.tiebreak!.guesses[0].value).toBe(1e12);
  });

  it('no tie: the tie-break is skipped entirely and the finale is unchanged', () => {
    const g = game(6);
    g.toPhase('QUESTION_ANSWER', 0);
    g.answer(g.team(0)[0], true);
    g.toPhase('FINALE');
    expect(g.s.tiebreak).toBeNull();
    expect(g.s.phase!.finaleBeats!.reduce((a, b) => a + b.units, 0)).toBe(16); // 15 + AWARDS
    const phases = new Set<string>();
    g.until((x) => {
      phases.add(x.phase);
      return x.phase === 'ENDED';
    });
    expect([...phases]).toEqual(['FINALE', 'ENDED']);
  });

  it('the question never appears before TIEBREAK_QUESTION, the answer never before TIEBREAK_REVEAL; never in briefings', () => {
    const ctx = makeCtx(7);
    let pub = publishedSession(8, ctx);
    pub = { ...pub, tiebreakQuestion: { ...Q } };
    for (const p of pub.players) expect(JSON.stringify(playerView(pub, p.id, ctx.now))).not.toContain('Zebra');
    const g = game(7);
    const check = () => {
      const ph = g.phase;
      const views = [screenView(g.s, g.ctx.now), ...g.s.players.map((p) => playerView(g.s, p.id, g.ctx.now))].map((v) => JSON.stringify(v));
      for (const v of views) {
        if (ph !== 'TIEBREAK_QUESTION' && ph !== 'TIEBREAK_REVEAL') expect(v).not.toContain('Zebra');
        if (ph !== 'TIEBREAK_REVEAL') expect(v).not.toContain(String(Q.answer));
      }
    };
    let steps = 0;
    while (g.phase !== 'ENDED' && steps++ < 400) {
      check();
      if (g.phase === 'TIEBREAK_QUESTION') g.act(traitorOf(g, 0), { type: 'tiebreak_guess', value: 5 });
      g.next();
    }
    expect(g.s.tiebreak!.winnerKeys).not.toBeNull();
  });

  it('views do not change when only the hidden answer or who-guessed-what changes', () => {
    const g = game(8);
    banishTraitors(g, [0, 1]);
    toTiebreak(g);
    g.next();
    const [a1, a2, a3] = g.team(0);
    g.act(a1, { type: 'tiebreak_guess', value: 10 });
    g.act(a2, { type: 'tiebreak_guess', value: 20 });
    g.act(a3, { type: 'tiebreak_guess', value: 90 });
    const twin = (s: GameState, viewer: string | null): GameState => {
      const t: GameState = structuredClone(s);
      t.tiebreak!.question.answer += 7;
      const team = t.tiebreak!.guesses.filter((x) => x.playerId !== viewer);
      const vals = team.map((x) => x.value);
      team.forEach((x, i) => (x.value = vals[(i + 1) % vals.length]));
      return t;
    };
    expect(JSON.stringify(screenView(twin(g.s, null), g.ctx.now))).toBe(JSON.stringify(screenView(g.s, g.ctx.now)));
    for (const p of g.s.players) {
      expect(JSON.stringify(playerView(twin(g.s, p.id), p.id, g.ctx.now))).toBe(JSON.stringify(playerView(g.s, p.id, g.ctx.now)));
    }
  });

  it('pause and undo during TIEBREAK_QUESTION', () => {
    const g = game(9);
    const tA = traitorOf(g, 0);
    const tB = traitorOf(g, 1);
    toTiebreak(g);
    g.next();
    expect(applyHostAction(g.s, { type: 'undo' }, g.ctx).ok).toBe(true);
    g.host({ type: 'pause' });
    g.ctx.setNow(g.ctx.now + 1000);
    g.act(tA, { type: 'tiebreak_guess', value: 1 });
    g.act(tB, { type: 'tiebreak_guess', value: 2 });
    expect(applyHostAction(g.s, { type: 'undo' }, g.ctx).ok).toBe(false);
    g.wait(120_000);
    expect(g.phase).toBe('TIEBREAK_QUESTION');
    g.host({ type: 'resume' });
    const resumedAt = g.ctx.now;
    g.wait(1000);
    expect(g.phase).toBe('TIEBREAK_REVEAL');
    expect(g.s.phase!.enteredAt).toBe(resumedAt);
  });

  it('rehearsal bots complete a tie-break by tick alone', () => {
    const { state, ctx } = rehearsal(12);
    let s = host(state, { type: 'set_auto_play', on: false }, ctx);
    s = host(s, { type: 'set_tie_mode', mode: 'number' }, ctx);
    s = host(s, { type: 'start' }, ctx);
    let now = ctx.now;
    const rng = mulberry32(3);
    const g = new Game(s, ctx);
    g.skipTables = true;
    g.toPhase('FINALE');
    s = g.s;
    now = g.ctx.now;
    expect(s.tiebreak).not.toBeNull();
    s = host(s, { type: 'set_auto_play', on: true }, makeCtx(1, now));
    const phaseOf = (x: GameState) => x.phase!.phase as string;
    while (phaseOf(s) !== 'TIEBREAK_REVEAL') s = tick(s, (now += 1000), rng);
    // Both traitors (the tied parties) guessed, so the question ended before its 30 s.
    expect(s.tiebreak!.guesses).toHaveLength(2);
    expect(s.tiebreak!.question.answer * 0.5).toBeLessThanOrEqual(Math.min(...s.tiebreak!.guesses.map((x) => x.value)) + 1);
    while (s.status !== 'ended') s = tick(s, (now += 1000), rng);
    expect(s.finalResults!.decidedByTiebreak).toBe(true);
    expect(s.finalResults!.leaderboard.filter((e) => e.winner).length).toBe(1);
  });

  it('host can set, pick and clear the question in setup only; publish draws one if none is set', () => {
    const ctx = makeCtx(10);
    let s = publishedSession(8, ctx);
    expect(s.tiebreakQuestion).not.toBeNull();
    const r = applyHostAction(s, { type: 'set_tiebreak_question', question: null }, ctx);
    expect(r.ok ? null : r.error).toBe('wrong_status');
    s = host(s, { type: 'unpublish' }, ctx);
    s = host(s, { type: 'set_tiebreak_question', question: { text: 'How many?', answer: 42, unit: 'things' } }, ctx);
    expect(s.tiebreakQuestion).toMatchObject({ text: 'How many?', answer: 42, unit: 'things' });
    s = host(s, { type: 'pick_tiebreak_question', questionId: 'tb_110' }, ctx);
    expect(s.tiebreakQuestion!.answer).toBe(1889);
    expect(applyHostAction(s, { type: 'set_tiebreak_question', question: { text: 'x', answer: Number.NaN } }, ctx).ok).toBe(false);
    s = host(s, { type: 'set_tiebreak_question', question: null }, ctx);
    expect(s.tiebreakQuestion).toBeNull();
    s = host(s, { type: 'publish' }, ctx);
    expect(TIEBREAK_QUESTIONS.map((q) => q.id)).toContain(s.tiebreakQuestion!.id);
  });
});

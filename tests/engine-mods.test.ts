import { describe, expect, it } from 'vitest';
import { screenView } from '@/lib/engine';
import { display } from '@/lib/engine/fraction';
import { Game } from './engine-helpers';

function traitorOf(g: Game, team: number): string {
  return g.s.players.find((p) => p.teamId === g.s.teams[team].id && p.role === 'traitor')!.name;
}
function faithfulOf(g: Game, team: number): string {
  return g.s.players.find((p) => p.teamId === g.s.teams[team].id && p.role === 'faithful')!.name;
}
/** Everyone on the team votes for `target` at round table 1. */
function banishAtTable1(g: Game, team: number, target: string): void {
  g.toPhase('TABLE_VOTE');
  for (const n of g.team(team)) if (n !== target) g.vote(n, target);
}

describe('MODIFICATIONS 1: catching a traitor adds 150 to the pot', () => {
  it('adds the bonus on the role reveal, shows it, and gives nothing for a faithful banishment', () => {
    const g = Game.start(8, 3);
    banishAtTable1(g, 0, traitorOf(g, 0));
    banishAtTable1(g, 1, faithfulOf(g, 1));
    g.until((s) => s.phase === 'TABLE_REVEAL');
    const before = g.s.teams.map((t) => display(t.pot));
    g.until((s) => s.phase === 'NEXT_UP');
    const after = g.s.teams.map((t) => display(t.pot));
    expect(after[0] - before[0]).toBe(150);
    expect(after[1]).toBe(before[1]);
    const rec = g.s.tables.find((t) => t.table === 1)!;
    expect(rec.teams.find((t) => t.teamId === g.s.teams[0].id)!.catchBonus).toBe(150);
  });

  it('shows the bonus on the big screen only from the ROLE beat', () => {
    const g = Game.start(8, 4);
    banishAtTable1(g, 0, traitorOf(g, 0));
    g.until((s) => s.phase === 'TABLE_REVEAL');
    let sawBefore = false;
    let sawAfter = false;
    while (g.s.phase!.phase === 'TABLE_REVEAL') {
      const st = screenView(g.s, g.ctx.now).stage;
      if (st.type === 'tableReveal') {
        const row = st.teams.find((t) => t.teamId === g.s.teams[0].id);
        if (row && row.role == null && row.catchBonus) sawBefore = true;
        if (row?.role === 'traitor' && row.catchBonus === 150) sawAfter = true;
      }
      g.next();
    }
    expect(sawBefore).toBe(false);
    expect(sawAfter).toBe(true);
  });
});

describe('MODIFICATIONS 8 and 9: awards and each player\'s record', () => {
  it('names the most correct, the lone correct answer and the most-voted innocent, shown from the AWARDS beat', async () => {
    const { playerView } = await import('@/lib/engine');
    const g = Game.start(8, 5);
    const red = g.team(0);
    const star = red.find((n) => g.s.players.find((p) => p.name === n)!.role === 'faithful')!;
    // Question 1: only `star` is right on Red (a lone correct answer); question 2: star and one more.
    g.toPhase('QUESTION_ANSWER', 0);
    for (const n of red) g.answer(n, n === star);
    g.toPhase('QUESTION_ANSWER', 1);
    for (const n of red) g.answer(n, n === star || n === red.find((x) => x !== star));
    // Round table 1: Red piles its votes on star, who is faithful.
    g.toPhase('TABLE_VOTE');
    for (const n of red) if (n !== star) g.vote(n, star);
    g.toPhase('FINALE');
    const awards = g.s.finalResults!.awards!;
    expect(awards.mostCorrect!.playerIds).toEqual([g.pid(star)]);
    expect(awards.loneCorrect!.playerIds).toEqual([g.pid(star)]);
    expect(awards.mostVotedInnocent!.playerIds).toEqual([g.pid(star)]);
    let shownBefore = false;
    let shownAt = false;
    while (g.phase === 'FINALE') {
      const st = screenView(g.s, g.ctx.now).stage;
      const kind = g.s.phase!.finaleBeats![g.s.phase!.beatIndex!].kind;
      if (st.type === 'finale' && st.awards) {
        if (kind === 'WINNER' || kind === 'LEADERBOARD') shownBefore = true;
        if (kind === 'AWARDS') shownAt = st.awards.mostCorrect!.names[0] === star;
      }
      g.next();
    }
    expect(shownBefore).toBe(false);
    expect(shownAt).toBe(true);
    const v = playerView(g.s, g.pid(star), g.ctx.now);
    expect(v.screen.type === 'ended' && v.screen.awards?.loneCorrect?.names).toEqual([star]);
    const rec = v.screen.type === 'ended' ? v.screen.myResult.record : null;
    expect(rec).toMatchObject({ answered: 2, correct: 2 });
  });

  it('a faithful player who holds nothing sees their record instead of a bare "You hold nothing"', async () => {
    const { playerView } = await import('@/lib/engine');
    const g = Game.start(8, 6);
    g.toPhase('ENDED');
    const loser = g.s.finalResults!.players.find((r) => !r.won && g.s.players.find((p) => p.id === r.playerId)!.role === 'faithful');
    if (!loser) return; // every faithful player won this seed
    const v = playerView(g.s, loser.playerId, g.ctx.now);
    const line = v.screen.type === 'ended' ? v.screen.myResult.line : '';
    expect(line).toMatch(/right|did not answer/);
    expect(line).toMatch(/vote/);
  });
});

describe('MODIFICATIONS 3: banished players keep playing', () => {
  it('a juror answers for their own score, predicts the next banishment, and a right guess counts for detective', async () => {
    const { playerView } = await import('@/lib/engine');
    const g = Game.start(8, 7);
    const red = g.team(0);
    const juror = faithfulOf(g, 0);
    banishAtTable1(g, 0, juror);
    g.toPhase('QUESTION_ANSWER', 4);
    g.act(juror, { type: 'answer', questionIndex: 4, option: g.correct(4) });
    g.toPhase('QUESTION_REVEAL', 4);
    const jv = playerView(g.s, g.pid(juror), g.ctx.now);
    expect(jv.screen.type === 'questionResult' && jv.screen.myCorrect).toBe(true);
    expect(jv.jury!.juryScore).toBe(1);
    // Round table 2: predict, then the team banishes exactly that player.
    g.toPhase('TABLE_DISCUSS');
    const target = g.team(0).find((n) => n !== juror)!;
    const pv = playerView(g.s, g.pid(juror), g.ctx.now);
    expect(pv.jury!.prediction!.table).toBe(2);
    expect(pv.jury!.prediction!.options.map((o) => o.label)).toContain('Nobody');
    expect(pv.jury!.prediction!.options.map((o) => o.label)).not.toContain(juror);
    g.act(juror, { type: 'jury_predict', table: 2, target: g.pid(target) });
    // Too early for table 3; a living player cannot predict.
    expect(g.tryAct(juror, { type: 'jury_predict', table: 3, target: 'nobody' }).ok).toBe(false);
    expect(g.tryAct(target, { type: 'jury_predict', table: 2, target: 'nobody' }).ok).toBe(false);
    g.toPhase('TABLE_VOTE');
    for (const n of g.team(0)) if (n !== target) g.vote(n, target);
    g.toPhase('FINALE');
    const score = g.s.finalResults!.detective.scores.find((x) => x.juryPlayerId === g.pid(juror))!;
    expect(score.predictionsCorrect).toBe(1);
    expect(score.correct).toBeGreaterThanOrEqual(1);
    expect(red.length).toBe(4);
  });

  it('a juror can always name at least one suspect, and a hidden traitor juror does not count themself', async () => {
    const { playerView } = await import('@/lib/engine');
    const g = Game.start(8, 8);
    const tA = traitorOf(g, 0);
    banishAtTable1(g, 0, tA);
    g.until((x) => x.phase === 'TABLE_REVEAL' && x.s.phase!.tableBeats![x.s.phase!.beatIndex!].kind === 'NAME' && x.s.phase!.tableBeats![x.s.phase!.beatIndex!].teamId === x.s.teams[0].id);
    // Banished, role not yet revealed: one other traitor is hidden from them.
    expect(playerView(g.s, g.pid(tA), g.ctx.now).jury!.maxPicks).toBe(1);
  });
});

describe('MODIFICATIONS 2: a hidden recruit once every traitor is caught', () => {
  it('recruits one living faithful player after the last reveal, tells only them on the round card, and nothing public changes', async () => {
    const { playerView } = await import('@/lib/engine');
    const g = Game.start(8, 9);
    const tA = traitorOf(g, 0);
    const tB = traitorOf(g, 1);
    g.toPhase('TABLE_VOTE');
    for (const n of g.team(0)) if (n !== tA) g.vote(n, tA);
    for (const n of g.team(1)) if (n !== tB) g.vote(n, tB);
    g.toPhase('TABLE_REVEAL');
    const screenBefore = JSON.stringify(screenView(g.s, g.ctx.now).stage);
    g.toPhase('NEXT_UP');
    const recruits = g.s.players.filter((p) => p.recruitedAt != null);
    expect(recruits).toHaveLength(1);
    const r = recruits[0];
    expect(r.role).toBe('traitor');
    expect(r.status).toBe('active');
    expect(g.s.publicTraitorCount).toBe(2);
    // The room only ever sees the two banished traitors.
    const sv = screenView(g.s, g.ctx.now);
    expect(sv.revealedRoles.map((x) => x.name).sort()).toEqual([tA, tB].sort());
    expect(JSON.stringify(sv)).not.toContain(r.id);
    expect(screenBefore).not.toContain(r.id);
    // Round card: everyone living gets a role check; only the recruit is told, with the answers to come.
    const mine = playerView(g.s, r.id, g.ctx.now).screen;
    expect(mine.type === 'nextUp' && mine.roleCheck).toMatchObject({ role: 'traitor', recruited: true });
    expect(mine.type === 'nextUp' && mine.roleCheck!.briefing!.every((q) => q.round >= 2)).toBe(true);
    const other = g.s.players.find((p) => p.status === 'active' && p.id !== r.id)!;
    const theirs = playerView(g.s, other.id, g.ctx.now).screen;
    expect(theirs.type === 'nextUp' && theirs.roleCheck).toMatchObject({ role: 'faithful', recruited: false, briefing: null });
    // At the end the recruit steals their team's pot like any surviving traitor.
    g.toPhase('FINALE');
    expect(g.s.finalResults!.teams.find((t) => t.teamId === r.teamId)!.livingTraitorIds).toEqual([r.id]);
  });

  it('does not recruit while a traitor is still at large, or when switched off', () => {
    const g = Game.start(8, 9);
    g.toPhase('TABLE_VOTE');
    const tA = traitorOf(g, 0);
    for (const n of g.team(0)) if (n !== tA) g.vote(n, tA);
    g.toPhase('NEXT_UP');
    expect(g.s.players.some((p) => p.recruitedAt != null)).toBe(false);

    const h = Game.start(8, 9);
    h.s = { ...h.s, settings: { ...h.s.settings, recruitWhenAllCaught: false } };
    h.toPhase('TABLE_VOTE');
    for (const t of [0, 1]) {
      const tr = traitorOf(h, t);
      for (const n of h.team(t)) if (n !== tr) h.vote(n, tr);
    }
    h.toPhase('NEXT_UP');
    expect(h.s.players.some((p) => p.recruitedAt != null)).toBe(false);
  });
});

describe('MODIFICATIONS 4: eyes down in a team party', () => {
  it('draws roles at start, shows no answers in briefings, and marks answers for traitors before each round', async () => {
    const { playerView, applyHostAction } = await import('@/lib/engine');
    const { createSession } = await import('@/lib/engine');
    const { fixtureQuestions, NAMES, makeCtx, host } = await import('./engine-helpers');
    const ctx = makeCtx(11);
    let s = createSession({ name: 'Eyes', questions: fixtureQuestions() }, ctx);
    s = host(s, { type: 'set_roster', names: NAMES.slice(0, 8) }, ctx);
    s = host(s, { type: 'update_settings', patch: { briefingMode: 'eyes_down' } }, ctx);
    s = host(s, { type: 'auto_fill_slots' }, ctx);
    s = host(s, { type: 'publish' }, ctx);
    expect(s.players.every((p) => p.role === null)).toBe(true);
    const b = playerView(s, s.players[0].id, ctx.now).screen;
    expect(b.type === 'briefing' && b.role).toBeNull();
    expect(b.type === 'briefing' && b.traitorBriefing).toBeNull();
    // Locked once published.
    expect(applyHostAction(s, { type: 'update_settings', patch: { briefingMode: 'advance' } }, ctx).ok).toBe(false);
    s = host(s, { type: 'open_lobby' }, ctx);
    for (const p of s.players) p.joinedAt = ctx.now;
    s = host(s, { type: 'start' }, ctx);
    expect(s.players.filter((p) => p.role === 'traitor')).toHaveLength(2);
    const g = new Game(s, ctx);
    g.toPhase('EYES_DOWN');
    expect(g.s.phase!.round).toBe(1);
    for (const p of g.s.players) {
      const v = playerView(g.s, p.id, g.ctx.now).screen;
      expect(v.type).toBe('eyesDown');
      if (v.type === 'eyesDown') expect(v.marks != null).toBe(p.role === 'traitor');
    }
    g.next();
    expect(g.phase).toBe('QUESTION_DISCUSS');
  });

  it('the rules describe eyes down instead of "they already know every answer"', async () => {
    const { renderRules, rulesNumbers, defaultRulesFor } = await import('@/lib/rules');
    const { publishedSession, makeCtx } = await import('./engine-helpers');
    const s = publishedSession(8, makeCtx(1));
    s.settings.briefingMode = 'eyes_down';
    const text = JSON.stringify(renderRules(defaultRulesFor(s), rulesNumbers(s)));
    expect(text).toContain('eyes down');
    expect(text).not.toContain('They already know every answer');
  });
});

describe('MODIFICATIONS 2: the recruit is chosen only after every reveal', () => {
  it('never recruits a player who was voted out at the same round table', () => {
    let blueFaithfulWouldHaveBeenPicked = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const g = Game.start(8, seed);
      // Round table 1: Blue banishes its traitor; Red's traitor stays.
      const tB = traitorOf(g, 1);
      g.toPhase('TABLE_VOTE');
      for (const n of g.team(1)) if (n !== tB) g.vote(n, tB);
      g.toPhase('NEXT_UP');
      expect(g.s.players.some((p) => p.recruitedAt != null)).toBe(false);
      // Round table 2: Red (revealed first) banishes the last traitor while Blue has voted out a
      // faithful player whose verdict comes after.
      const tA = traitorOf(g, 0);
      const fB = faithfulOf(g, 1);
      g.toPhase('TABLE_VOTE');
      for (const n of g.team(0)) if (n !== tA) g.vote(n, tA);
      for (const n of g.team(1)) if (n !== fB) g.vote(n, fB);
      g.toPhase('NEXT_UP');
      const recruits = g.s.players.filter((p) => p.recruitedAt != null);
      expect(recruits.length).toBeLessThanOrEqual(1);
      for (const r of recruits) {
        expect(r.status).toBe('active');
        expect(r.name).not.toBe(fB);
      }
      // Only Red caught a traitor at round table 2.
      const t2 = g.s.tables.find((t) => t.table === 2)!;
      expect(t2.teams.filter((t) => t.catchBonus).map((t) => t.teamId)).toEqual([g.s.teams[0].id]);
      if (g.s.players.find((p) => p.name === fB)!.role === 'faithful') blueFaithfulWouldHaveBeenPicked++;
    }
    expect(blueFaithfulWouldHaveBeenPicked).toBe(40);
  });
});

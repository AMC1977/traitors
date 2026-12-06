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

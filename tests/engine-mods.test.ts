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

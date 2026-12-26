import { describe, expect, it } from 'vitest';
import type { GameState } from '@/lib/types';
import { computeFinalResults } from '@/lib/engine/finale';
import { norm } from '@/lib/engine/fraction';
import { playerView, screenView } from '@/lib/engine';
import { Game } from './engine-helpers';

function craft(g: Game, roles: Record<string, 'traitor' | 'faithful'>, pots: [number, number]): GameState {
  const s: GameState = structuredClone(g.s);
  for (const p of s.players) p.role = roles[p.name] ?? 'faithful';
  s.teams[0].pot = norm(pots[0], 1);
  s.teams[1].pot = norm(pots[1], 1);
  return s;
}

describe('finale: steal, split, leaderboard', () => {
  it('a surviving traitor takes the whole pot; two surviving traitors split it', () => {
    const g = Game.start(12, 4); // 3 teams of 4; use 2-team crafted pots below via teams 0 and 1
    const a = g.team(0);
    const b = g.team(1);
    const s = craft(g, { [a[0]]: 'traitor', [b[0]]: 'traitor', [b[1]]: 'traitor' }, [800, 900]);
    s.teams[2].pot = norm(100, 1);
    const fr = computeFinalResults(s, 1);
    const tA = fr.teams.find((t) => t.teamId === s.teams[0].id)!;
    expect(tA.traitorShare).toEqual(norm(800, 1));
    const tB = fr.teams.find((t) => t.teamId === s.teams[1].id)!;
    expect(tB.traitorShare).toEqual(norm(450, 1));
    const holds = (n: string) => fr.players.find((p) => p.playerId === g.pid(n))!;
    expect(holds(a[0]).display).toBe(800);
    expect(holds(a[1]).display).toBe(0);
    expect(holds(a[1]).rank).toBeNull();
    expect(holds(b[0]).display).toBe(450);
    expect(holds(b[1]).display).toBe(450);
    expect(holds(b[2]).display).toBe(0);
    expect(fr.leaderboard[0]).toMatchObject({ kind: 'traitor', label: a[0], rank: 1, winner: true });
    // Two traitors with equal shares share a rank.
    const ranks = fr.leaderboard.filter((e) => e.kind === 'traitor' && e.display === 450).map((e) => e.rank);
    expect(ranks).toEqual([2, 2]);
    expect(fr.leaderboard.find((e) => e.kind === 'team')).toMatchObject({ display: 100, rank: 4 });
  });

  it('a banished faithful on a clean team shares the win; a banished traitor holds nothing', () => {
    const g = Game.start(8, 2);
    const a = g.team(0);
    const b = g.team(1);
    const s = craft(g, { [a[0]]: 'traitor', [b[0]]: 'traitor' }, [500, 700]);
    // b[0] (traitor) and b[1] (faithful) banished: team B is clean.
    for (const n of [b[0], b[1]]) {
      const p = s.players.find((x) => x.name === n)!;
      p.status = 'banished';
      p.roleRevealedAt = 1;
    }
    const fr = computeFinalResults(s, 1);
    const teamB = fr.leaderboard.find((e) => e.kind === 'team')!;
    expect(teamB).toMatchObject({ label: s.teams[1].name, display: 700, winner: true, rank: 1 });
    expect(teamB.kind === 'team' && teamB.memberIds).toContain(g.pid(b[1]));
    expect(teamB.kind === 'team' && teamB.memberIds).not.toContain(g.pid(b[0]));
    const res = (n: string) => fr.players.find((p) => p.playerId === g.pid(n))!;
    expect(res(b[1])).toMatchObject({ display: 700, won: true, rank: 1 });
    expect(res(b[0])).toMatchObject({ display: 0, won: false, rank: null });
    expect(res(a[0])).toMatchObject({ display: 500, rank: 2 });
  });

  it('equal points tie for the win (exact fractions)', () => {
    const g = Game.start(8, 3);
    const s = craft(g, {}, [0, 0]);
    s.teams[0].pot = norm(1000, 3);
    s.teams[1].pot = norm(2000, 6);
    const fr = computeFinalResults(s, 1);
    expect(fr.leaderboard.every((e) => e.rank === 1 && e.winner)).toBe(true);
  });

  it('best detective: most correct, ties to the earliest lock; none when nobody scores', () => {
    const g = Game.start(8, 5);
    const a = g.team(0);
    const b = g.team(1);
    const s = craft(g, { [a[0]]: 'traitor', [b[0]]: 'traitor' }, [1, 1]);
    for (const n of [a[1], b[1]]) s.players.find((x) => x.name === n)!.status = 'banished';
    s.juryPicks = [
      { juryPlayerId: g.pid(a[1]), suspectIds: [g.pid(b[0])], updatedAt: 200 },
      { juryPlayerId: g.pid(b[1]), suspectIds: [g.pid(a[0])], updatedAt: 100 },
    ];
    let fr = computeFinalResults(s, 1);
    expect(fr.detective).toMatchObject({ awarded: true, winnerId: g.pid(b[1]) });
    s.juryPicks = [{ juryPlayerId: g.pid(a[1]), suspectIds: [g.pid(b[2])], updatedAt: 5 }];
    fr = computeFinalResults(s, 1);
    expect(fr.detective.awarded).toBe(false);
  });

  it('a full game to ENDED: finale beats reveal surviving traitors, then the leaderboard', () => {
    const g = Game.start(8, 6);
    g.skipTables = true;
    g.toPhase('FINALE');
    expect(g.s.phase!.finaleBeats!.map((b) => b.units).reduce((x, y) => x + y, 0)).toBe(16); // 15 + AWARDS
    const traitors = g.s.players.filter((p) => p.role === 'traitor');
    expect(traitors.every((p) => p.roleRevealedAt == null)).toBe(true);
    const scr = screenView(g.s, g.ctx.now);
    expect(scr.stage.type === 'finale' && scr.stage.leaderboard).toBeNull();
    g.until((x) => x.s.phase!.finaleBeats![x.s.phase!.beatIndex!].kind === 'LEADERBOARD');
    expect(g.s.players.filter((p) => p.role === 'traitor').every((p) => p.roleRevealedAt != null)).toBe(true);
    const pv = playerView(g.s, g.s.players[0].id, g.ctx.now);
    expect(pv.screen.type === 'finale' && pv.screen.myResult).not.toBeNull();
    g.toPhase('ENDED');
    expect(g.s.status).toBe('ended');
    expect(g.s.endedAt).not.toBeNull();
  });
});

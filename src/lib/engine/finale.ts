import type {
  DetectiveResult,
  FinalResults,
  GameState,
  LeaderboardEntry,
  Ms,
  PlayerFinalResult,
  TeamFinale,
} from '@/lib/types';
import { NOBODY } from '@/lib/types';
import { cmp, display, div, ZERO } from './fraction';
import { playerById } from './util';
import { computeAwards } from './awards';

export function computeDetective(s: GameState): DetectiveResult {
  const jurors = s.players.filter((p) => p.status === 'banished');
  // Removed traitors are never revealed, so a pick of one never counts. Nor does a banished
  // traitor's pick of the successor they named themself.
  const traitors = new Map(s.players.filter((p) => p.role === 'traitor' && p.status !== 'removed').map((p) => [p.id, p] as const));
  const scores = jurors.map((j) => {
    const pick = s.juryPicks.find((x) => x.juryPlayerId === j.id);
    const ids = pick?.suspectIds ?? [];
    const predictions = predictionsRight(s, j.id);
    return {
      juryPlayerId: j.id,
      correct: ids.filter((id) => traitors.has(id) && traitors.get(id)!.successorOf !== j.id).length + predictions,
      picks: ids.length,
      lockedAt: pick ? pick.updatedAt : null,
      predictionsCorrect: predictions,
    };
  });
  const max = scores.reduce((m, x) => Math.max(m, x.correct), 0);
  if (scores.length === 0 || max === 0) return { awarded: false, winnerId: null, scores };
  const best = scores
    .filter((x) => x.correct === max)
    .sort((a, b) => (a.lockedAt ?? Infinity) - (b.lockedAt ?? Infinity))[0];
  return { awarded: true, winnerId: best.juryPlayerId, scores };
}

/** Banishment predictions that came true (MODIFICATIONS 3): the named player, or nobody, at that table. */
export function predictionsRight(s: GameState, jurorId: string): number {
  let n = 0;
  for (const p of s.juryPredictions ?? []) {
    if (p.juryPlayerId !== jurorId) continue;
    const rec = s.tables.find((t) => t.table === p.table);
    if (!rec || rec.teams.some((tt) => tt.voting && tt.outcome == null)) continue;
    const banished = rec.teams.flatMap((tt) => (tt.outcome?.kind === 'banish' ? [tt.outcome.playerId] : []));
    if (p.target === NOBODY ? banished.length === 0 : banished.includes(p.target)) n += 1;
  }
  return n;
}

/** Steal, leaderboard and detective (TECH_SPEC 5.7), computed at FINALE entry. */
export function computeFinalResults(s: GameState, at: Ms): FinalResults {
  const teams: TeamFinale[] = s.teams.map((t) => {
    const living = s.players.filter((p) => p.teamId === t.id && p.status === 'active' && p.role === 'traitor');
    return {
      teamId: t.id,
      livingTraitorIds: living.map((p) => p.id),
      pot: { ...t.pot },
      traitorShare: living.length === 0 ? null : div(t.pot, living.length),
    };
  });

  const entries: LeaderboardEntry[] = [];
  for (const tf of teams) {
    const team = s.teams.find((t) => t.id === tf.teamId)!;
    if (tf.traitorShare == null) {
      const memberIds = s.players
        .filter(
          (p) =>
            p.teamId === team.id &&
            (p.status === 'active' || (p.status === 'banished' && p.role !== 'traitor')),
        )
        .map((p) => p.id);
      entries.push({
        kind: 'team',
        teamId: team.id,
        label: team.name,
        colour: team.colour,
        points: { ...tf.pot },
        display: display(tf.pot),
        rank: 0,
        winner: false,
        memberIds,
      });
    } else {
      for (const id of tf.livingTraitorIds) {
        const p = playerById(s, id)!;
        entries.push({
          kind: 'traitor',
          playerId: id,
          teamId: team.id,
          label: p.name,
          colour: team.colour,
          points: { ...tf.traitorShare },
          display: display(tf.traitorShare),
          rank: 0,
          winner: false,
        });
      }
    }
  }
  entries.sort((a, b) => {
    const c = cmp(b.points, a.points);
    if (c !== 0) return c;
    if (a.kind !== b.kind) return a.kind === 'team' ? -1 : 1;
    return a.label < b.label ? -1 : a.label > b.label ? 1 : 0;
  });
  for (const e of entries) {
    e.rank = 1 + entries.filter((x) => cmp(x.points, e.points) > 0).length;
    e.winner = e.rank === 1;
  }

  const players: PlayerFinalResult[] = s.players.map((p) => {
    const teamEntry = entries.find((e) => e.kind === 'team' && e.memberIds.includes(p.id));
    const traitorEntry = entries.find((e) => e.kind === 'traitor' && e.playerId === p.id);
    const e = teamEntry ?? traitorEntry;
    if (!e) return { playerId: p.id, holds: { ...ZERO }, display: 0, rank: null, won: false };
    return { playerId: p.id, holds: { ...e.points }, display: e.display, rank: e.rank, won: e.winner };
  });

  return { computedAt: at, awards: computeAwards(s), teams, leaderboard: entries, detective: computeDetective(s), players };
}

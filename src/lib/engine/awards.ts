/**
 * MODIFICATIONS 8 and 9: individual awards at the end of the game, and each player's own
 * record. Computed from the answers and votes, which are public once the game is over.
 */
import type { Award, Awards, GameState, PlayerRecord, PublicAward, PublicAwards } from '@/lib/types';

function top(scores: Map<string, number>): Award | null {
  let max = 0;
  for (const v of scores.values()) max = Math.max(max, v);
  if (max <= 0) return null;
  return { playerIds: [...scores].filter(([, v]) => v === max).map(([id]) => id), value: max };
}

/** Players who played the game (not removed, not watchers). */
function players(s: GameState) {
  return s.players.filter((p) => p.status === 'active' || p.status === 'banished');
}

export function computeAwards(s: GameState): Awards {
  const ids = new Set(players(s).map((p) => p.id));
  const correct = new Map<string, number>();
  const lone = new Map<string, number>();
  const voted = new Map<string, number>();
  for (const a of s.answers) {
    if (!ids.has(a.playerId) || a.jury || !a.correct) continue;
    correct.set(a.playerId, (correct.get(a.playerId) ?? 0) + 1);
  }
  for (const r of s.questionResults) {
    for (const t of r.teams) {
      if (t.correct !== 1 || t.living < 2) continue;
      const who = s.answers.find(
        (a) => a.questionIndex === r.questionIndex && a.correct && !a.jury && s.players.find((p) => p.id === a.playerId)?.teamId === t.teamId,
      );
      if (who && ids.has(who.playerId)) lone.set(who.playerId, (lone.get(who.playerId) ?? 0) + 1);
    }
  }
  const faithful = new Set(players(s).filter((p) => p.role === 'faithful').map((p) => p.id));
  for (const v of s.votes) {
    if (!v.byGame && faithful.has(v.target)) voted.set(v.target, (voted.get(v.target) ?? 0) + 1);
  }
  return { mostCorrect: top(correct), loneCorrect: top(lone), mostVotedInnocent: top(voted) };
}

export function publicAwards(s: GameState, awards: Awards | null | undefined): PublicAwards | null {
  if (!awards) return null;
  const pub = (a: Award | null): PublicAward | null =>
    a ? { names: a.playerIds.map((id) => s.players.find((p) => p.id === id)?.name ?? '').filter(Boolean), value: a.value } : null;
  return { mostCorrect: pub(awards.mostCorrect), loneCorrect: pub(awards.loneCorrect), mostVotedInnocent: pub(awards.mostVotedInnocent) };
}

/** A player's own record. "Voted for a traitor" counts only traitors whose role is public. */
export function playerRecord(s: GameState, playerId: string): PlayerRecord {
  const mine = s.answers.filter((a) => a.playerId === playerId);
  const living = mine.filter((a) => !a.jury);
  const votes = s.votes.filter((v) => v.playerId === playerId && !v.byGame);
  const publicTraitors = new Set(s.players.filter((p) => p.role === 'traitor' && p.roleRevealedAt != null).map((p) => p.id));
  return {
    answered: living.length,
    correct: living.filter((a) => a.correct).length,
    juryCorrect: mine.filter((a) => a.jury && a.correct).length,
    votesCast: votes.length,
    votedForTraitor: votes.some((v) => publicTraitors.has(v.target)),
  };
}

/** One sentence for the end screen, e.g. "You got 6 of 9 right and voted for a traitor." */
export function recordLine(r: PlayerRecord): string {
  const parts: string[] = [];
  parts.push(r.answered > 0 ? `You got ${r.correct} of ${r.answered} right` : 'You did not answer any questions');
  if (r.juryCorrect > 0) parts.push(`${r.juryCorrect} more on the jury`);
  let voteBit: string;
  if (r.votesCast === 0) voteBit = 'never voted';
  else if (r.votedForTraitor) voteBit = r.votesCast === 1 ? 'your one vote went to a traitor' : 'you voted for a traitor';
  else voteBit = r.votesCast === 1 ? 'your one vote missed the traitors' : 'none of your votes found a traitor';
  return `${parts.join(', ')}, and ${voteBit}.`;
}

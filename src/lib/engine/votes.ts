import type { GameState, TableNo, TableRecord, TallyEntry, TeamTable, VoteStage, VoteTarget } from '@/lib/types';
import { NOBODY } from '@/lib/types';
import type { Actor, Ms, PhaseState, Player } from '@/lib/types';
import { addLog, floorReason, livingMembers, voteFloor } from './util';
import { draw } from './rng';

export function tableRecord(s: GameState, t: TableNo): TableRecord | undefined {
  return s.tables.find((r) => r.table === t);
}

export function teamTable(s: GameState, t: TableNo, teamId: string): TeamTable | undefined {
  return tableRecord(s, t)?.teams.find((x) => x.teamId === teamId);
}

/** Build (or rebuild) the table record when the last question of a round closes. */
export function buildTableRecord(s: GameState, t: TableNo): TableRecord {
  const teams: TeamTable[] = s.teams.map((team) => {
    const eligible = livingMembers(s, team.id).length >= voteFloor(s);
    return {
      teamId: team.id,
      eligible,
      voting: t === 3 ? false : eligible,
      skipReason: eligible ? null : floorReason(s),
      finalChoice: null,
      finalBanishCount: null,
      finalLiving: null,
      options: [],
      mainTally: null,
      revoteOptions: null,
      revoteTally: null,
      outcome: null,
    };
  });
  const rec: TableRecord = { table: t, held: teams.some((x) => x.eligible), teams };
  s.tables = s.tables.filter((r) => r.table !== t).concat([rec]);
  return rec;
}

/** Set main-vote options for every voting team: its living members. Nobody can vote for "nobody". */
export function setVoteOptions(s: GameState, t: TableNo): void {
  const rec = tableRecord(s, t);
  if (!rec) return;
  for (const tt of rec.teams) {
    if (!tt.voting) continue;
    if (dropBelowFloor(s, tt)) continue;
    tt.options = livingMembers(s, tt.teamId).map((p) => p.id);
  }
}

/** Options offered to one voter in the given stage (never themself). */
export function offeredOptions(tt: TeamTable, stage: VoteStage, voterId: string): VoteTarget[] {
  const base = stage === 'main' ? tt.options : tt.revoteOptions ?? [];
  return base.filter((o) => o !== voterId && o !== NOBODY);
}

export function isRevoting(tt: TeamTable): boolean {
  return tt.voting && tt.revoteOptions != null;
}

/** Which vote is open (including its grace period), or null. */
export function openStage(ph: PhaseState | null): VoteStage | null {
  if (!ph) return null;
  if (ph.phase === 'TABLE_VOTE') return 'main';
  if (ph.phase === 'TABLE_REVOTE') return 'revote';
  return ph.phase === 'VOTE_GRACE' ? ph.voteStage ?? 'main' : null;
}

/** Everyone who must vote now: living members of the voting (or tied) teams with someone to vote for. */
export function requiredVoters(s: GameState, t: TableNo, stage: VoteStage): Player[] {
  const rec = tableRecord(s, t);
  if (!rec) return [];
  return s.players.filter((p) => {
    if (p.status !== 'active') return false;
    const tt = rec.teams.find((x) => x.teamId === p.teamId);
    return !!tt && tt.voting && (stage === 'main' || isRevoting(tt)) && offeredOptions(tt, stage, p.id).length > 0;
  });
}

export function missingVoters(s: GameState, t: TableNo, stage: VoteStage): Player[] {
  return requiredVoters(s, t, stage).filter((p) => !s.votes.some((v) => v.playerId === p.id && v.table === t && v.stage === stage));
}

/** The grace period is over: the game casts a random valid vote for everyone still missing. */
export function castMissingVotes(s: GameState, t: TableNo, stage: VoteStage, at: Ms, actor: Actor): void {
  for (const p of missingVoters(s, t, stage)) {
    const options = offeredOptions(teamTable(s, t, p.teamId)!, stage, p.id);
    const target = draw(`${s.botSeed}:gamevote:${t}:${stage}:${p.id}`, options);
    s.votes.push({ playerId: p.id, table: t, stage, target, at, byGame: true });
    addLog(s, at, 'game_vote', actor, { playerId: p.id, table: t, stage, target });
  }
}

/** A player left during a vote: votes for them are void, so those voters choose again. */
export function dropFromVotes(s: GameState, playerId: string): void {
  for (const rec of s.tables) {
    for (const tt of rec.teams) {
      if (tt.mainTally == null) {
        tt.options = tt.options.filter((o) => o !== playerId);
        s.votes = s.votes.filter((v) => !(v.table === rec.table && v.stage === 'main' && v.target === playerId));
      } else if (tt.revoteOptions != null && tt.revoteTally == null) {
        tt.revoteOptions = tt.revoteOptions.filter((o) => o !== playerId);
        s.votes = s.votes.filter((v) => !(v.table === rec.table && v.stage === 'revote' && v.target === playerId));
      }
    }
  }
}

/**
 * One entry per option. Voting is compulsory, so the counts add up to the living voters. (Games
 * saved before that rule could offer NOBODY, which then also took the missing votes.)
 */
export function tally(s: GameState, t: TableNo, stage: VoteStage, tt: TeamTable): TallyEntry[] {
  const living = livingMembers(s, tt.teamId);
  const livingIds = new Set(living.map((p) => p.id));
  // Options whose player is no longer living (removed mid-vote) drop out; votes for them
  // count like a non-vote (NOBODY when it is an option, else abstain).
  const options = (stage === 'main' ? tt.options : tt.revoteOptions ?? []).filter((o) => o === NOBODY || livingIds.has(o));
  const counts = new Map<VoteTarget, number>(options.map((o) => [o, 0] as const));
  for (const p of living) {
    const v = s.votes.find((x) => x.playerId === p.id && x.table === t && x.stage === stage);
    if (v && counts.has(v.target)) counts.set(v.target, (counts.get(v.target) ?? 0) + 1);
    else if (counts.has(NOBODY)) counts.set(NOBODY, (counts.get(NOBODY) ?? 0) + 1);
  }
  return options.map((o) => ({ target: o, votes: counts.get(o) ?? 0 }));
}

/** The two-living floor, rechecked whenever a vote opens or closes: such a team stops voting. */
function dropBelowFloor(s: GameState, tt: TeamTable): boolean {
  if (livingMembers(s, tt.teamId).length >= voteFloor(s)) return false;
  tt.voting = false;
  tt.skipReason = floorReason(s);
  tt.revoteOptions = null;
  tt.outcome = null;
  return true;
}

/** Nobody is ever banished with zero votes. */
function outcomeFor(top: VoteTarget, entries: TallyEntry[], reason: 'most_votes' | 'tie_after_revote'): TeamTable['outcome'] {
  const votes = entries.find((e) => e.target === top)?.votes ?? 0;
  if (top === NOBODY || votes === 0) return { kind: 'nobody', reason };
  return { kind: 'banish', playerId: top };
}

function tops(entries: TallyEntry[]): VoteTarget[] {
  if (entries.length === 0) return [NOBODY];
  const max = Math.max(...entries.map((e) => e.votes));
  return entries.filter((e) => e.votes === max).map((e) => e.target);
}

/** Resolve the main vote for every voting team. Returns true if any team tied. */
export function resolveMain(s: GameState, t: TableNo): boolean {
  const rec = tableRecord(s, t);
  if (!rec) return false;
  let anyTie = false;
  for (const tt of rec.teams) {
    if (!tt.voting) continue;
    const entries = tally(s, t, 'main', tt);
    tt.mainTally = entries;
    if (dropBelowFloor(s, tt)) continue;
    const top = tops(entries);
    if (top.length === 1) {
      tt.outcome = outcomeFor(top[0], entries, 'most_votes');
      tt.revoteOptions = null;
    } else {
      tt.revoteOptions = top;
      tt.outcome = null;
      anyTie = true;
    }
  }
  return anyTie;
}

export function resolveRevote(s: GameState, t: TableNo): void {
  const rec = tableRecord(s, t);
  if (!rec) return;
  for (const tt of rec.teams) {
    if (!isRevoting(tt) || tt.outcome != null) continue;
    const entries = tally(s, t, 'revote', tt);
    tt.revoteTally = entries;
    if (dropBelowFloor(s, tt)) continue;
    const top = tops(entries);
    if (top.length === 1) {
      tt.outcome = outcomeFor(top[0], entries, 'most_votes');
    } else {
      // Tied twice: a random draw between the tied players only.
      const tied = top.filter((o) => o !== NOBODY);
      tt.outcome = tied.length
        ? { kind: 'banish', playerId: draw(`${s.botSeed}:tiedraw:${t}:${tt.teamId}`, tied), byDraw: true }
        : { kind: 'nobody', reason: 'tie_after_revote' };
    }
  }
}

/** Close FINAL_DECISION: a team banishes iff banish choices * 2 > living. */
export function resolveFinalDecisions(s: GameState): void {
  const rec = tableRecord(s, 3);
  if (!rec) return;
  for (const tt of rec.teams) {
    if (!tt.eligible) continue;
    const living = livingMembers(s, tt.teamId);
    if (living.length < voteFloor(s)) {
      tt.voting = false;
      tt.skipReason = floorReason(s);
      tt.finalChoice = null;
      continue;
    }
    const ids = new Set(living.map((p) => p.id));
    const banish = s.finalDecisions.filter((d) => ids.has(d.playerId) && d.choice === 'banish').length;
    tt.finalBanishCount = banish;
    tt.finalLiving = living.length;
    tt.finalChoice = banish * 2 > living.length ? 'banish' : 'end';
    tt.voting = tt.finalChoice === 'banish';
    tt.skipReason = tt.voting ? null : 'chose_end';
  }
}

/** Voting teams that took part in the reveal, in team order. */
export function votingTeams(s: GameState, t: TableNo): TeamTable[] {
  const rec = tableRecord(s, t);
  if (!rec) return [];
  return s.teams.map((team) => rec.teams.find((x) => x.teamId === team.id)).filter((x): x is TeamTable => !!x && x.voting);
}

/** The final tally shown in reveals: the revote tally if a revote happened, else the main one. */
export function shownTally(tt: TeamTable): TallyEntry[] {
  return tt.revoteTally ?? tt.mainTally ?? [];
}

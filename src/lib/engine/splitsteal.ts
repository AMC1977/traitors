import type {
  FinalResults,
  GameState,
  LeaderboardEntry,
  Settings,
  SplitStealBeat,
  SplitStealChoice,
  SplitStealOutcome,
  SplitStealPartyResult,
  SplitStealState,
} from '@/lib/types';
import { add, cmp, display, div, ZERO } from './fraction';
import { applyTiebreakWinners, buildTiebreak, buildTiebreakFor, partyKey, resolveTiebreak } from './tiebreak';
import { computeFinalResults } from './finale';

export const DEFAULT_TALK_SECONDS = 75;
export const DEFAULT_CHOOSE_SECONDS = 15;

export function tieMode(settings: Settings): 'split_steal' | 'number' {
  return settings.tieMode ?? 'split_steal';
}
export function talkSeconds(settings: Settings): number {
  return settings.splitStealTalkSeconds ?? DEFAULT_TALK_SECONDS;
}
export function chooseSeconds(settings: Settings): number {
  return settings.splitStealChooseSeconds ?? DEFAULT_CHOOSE_SECONDS;
}

/** The showdown when 2-3 parties tie for first and the mode is split_steal, else null. */
export function buildSplitSteal(s: GameState, fr: FinalResults): SplitStealState | null {
  const tied = fr.leaderboard.filter((e) => e.rank === 1);
  if (tied.length < 2 || tied.length > 3 || tieMode(s.settings) !== 'split_steal') return null;
  const jackpot = tied.reduce((acc, e) => add(acc, e.points), { ...ZERO });
  return {
    parties: tied.map((e) => ({
      key: partyKey(e),
      kind: e.kind,
      teamId: e.teamId,
      playerId: e.kind === 'traitor' ? e.playerId : null,
      label: e.label,
      colour: e.colour,
      memberIds:
        e.kind === 'traitor'
          ? [e.playerId]
          : s.players.filter((p) => p.teamId === e.teamId && p.status === 'active').map((p) => p.id),
      points: { ...e.points },
      display: e.display,
    })),
    jackpot,
    jackpotDisplay: display(jackpot),
    picks: [],
    results: null,
    outcome: null,
    winnerKeys: null,
    crownPassedTo: null,
  };
}

export function splitStealPending(s: GameState): boolean {
  return s.splitSteal != null && s.splitSteal.results == null;
}

export function eligibleChoosers(s: GameState): string[] {
  const ss = s.splitSteal;
  if (!ss) return [];
  const active = new Set(s.players.filter((p) => p.status === 'active').map((p) => p.id));
  return ss.parties.flatMap((p) => p.memberIds).filter((id) => active.has(id));
}

export function splitStealPartyOf(ss: SplitStealState, playerId: string) {
  return ss.parties.find((p) => p.memberIds.includes(playerId)) ?? null;
}

export function buildSplitStealBeats(ss: SplitStealState): SplitStealBeat[] {
  return [
    { kind: 'JACKPOT', partyKey: null },
    ...ss.parties.map((p) => ({ kind: 'CHOICE' as const, partyKey: p.key })),
    { kind: 'OUTCOME', partyKey: null },
  ];
}

function entryKey(e: LeaderboardEntry): string {
  return partyKey(e);
}

function rerank(fr: FinalResults): void {
  fr.leaderboard.sort((a, b) => {
    const c = cmp(b.points, a.points);
    if (c !== 0) return c;
    if (a.kind !== b.kind) return a.kind === 'team' ? -1 : 1;
    return a.label < b.label ? -1 : a.label > b.label ? 1 : 0;
  });
  for (const e of fr.leaderboard) {
    e.display = display(e.points);
    e.rank = 1 + fr.leaderboard.filter((x) => cmp(x.points, e.points) > 0).length;
  }
}

function syncPlayers(fr: FinalResults): void {
  for (const pr of fr.players) {
    const e = fr.leaderboard.find((x) => (x.kind === 'team' ? x.memberIds.includes(pr.playerId) : x.playerId === pr.playerId));
    if (!e) continue;
    pr.holds = { ...e.points };
    pr.display = e.display;
    pr.rank = e.rank;
    pr.won = e.winner;
  }
}

/**
 * Close SPLITSTEAL_CHOOSE: each party's decision, the payouts, and the new
 * standings. On all_steal with a tied next place, sets up the number tie-break.
 */
export function resolveSplitSteal(s: GameState): void {
  const ss = s.splitSteal;
  const fr = s.finalResults;
  if (!ss || !fr) return;
  const active = new Set(s.players.filter((p) => p.status === 'active').map((p) => p.id));
  if (ss.parties.length <= 1) {
    // Everyone else left: the remaining party wins outright with what it holds.
    const party = ss.parties[0];
    ss.results = party
      ? [{ key: party.key, decision: 'split', chose: 0, steals: 0, payout: { ...party.points }, payoutDisplay: party.display }]
      : [];
    ss.outcome = 'all_split';
    ss.winnerKeys = party ? [party.key] : [];
    ss.crownPassedTo = null;
    for (const e of fr.leaderboard) e.winner = ss.winnerKeys.includes(entryKey(e));
    fr.decidedBy = 'split_steal';
    syncPlayers(fr);
    return;
  }
  const decisions = ss.parties.map((party) => {
    const picks = ss.picks.filter((p) => party.memberIds.includes(p.playerId) && active.has(p.playerId));
    const steals = picks.filter((p) => p.choice === 'steal').length;
    // No-shows count as split: steal only if steal votes are more than half of the party's living members.
    const living = party.memberIds.filter((id) => active.has(id)).length;
    const decision: SplitStealChoice = steals * 2 > living ? 'steal' : 'split';
    return { key: party.key, decision, chose: picks.length, steals };
  });
  const stealers = decisions.filter((d) => d.decision === 'steal');
  const splitters = decisions.filter((d) => d.decision === 'split');
  let outcome: SplitStealOutcome;
  const payout = new Map<string, typeof ss.jackpot>();
  if (stealers.length === 0) {
    outcome = 'all_split';
    for (const p of ss.parties) payout.set(p.key, { ...p.points });
  } else if (stealers.length === 1) {
    outcome = 'one_steals';
    for (const p of ss.parties) payout.set(p.key, p.key === stealers[0].key ? { ...ss.jackpot } : { ...ZERO });
  } else if (splitters.length > 0) {
    outcome = 'splitter_takes';
    const share = div(ss.jackpot, splitters.length);
    for (const p of ss.parties) payout.set(p.key, splitters.some((x) => x.key === p.key) ? { ...share } : { ...ZERO });
  } else {
    outcome = 'all_steal';
    for (const p of ss.parties) payout.set(p.key, { ...ZERO });
  }
  const results: SplitStealPartyResult[] = decisions.map((d) => ({
    ...d,
    payout: payout.get(d.key)!,
    payoutDisplay: display(payout.get(d.key)!),
  }));
  ss.results = results;
  ss.outcome = outcome;

  // Apply payouts to the standings.
  const partyKeys = new Set(ss.parties.map((p) => p.key));
  for (const e of fr.leaderboard) if (partyKeys.has(entryKey(e))) e.points = { ...payout.get(entryKey(e))! };
  rerank(fr);
  let winnerKeys: string[];
  if (outcome === 'all_split') winnerKeys = [...partyKeys];
  else if (outcome === 'one_steals') winnerKeys = [stealers[0].key];
  else if (outcome === 'splitter_takes') winnerKeys = splitters.map((x) => x.key);
  else {
    // The crown passes to the highest entry that was not in the showdown.
    const rest = fr.leaderboard.filter((e) => !partyKeys.has(entryKey(e)));
    if (rest.length === 0) winnerKeys = [];
    else {
      const top = rest.filter((e) => cmp(e.points, rest[0].points) === 0);
      ss.crownPassedTo = top.map((e) => e.label);
      if (top.length === 1) winnerKeys = [entryKey(top[0])];
      else {
        // Keep a tie-break already under way for the same entries (recomputed after a leaver).
        const keys = top.map(entryKey).sort().join();
        const same = s.tiebreak && s.tiebreak.parties.map((p) => p.key).sort().join() === keys;
        if (!same) s.tiebreak = buildTiebreakFor(s, top, [], [...partyKeys]);
        winnerKeys = [];
      }
    }
  }
  for (const e of fr.leaderboard) e.winner = winnerKeys.includes(entryKey(e));
  ss.winnerKeys = s.tiebreak && s.tiebreak.winnerKeys == null ? null : winnerKeys;
  fr.decidedBy = 'split_steal';
  syncPlayers(fr);
}

/** Re-apply a showdown's stored payouts and winners to freshly computed standings. */
function reapplyShowdown(s: GameState): void {
  const ss = s.splitSteal;
  const fr = s.finalResults;
  if (!ss || !fr || !ss.results) return;
  for (const e of fr.leaderboard) {
    const r = ss.results.find((x) => x.key === entryKey(e));
    if (r) e.points = { ...r.payout };
  }
  rerank(fr);
  const winners = ss.winnerKeys ?? [];
  for (const e of fr.leaderboard) e.winner = winners.includes(entryKey(e));
  fr.decidedBy = 'split_steal';
  syncPlayers(fr);
}

function partyFromEntry(s: GameState, e: LeaderboardEntry): SplitStealState['parties'][number] {
  return {
    key: entryKey(e),
    kind: e.kind,
    teamId: e.teamId,
    playerId: e.kind === 'traitor' ? e.playerId : null,
    label: e.label,
    colour: e.colour,
    memberIds:
      e.kind === 'traitor'
        ? [e.playerId]
        : s.players.filter((p) => p.teamId === e.teamId && p.status === 'active').map((p) => p.id),
    points: { ...e.points },
    display: e.display,
  };
}

/** The tied group at the top of `entries` (already sorted best first). */
function topGroup(entries: LeaderboardEntry[]): LeaderboardEntry[] {
  if (entries.length === 0) return [];
  return entries.filter((e) => cmp(e.points, entries[0].points) === 0);
}

/**
 * A player left after the finale began. The standings are recomputed (a removed traitor holds
 * nothing and their team's pot goes back to its clean members, who can then be in the tie).
 * - A pending showdown or tie-break recomputes its tie set from the new standings (keeping
 *   choices and guesses of players still in it); a lone remaining party wins outright.
 * - A decided result stands unless a winner was removed: payouts and winners are re-applied
 *   to the new standings; if a winner left, the decision is made again without them.
 */
export function recomputeAfterLeaver(s: GameState): void {
  const old = s.finalResults;
  if (!old) return;
  const fr = computeFinalResults(s, old.computedAt);
  s.finalResults = fr;
  const keysIn = new Set(fr.leaderboard.map(entryKey));
  const ph = s.phase;
  const ss = s.splitSteal;
  if (ss) {
    if (ss.results == null) {
      const tied = fr.leaderboard.filter((e) => e.rank === 1);
      ss.parties = tied.map((e) => {
        const existing = ss.parties.find((p) => p.key === entryKey(e));
        const fresh = partyFromEntry(s, e);
        return existing ? { ...existing, points: fresh.points, display: fresh.display, memberIds: fresh.memberIds } : fresh;
      });
      ss.jackpot = ss.parties.reduce((acc, p) => add(acc, p.points), { ...ZERO });
      ss.jackpotDisplay = display(ss.jackpot);
      if (ss.parties.length <= 1) resolveSplitSteal(s);
    } else if ((ss.winnerKeys ?? []).some((k) => !keysIn.has(k))) {
      ss.parties = ss.parties.filter((p) => keysIn.has(p.key));
      ss.jackpot = ss.parties.reduce((acc, p) => add(acc, p.points), { ...ZERO });
      ss.jackpotDisplay = display(ss.jackpot);
      resolveSplitSteal(s);
    } else {
      reapplyShowdown(s);
    }
  }
  const tb = s.tiebreak;
  if (tb) {
    if (tb.winnerKeys == null) {
      const excluded = new Set(tb.history?.excludedKeys ?? []);
      const top = topGroup(s.finalResults!.leaderboard.filter((e) => !excluded.has(entryKey(e))));
      const members = new Set<string>();
      tb.parties = top.map((e) => {
        const fresh = partyFromEntry(s, e);
        const out = {
          key: fresh.key,
          kind: fresh.kind,
          teamId: fresh.teamId,
          playerId: fresh.playerId,
          label: fresh.label,
          colour: fresh.colour,
          memberIds: fresh.memberIds,
        };
        out.memberIds.forEach((id) => members.add(id));
        return out;
      });
      tb.guesses = tb.guesses.filter((g) => members.has(g.playerId));
      if (tb.parties.length <= 1) {
        tb.winnerKeys = tb.parties.map((p) => p.key);
        tb.next = null;
        applyTiebreakWinners(s);
      }
    } else if (tb.winnerKeys.some((k) => !keysIn.has(k))) {
      tb.parties = tb.parties.filter((p) => keysIn.has(p.key));
      resolveTiebreak(s);
    } else {
      applyTiebreakWinners(s);
    }
  }
  // No tie existed yet but the leaver created one before the leaderboard was passed: set it up now.
  if (!s.splitSteal && !s.tiebreak && ph?.phase === 'FINALE' && ph.finaleBeats) {
    const lb = ph.finaleBeats.findIndex((b) => b.kind === 'LEADERBOARD');
    if (ph.beatIndex != null && ph.beatIndex <= lb) {
      s.splitSteal = buildSplitSteal(s, s.finalResults!);
      if (!s.splitSteal) s.tiebreak = buildTiebreak(s, s.finalResults!);
    }
  }
}

/**
 * The only gateways through which player and screen views read hidden data.
 * TECH_SPEC section 8: views/screen.ts and coach/sayThis.ts never import
 * ownRole, briefingQuestions or aidIndex.
 */
import type {
  AnswerSpread,
  BriefingQuestion,
  GameState,
  HistoryItem,
  Ms,
  OptionIndex,
  PhaseTimer,
  Player,
  PublicLeaderboardEntry,
  PublicDetective,
  PublicTeam,
  RevealedRole,
  PublicHouseResult,
  Role,
  RoundNo,
} from '@/lib/types';
import { display } from '../fraction';
import { successorsNamed } from '../successor';

/** The viewer's own role. */
export function ownRole(state: GameState, playerId: string): Role | null {
  const p = state.players.find((x) => x.id === playerId);
  return p ? p.role : null;
}

/** A player's role iff it has been revealed to the room. */
export function publicRole(player: Player): Role | null {
  return player.roleRevealedAt != null ? player.role : null;
}

/** All play questions with the correct option (traitor briefing, replacement briefing). */
export function briefingQuestions(state: GameState): BriefingQuestion[] {
  return (state.playQuestions ?? []).map((q) => ({
    number: q.index + 1,
    round: q.round,
    value: q.value,
    text: q.text,
    options: [q.options[0], q.options[1], q.options[2], q.options[3]],
    correctIndex: q.correctIndex,
  }));
}

/** A recruited traitor's answers: the questions from `round` onwards (MODIFICATIONS 2). */
export function remainingBriefing(state: GameState, round: number): BriefingQuestion[] {
  return briefingQuestions(state).filter((q) => q.round >= round);
}

/** Correct index of question i only once it is public (reveal entered, or game ended). */
export function revealedCorrectIndex(state: GameState, i: number): OptionIndex | null {
  const pq = state.playQuestions?.[i];
  if (!pq) return null;
  const ph = state.phase;
  const revealed =
    state.status === 'ended' ||
    state.questionResults.some((r) => r.questionIndex === i) ||
    (ph != null && ph.phase === 'QUESTION_REVEAL' && ph.questionIndex === i) ||
    (ph != null && ph.questionIndex != null && i < ph.questionIndex);
  return revealed ? pq.correctIndex : null;
}

/** Green tick: the current correct option for a living traitor (successors included), unless the tick is off. */
export function aidIndex(state: GameState, playerId: string): OptionIndex | undefined {
  const ph = state.phase;
  if ((state.settings.traitorTick ?? 'always') === 'off' || state.status !== 'in_game' || !ph) return undefined;
  if (ph.phase !== 'QUESTION_DISCUSS' && ph.phase !== 'QUESTION_ANSWER') return undefined;
  const p = state.players.find((x) => x.id === playerId);
  if (!p || p.status !== 'active' || p.role !== 'traitor') return undefined;
  return state.playQuestions?.[ph.questionIndex!]?.correctIndex;
}

/**
 * House eyes down: the correct option of each of the coming round's questions, for an ACTIVE
 * TRAITOR during EYES_DOWN only (TECH_SPEC 17.5). undefined for everyone else.
 */
export function eyesDownMarks(state: GameState, playerId: string): OptionIndex[] | undefined {
  const ph = state.phase;
  const eyesDown = state.settings.mode === 'house' || state.settings.briefingMode === 'eyes_down';
  if (!eyesDown || state.status !== 'in_game' || !ph || ph.phase !== 'EYES_DOWN') return undefined;
  const p = state.players.find((x) => x.id === playerId);
  if (!p || p.status !== 'active' || p.role !== 'traitor') return undefined;
  return (state.playQuestions ?? []).filter((q) => q.round === (ph.round ?? 1)).map((q) => q.correctIndex);
}

// ---------------------------------------------------------------------------
// Public helpers (no hidden data)
// ---------------------------------------------------------------------------

export function timerOf(state: GameState): PhaseTimer | null {
  const ph = state.phase;
  if (!ph) return null;
  return {
    startedAt: ph.startedAt,
    endsAt: ph.endsAt,
    durationMs: ph.durationMs,
    paused: ph.pausedAt != null,
    remainingMsAtPause: ph.pausedAt != null && ph.endsAt != null ? Math.max(0, ph.endsAt - ph.pausedAt) : null,
    waitingForHost: ph.waitingForHost,
  };
}

export function publicTeams(state: GameState): PublicTeam[] {
  return state.teams.map((t) => {
    const members = state.players.filter((p) => p.teamId === t.id);
    return {
      id: t.id,
      name: t.name,
      colour: t.colour,
      potDisplay: display(t.pot),
      living: members.filter((p) => p.status === 'active').length,
      startingSize: t.startingSize ?? members.filter((p) => p.status !== 'removed' && p.status !== 'watcher').length,
    };
  });
}

export function revealedRoles(state: GameState): RevealedRole[] {
  const out: { at: number; idx: number; r: RevealedRole }[] = [];
  state.players.forEach((p, idx) => {
    const role = publicRole(p);
    if (role == null || p.status === 'removed') return;
    out.push({
      at: p.roleRevealedAt!,
      idx,
      r: {
        playerId: p.id,
        name: p.name,
        teamId: p.teamId,
        role,
        table: p.status === 'banished' ? p.banishedAtTable : null,
      },
    });
  });
  return out.sort((a, b) => a.at - b.at || a.idx - b.idx).map((x) => x.r);
}

/** Revealed traitors subtracted from the public count (plus each successor named, which is announced), and the viewer themself if a hidden traitor. Never below 1. */
export function publicMaxPicks(state: GameState, viewerId: string | null = null): number {
  const revealed = state.players.filter((p) => publicRole(p) === 'traitor').length;
  let n = (state.publicTraitorCount ?? 0) + successorsNamed(state) - revealed;
  if (viewerId && ownRole(state, viewerId) === 'traitor' && publicRole(state.players.find((p) => p.id === viewerId)!) == null) n -= 1;
  return Math.max(1, n);
}

export function teamHistory(state: GameState, teamId: string): HistoryItem[] {
  return state.questionResults
    .slice()
    .sort((a, b) => a.questionIndex - b.questionIndex)
    .map((r) => {
      const t = r.teams.find((x) => x.teamId === teamId);
      return {
        number: r.questionIndex + 1,
        correct: t?.correct ?? 0,
        living: t?.living ?? 0,
        spread: t?.spread ? publicSpread(t.spread) : null,
        correctIndex: revealedCorrectIndex(state, r.questionIndex),
      };
    });
}

export function publicLeaderboard(state: GameState): PublicLeaderboardEntry[] {
  const fr = state.finalResults;
  if (!fr) return [];
  return fr.leaderboard.map((e) => ({
    kind: e.kind,
    label: e.label,
    teamId: e.teamId,
    colour: e.colour,
    display: e.display,
    rank: e.rank,
    winner: e.winner,
    memberNames:
      e.kind === 'team'
        ? e.memberIds.map((id) => state.players.find((p) => p.id === id)?.name ?? '').filter((n) => n !== '')
        : [],
  }));
}

export function publicDetective(state: GameState): PublicDetective {
  const d = state.finalResults?.detective;
  if (!d || !d.awarded || !d.winnerId) return { awarded: false, winnerName: null, correct: null };
  const w = d.scores.find((x) => x.juryPlayerId === d.winnerId);
  return {
    awarded: true,
    winnerName: state.players.find((p) => p.id === d.winnerId)?.name ?? null,
    correct: w ? w.correct : null,
  };
}

/** Index of the first beat matching, or -1. */
export function beatIndexOf<T extends { kind: string; teamId: string | null }>(
  beats: T[] | null,
  kind: string,
  teamId: string | null,
): number {
  if (!beats) return -1;
  return beats.findIndex((b) => b.kind === kind && b.teamId === teamId);
}

/** True when the current beat index has reached the given beat. */
export function reached(current: number | null, idx: number): boolean {
  return idx >= 0 && current != null && current >= idx;
}

export function nowRemaining(timer: PhaseTimer | null, now: Ms): number | null {
  if (!timer || timer.endsAt == null) return null;
  if (timer.paused) return timer.remainingMsAtPause;
  if (timer.waitingForHost) return 0;
  return Math.max(0, timer.endsAt - now);
}

/** Copy of an answer spread (counts only). */
export function publicSpread(sp: AnswerSpread): AnswerSpread {
  return { A: sp.A, B: sp.B, C: sp.C, D: sp.D, none: sp.none };
}

/** Public tie-break party rows for the reveal: guesses only from each party's GUESS beat. */
export function tiebreakRevealParties(state: GameState) {
  const tb = state.tiebreak;
  const ph = state.phase;
  if (!tb || !ph) return [];
  const beats = ph.tiebreakBeats ?? [];
  const bi = ph.beatIndex ?? 0;
  return tb.parties.map((p) => {
    const shown = reached(bi, beats.findIndex((b) => b.kind === 'GUESS' && b.partyKey === p.key));
    const r = tb.results?.find((x) => x.key === p.key);
    return {
      key: p.key,
      kind: p.kind,
      label: p.label,
      colour: p.colour,
      shown,
      guess: shown && r ? r.guess : null,
      distance: shown && r ? r.distance : null,
    };
  });
}

/** Winning party labels from the tie-break WINNER beat, else null. */
export function tiebreakWinnerLabels(state: GameState): string[] | null {
  const tb = state.tiebreak;
  const ph = state.phase;
  if (!tb || !ph || !tb.winnerKeys) return null;
  const beats = ph.tiebreakBeats ?? [];
  if (!reached(ph.beatIndex, beats.findIndex((b) => b.kind === 'WINNER'))) return null;
  const fromParties = tb.parties.filter((p) => tb.winnerKeys!.includes(p.key)).map((p) => p.label);
  // A crown pass names an entry outside the tie.
  return fromParties.length || !tb.crownPassedTo || tb.next ? fromParties : tb.crownPassedTo.slice();
}

/** Nobody guessed: who the crown passed to (from the WINNER beat), else null. */
export function tiebreakCrownPassedTo(state: GameState): string[] | null {
  const tb = state.tiebreak;
  const ph = state.phase;
  if (!tb || !ph || !tb.crownPassedTo) return null;
  const beats = ph.tiebreakBeats ?? [];
  if (!reached(ph.beatIndex, beats.findIndex((b) => b.kind === 'WINNER'))) return null;
  return tb.crownPassedTo.slice();
}

/** Split-or-steal party rows for talk/choose: points and locked-in counts only. */
export function splitStealPartyRows(state: GameState) {
  const ss = state.splitSteal;
  if (!ss) return [];
  const active = new Set(state.players.filter((p) => p.status === 'active').map((p) => p.id));
  return ss.parties.map((p) => {
    const eligible = p.memberIds.filter((id) => active.has(id));
    return {
      key: p.key,
      kind: p.kind,
      label: p.label,
      colour: p.colour,
      display: p.display,
      chosen: eligible.filter((id) => ss.picks.some((x) => x.playerId === id)).length,
      eligible: eligible.length,
    };
  });
}

function splitStealBeatReached(state: GameState, kind: string, partyKey: string | null): boolean {
  const ph = state.phase;
  if (!ph || ph.phase !== 'SPLITSTEAL_REVEAL') return state.splitSteal?.results != null && ph?.phase !== 'SPLITSTEAL_CHOOSE' && ph?.phase !== 'SPLITSTEAL_TALK';
  const beats = ph.splitStealBeats ?? [];
  return reached(ph.beatIndex, beats.findIndex((b) => b.kind === kind && b.partyKey === partyKey));
}

/** Reveal rows: a party's decision from its CHOICE beat, payouts from OUTCOME. */
export function splitStealRevealRows(state: GameState) {
  const ss = state.splitSteal;
  if (!ss) return [];
  const outcomeShown = splitStealBeatReached(state, 'OUTCOME', null);
  return ss.parties.map((p) => {
    const shown = splitStealBeatReached(state, 'CHOICE', p.key);
    const r = ss.results?.find((x) => x.key === p.key);
    return {
      key: p.key,
      kind: p.kind,
      label: p.label,
      colour: p.colour,
      shown,
      decision: shown && r ? r.decision : null,
      payoutDisplay: outcomeShown && r ? r.payoutDisplay : null,
    };
  });
}

export function splitStealOutcomeShown(state: GameState): boolean {
  return state.splitSteal?.results != null && splitStealBeatReached(state, 'OUTCOME', null);
}

/** Winners after the showdown, from OUTCOME; null while a number tie-break must still decide. */
export function splitStealWinnerLabels(state: GameState): string[] | null {
  const ss = state.splitSteal;
  if (!ss || !splitStealOutcomeShown(state) || ss.winnerKeys == null) return null;
  return (state.finalResults?.leaderboard ?? []).filter((e) => e.winner).map((e) => e.label);
}

// ---------------------------------------------------------------------------
// House party (public data only)
// ---------------------------------------------------------------------------

export function isHouseState(state: GameState): boolean {
  return state.settings.mode === 'house';
}

/** Header/bar data: party name and the pot against the target. */
export function houseHeader(state: GameState): { partyName: string; potDisplay: number; potTarget: number } | null {
  if (!isHouseState(state)) return null;
  const team = state.teams[0];
  return { partyName: state.name, potDisplay: team ? display(team.pot) : 0, potTarget: state.settings.potTarget ?? 550 };
}

/** The coming round's questions during EYES_DOWN (no answers): what every active phone lists. */
export function eyesDownQuestions(state: GameState): { round: RoundNo; value: number; questions: { number: number; text: string; options: [string, string, string, string] }[] } | null {
  const ph = state.phase;
  if (!ph || ph.phase !== 'EYES_DOWN') return null;
  const round = (ph.round ?? 1) as RoundNo;
  const qs = (state.playQuestions ?? []).filter((q) => q.round === round);
  return {
    round,
    value: qs[0]?.value ?? state.settings.baseQuestionValue,
    questions: qs.map((q) => ({ number: q.index + 1, text: q.text, options: [q.options[0], q.options[1], q.options[2], q.options[3]] })),
  };
}

/** House result once the game has ENDED (every non-removed role is public then). */
export function publicHouseResult(state: GameState): PublicHouseResult | null {
  const h = state.finalResults?.house;
  if (!h || state.status !== 'ended') return null;
  return {
    target: h.target,
    potDisplay: h.potDisplay,
    reached: h.reached,
    outcome: h.outcome,
    winnerNames: h.winnerIds.map((id) => state.players.find((p) => p.id === id)?.name ?? '').filter(Boolean),
    roles: state.players
      .filter((p) => p.status !== 'removed' && p.status !== 'watcher' && p.role != null)
      .map((p) => ({ name: p.name, role: p.role as Role, status: p.status })),
  };
}

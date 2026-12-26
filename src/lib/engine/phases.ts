import type {
  Actor,
  FinaleBeat,
  GameState,
  Ms,
  NextUpTarget,
  Phase,
  PhaseState,
  RoundNo,
  Settings,
  TableBeat,
  TableNo,
  UndoSnapshot,
  VoteStage,
} from '@/lib/types';
import { OPTION_LETTERS, SLOT_ROUNDS } from '@/lib/types';
import type { AnswerSpread } from '@/lib/types';
import { buildTiebreak, buildTiebreakBeats, resolveTiebreak, tiebreakBeatSeconds, tiebreakSeconds } from './tiebreak';
import { buildSplitSteal, buildSplitStealBeats, chooseSeconds, resolveSplitSteal, splitStealPending, talkSeconds } from './splitsteal';
import { ROUND_END, ROUND_FIRST_Q, ROUND_QUESTION_COUNT } from './defaults';
import { computeFinalResults } from './finale';
import { buildHouseFinaleBeats, computeHouseResults } from './house';
import { add, norm } from './fraction';
import {
  buildTableRecord,
  resolveFinalDecisions,
  resolveMain,
  resolveRevote,
  setVoteOptions,
  castMissingVotes,
  missingVoters,
  tableRecord,
  votingTeams,
} from './votes';
import { addLog, bail, clone, isHouse, livingMembers, maxPicks, playerById, teamById, usesEyesDown } from './util';
import { openSuccessors, resolveSuccessors } from './successor';

export interface StepTarget {
  phase: Phase;
  /** FINALE only: resume at this beat after a tie-break (results are kept). */
  resumeBeat?: number;
  questionIndex?: number | null;
  table?: TableNo | null;
  nextUp?: NextUpTarget | null;
  /** EYES_DOWN only. */
  round?: RoundNo | null;
  /** VOTE_GRACE only. */
  voteStage?: VoteStage;
}

export const BEAT_PHASES: Phase[] = ['TABLE_REVEAL', 'FINALE', 'FINAL_DECISION_REVEAL', 'TIEBREAK_REVEAL', 'SPLITSTEAL_REVEAL'];
export const INPUT_PHASES: Phase[] = [
  'ROLES',
  'QUESTION_ANSWER',
  'TABLE_VOTE',
  'TABLE_REVOTE',
  'VOTE_GRACE',
  'TABLE_SUCCESSOR',
  'FINAL_DECISION',
  'TIEBREAK_QUESTION',
  'SPLITSTEAL_CHOOSE',
];

export function isBeatStep(phase: Phase): boolean {
  return BEAT_PHASES.includes(phase);
}

/** Nominal duration in ms of a phase step (first beat for beat phases), from the given settings. */
/** Gap between showing a team's vote totals and showing who is banished. */
export const VOTES_TO_VERDICT_MS = 2000;

export function phaseDurationMs(
  settings: Settings,
  phase: Phase,
  table: TableNo | null,
  beatUnits = 1,
  questionIndex: number | null = null,
): number | null {
  const s = settings;
  switch (phase) {
    case 'LOBBY':
    case 'ENDED':
      return null;
    case 'BRIEFING':
      return s.briefingSeconds * 1000;
    case 'ROLES':
      return s.rolesSeconds * 1000;
    case 'NEXT_UP':
      return s.nextUpSeconds * 1000;
    case 'EYES_DOWN':
      return (s.eyesDownSeconds ?? 45) * 1000;
    case 'QUESTION_DISCUSS':
      if (questionIndex != null && SLOT_ROUNDS[questionIndex] === 3) return (s.round3DiscussSeconds ?? s.discussSeconds) * 1000;
      return s.discussSeconds * 1000;
    case 'QUESTION_ANSWER':
      return s.answerSeconds * 1000;
    case 'QUESTION_REVEAL':
      return s.revealSeconds * 1000;
    case 'TABLE_DISCUSS':
      return (table === 3 ? s.finalDiscussSeconds : s.tableDiscussSeconds) * 1000;
    case 'TABLE_VOTE':
      return s.voteSeconds * 1000;
    case 'TABLE_REVOTE':
      return s.revoteSeconds * 1000;
    case 'VOTE_GRACE':
      return (s.voteGraceSeconds ?? 20) * 1000;
    case 'TABLE_SUCCESSOR':
      return (s.successorSeconds ?? 20) * 1000;
    case 'ROLE_CHECK':
      return (s.roleCheckSeconds ?? 15) * 1000;
    case 'FINAL_DECISION':
      return s.finalDecisionSeconds * 1000;
    case 'FINAL_DECISION_REVEAL':
      return s.manualReveals ? null : 2 * s.revealBeatSeconds * 1000;
    case 'TABLE_REVEAL':
      return s.manualReveals ? null : s.revealBeatSeconds * 1000;
    case 'FINALE':
      return s.manualReveals ? null : beatUnits * s.finaleBeatSeconds * 1000;
    case 'TIEBREAK_QUESTION':
      return tiebreakSeconds(s) * 1000;
    case 'TIEBREAK_REVEAL':
    case 'SPLITSTEAL_REVEAL':
      return s.manualReveals ? null : tiebreakBeatSeconds(s) * 1000;
    case 'SPLITSTEAL_TALK':
      return talkSeconds(s) * 1000;
    case 'SPLITSTEAL_CHOOSE':
      return chooseSeconds(s) * 1000;
  }
}

export function roundOfQuestion(i: number): RoundNo {
  return SLOT_ROUNDS[i];
}

export function nextUpLabel(s: GameState, target: NextUpTarget): string {
  if (target.kind === 'round') {
    const n = ROUND_QUESTION_COUNT[target.round];
    const v = target.round === 3 ? s.settings.baseQuestionValue * s.settings.round3Multiplier : s.settings.baseQuestionValue;
    return `Round ${target.round}: ${n} questions at ${v} points`;
  }
  if (target.kind === 'table') return target.table === 3 ? 'The final vote' : `Round table ${target.table}`;
  if (target.kind === 'tiebreak' || target.kind === 'splitsteal') return 'We have a tie!';
  return 'The finale';
}

// ---------------------------------------------------------------------------
// Undo snapshot

/** Answers for questions before fromQ and votes for tables before fromT are final at this point. */
export function undoCutoffs(s: Pick<GameState, 'phase' | 'questionResults' | 'tables'>): { fromQ: number; fromT: number } {
  const ph = s.phase;
  return {
    fromQ: ph?.questionIndex ?? s.questionResults.length,
    fromT: ph?.table ?? s.tables.length + 1,
  };
}
// ---------------------------------------------------------------------------

export function makeUndo(s: GameState, at: Ms): UndoSnapshot | null {
  const ph = s.phase;
  if (!ph) return null;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { log, undo, joinRequests, coachDismissed, ...rest } = s;
  let remainingMs = 0;
  if (ph.endsAt != null) remainingMs = Math.max(0, ph.endsAt - (ph.pausedAt ?? at));
  // Keep the snapshot small: the question pool and play questions are locked in game, and answers
  // and votes for earlier questions and tables can no longer change. Undo restores those from the
  // live state (see undoCutoffs).
  const { fromQ, fromT } = undoCutoffs(rest);
  const snap = clone({
    ...rest,
    questionPool: [],
    playQuestions: null,
    answers: rest.answers.filter((a) => a.questionIndex >= fromQ),
    votes: rest.votes.filter((v) => v.table >= fromT),
  });
  return { takenAt: at, phaseSeq: ph.seq, remainingMs, state: snap };
}

// ---------------------------------------------------------------------------
// Entering phases and beats
// ---------------------------------------------------------------------------

function buildTableBeats(s: GameState, t: TableNo): TableBeat[] {
  const beats: TableBeat[] = [{ kind: 'INTRO', teamId: null }];
  for (const tt of votingTeams(s, t)) {
    beats.push({ kind: 'VOTES', teamId: tt.teamId }, { kind: 'NAME', teamId: tt.teamId });
    if (tt.outcome?.kind === 'banish') beats.push({ kind: 'PAUSE', teamId: tt.teamId }, { kind: 'ROLE', teamId: tt.teamId });
  }
  return beats;
}

function buildFinaleBeats(s: GameState): FinaleBeat[] {
  if (isHouse(s)) return buildHouseFinaleBeats(s);
  const beats: FinaleBeat[] = [{ kind: 'INTRO', teamId: null, units: 2 }];
  for (const t of s.teams) {
    beats.push(
      { kind: 'ASK', teamId: t.id, units: 1 },
      { kind: 'PAUSE', teamId: t.id, units: 1 },
      { kind: 'VERDICT', teamId: t.id, units: 1 },
      { kind: 'POT', teamId: t.id, units: 1 },
    );
  }
  beats.push(
    { kind: 'LEADERBOARD', teamId: null, units: 3 },
    { kind: 'WINNER', teamId: null, units: 1 },
    { kind: 'AWARDS', teamId: null, units: 1 },
    { kind: 'DETECTIVE', teamId: null, units: 1 },
  );
  return beats;
}

function scoreQuestion(s: GameState, i: number, at: Ms): void {
  const pq = s.playQuestions?.[i];
  if (!pq) return;
  const teams = s.teams.map((team) => {
    const living = livingMembers(s, team.id);
    let correct = 0;
    let answered = 0;
    const spread: AnswerSpread = { A: 0, B: 0, C: 0, D: 0, none: 0 };
    for (const p of living) {
      const a = s.answers.find((x) => x.playerId === p.id && x.questionIndex === i);
      if (a) {
        answered++;
        spread[OPTION_LETTERS[a.option]] += 1;
        if (a.option === pq.correctIndex) correct++;
      } else {
        spread.none += 1;
      }
    }
    const size = team.startingSize ?? living.length;
    const gained = size > 0 ? norm(pq.value * correct, size) : { num: 0, den: 1 };
    const potBefore = { ...team.pot };
    team.pot = add(team.pot, gained);
    return { teamId: team.id, correct, living: living.length, answered, gained, potBefore, potAfter: { ...team.pot }, spread };
  });
  s.questionResults = s.questionResults.filter((r) => r.questionIndex !== i).concat([{ questionIndex: i, closedAt: at, teams }]);
}

function applyBeatEffects(s: GameState, at: Ms, actor: Actor): void {
  const ph = s.phase!;
  if (ph.phase === 'TABLE_REVEAL' && ph.tableBeats && ph.beatIndex != null) {
    const beat = ph.tableBeats[ph.beatIndex];
    const tt = beat.teamId ? tableRecord(s, ph.table!)?.teams.find((x) => x.teamId === beat.teamId) : undefined;
    if (!tt || tt.outcome?.kind !== 'banish') return;
    const p = playerById(s, tt.outcome.playerId);
    if (!p) return;
    if (beat.kind === 'NAME' && p.status === 'active') {
      p.status = 'banished';
      p.banishedAt = at;
      p.banishedAtTable = ph.table;
      for (const j of s.juryPicks) j.suspectIds = j.suspectIds.filter((id) => id !== p.id);
      addLog(s, at, 'banish', actor, { playerId: p.id, table: ph.table });
    } else if (beat.kind === 'ROLE' && p.status === 'banished' && p.roleRevealedAt == null) {
      p.roleRevealedAt = at;
      // MODIFICATIONS 1: catching a traitor adds a bonus to the team's pot, shown with the role.
      const bonus = isHouse(s) ? 0 : s.settings.traitorCatchBonus ?? 0;
      if (p.role === 'traitor' && bonus > 0) {
        const team = teamById(s, tt.teamId);
        if (team) {
          team.pot = add(team.pot, { num: bonus, den: 1 });
          tt.catchBonus = bonus;
          addLog(s, at, 'catch_bonus', actor, { teamId: team.id, points: bonus });
        }
      }
      if (p.role === 'traitor') {
        for (const j of s.juryPicks) {
          const limit = maxPicks(s, j.juryPlayerId);
          if (j.suspectIds.length > limit) j.suspectIds = j.suspectIds.slice(0, limit);
        }
      }
      addLog(s, at, 'role_reveal', actor, { playerId: p.id });
    }
  } else if (ph.phase === 'FINALE' && ph.finaleBeats && ph.beatIndex != null) {
    const beat = ph.finaleBeats[ph.beatIndex];
    if (beat.kind === 'PLAYER_ROLE' && beat.playerId) {
      const p = playerById(s, beat.playerId);
      if (p && p.status === 'active' && p.roleRevealedAt == null) p.roleRevealedAt = at;
    }
    if (beat.kind === 'VERDICT' && beat.teamId) {
      const tf = s.finalResults?.teams.find((x) => x.teamId === beat.teamId);
      for (const id of tf?.livingTraitorIds ?? []) {
        const p = playerById(s, id);
        if (p && p.roleRevealedAt == null) p.roleRevealedAt = at;
      }
    }
  }
}

function setStepTimer(s: GameState, durationMs: number | null, at: Ms): void {
  const ph = s.phase!;
  ph.startedAt = at;
  ph.durationMs = durationMs;
  ph.endsAt = durationMs == null ? null : at + durationMs;
  ph.pausedAt = null;
  ph.waitingForHost = false;
}

/** Gives the current step (or beat) a fresh timer of its normal length, starting at `at`. */
export function restartStepTimer(s: GameState, at: Ms): void {
  const ph = s.phase!;
  let units = 1;
  if (ph.phase === 'FINALE' && ph.finaleBeats && ph.beatIndex != null) units = ph.finaleBeats[ph.beatIndex].units;
  const votesBeat = ph.phase === 'TABLE_REVEAL' && ph.beatIndex != null && ph.tableBeats?.[ph.beatIndex]?.kind === 'VOTES';
  setStepTimer(s, votesBeat ? VOTES_TO_VERDICT_MS : stepDuration(s, units), at);
}

/** The normal length of the current step (or beat) under the current settings. */
function stepDuration(s: GameState, units = 1): number | null {
  const ph = s.phase!;
  return phaseDurationMs(s.settings, ph.phase, ph.table, units, ph.questionIndex);
}

export function enterBeat(s: GameState, index: number, at: Ms, actor: Actor): void {
  const ph = s.phase!;
  ph.beatIndex = index;
  let units = 1;
  if (ph.phase === 'FINALE' && ph.finaleBeats) units = ph.finaleBeats[index].units;
  // The verdict always follows the vote totals after a short fixed beat, even
  // with manual reveals, so the host never has to press for it.
  const votesBeat = ph.phase === 'TABLE_REVEAL' && ph.tableBeats?.[index]?.kind === 'VOTES';
  setStepTimer(s, votesBeat ? VOTES_TO_VERDICT_MS : stepDuration(s, units), at);
  s.rev += 1;
  applyBeatEffects(s, at, actor);
  addLog(s, at, 'beat', actor, {
    kind:
      ph.tableBeats?.[index]?.kind ??
      ph.finaleBeats?.[index]?.kind ??
      ph.tiebreakBeats?.[index]?.kind ??
      ph.splitStealBeats?.[index]?.kind ??
      null,
    index,
  });
}

export function enterPhase(s: GameState, target: StepTarget, at: Ms, actor: Actor, undo: UndoSnapshot | null): void {
  const prevSeq = s.phase?.seq ?? 0;
  const table = target.table ?? null;
  s.phase = {
    phase: target.phase,
    seq: prevSeq + 1,
    enteredAt: at,
    startedAt: at,
    durationMs: null,
    endsAt: null,
    pausedAt: null,
    waitingForHost: false,
    questionIndex: target.questionIndex ?? null,
    table,
    nextUp: target.nextUp ?? null,
    tableBeats: null,
    finaleBeats: null,
    beatIndex: null,
    ...(target.phase === 'EYES_DOWN' ? { round: target.round ?? 1 } : {}),
    ...(target.voteStage ? { voteStage: target.voteStage } : {}),
  };
  const ph: PhaseState = s.phase;
  // The game begins on BRIEFING (teams) or on ROLES straight from the lobby (house).
  if (target.phase === 'BRIEFING' || (target.phase === 'ROLES' && s.status === 'lobby')) {
    s.status = 'in_game';
    s.startedAt = at;
    s.publicTraitorCount = s.players.filter((p) => p.status !== 'removed' && p.role === 'traitor').length;
  }
  switch (target.phase) {
    case 'QUESTION_DISCUSS':
      if (target.questionIndex === 0) {
        for (const t of s.teams) t.startingSize = livingMembers(s, t.id).length;
        s.q1OpenedAt = at;
      }
      break;
    case 'QUESTION_REVEAL':
      scoreQuestion(s, target.questionIndex!, at);
      break;
    case 'TABLE_VOTE':
      setVoteOptions(s, table!);
      break;
    case 'TABLE_REVEAL':
      ph.tableBeats = buildTableBeats(s, table!);
      break;
    case 'FINALE':
      if (isHouse(s)) {
        // A house finale has no leaderboard, so never a tie for first.
        if (target.resumeBeat == null) s.finalResults = computeHouseResults(s, at);
        s.splitSteal = null;
        s.tiebreak = null;
        ph.finaleBeats = buildFinaleBeats(s);
        break;
      }
      ph.finaleBeats = buildFinaleBeats(s);
      if (target.resumeBeat == null) {
        s.finalResults = computeFinalResults(s, at);
        s.splitSteal = buildSplitSteal(s, s.finalResults);
        s.tiebreak = s.splitSteal ? null : buildTiebreak(s, s.finalResults);
      }
      break;
    case 'TIEBREAK_REVEAL':
      ph.tiebreakBeats = s.tiebreak ? buildTiebreakBeats(s.tiebreak) : [{ kind: 'WINNER', partyKey: null }];
      break;
    case 'SPLITSTEAL_REVEAL':
      ph.splitStealBeats = s.splitSteal ? buildSplitStealBeats(s.splitSteal) : [{ kind: 'OUTCOME', partyKey: null }];
      break;
    case 'ENDED':
      s.status = 'ended';
      s.endedAt = at;
      for (const p of s.players) {
        if (p.role === 'traitor' && p.status !== 'removed' && p.roleRevealedAt == null) p.roleRevealedAt = at;
      }
      break;
    default:
      break;
  }
  s.undo = target.phase === 'ENDED' ? null : undo;
  s.rev += 1;
  s.updatedAt = Math.max(s.updatedAt, at);
  addLog(s, at, 'phase_enter', actor, {
    phase: target.phase,
    question: target.questionIndex ?? null,
    table,
  });
  if (
    target.phase === 'TABLE_REVEAL' ||
    target.phase === 'FINALE' ||
    target.phase === 'TIEBREAK_REVEAL' ||
    target.phase === 'SPLITSTEAL_REVEAL'
  ) {
    const first = target.resumeBeat ?? 0;
    ph.beatIndex = first;
    enterBeat(s, first, at, actor);
  } else {
    setStepTimer(s, stepDuration(s), at);
  }
}

/** Run the exit effects of the current phase and return the next step. */
function exitAndChoose(s: GameState, at: Ms, actor: Actor): StepTarget {
  const ph = s.phase!;
  const i = ph.questionIndex;
  const t = ph.table;
  switch (ph.phase) {
    case 'LOBBY':
      return isHouse(s) ? { phase: 'ROLES' } : { phase: 'BRIEFING' };
    case 'BRIEFING':
      return { phase: 'ROLES' };
    case 'ROLES':
      return isHouse(s) ? { phase: 'EYES_DOWN', round: 1 } : { phase: 'NEXT_UP', nextUp: { kind: 'round', round: 1 } };
    case 'EYES_DOWN':
      return { phase: 'QUESTION_DISCUSS', questionIndex: ROUND_FIRST_Q[ph.round ?? 1] };
    case 'NEXT_UP': {
      const nu = ph.nextUp!;
      if (nu.kind === 'round') {
        // Teams with eyes down: the round card, then eyes down, then the questions.
        if (usesEyesDown(s)) return { phase: 'EYES_DOWN', round: nu.round };
        return { phase: 'QUESTION_DISCUSS', questionIndex: ROUND_FIRST_Q[nu.round] };
      }
      if (nu.kind === 'table') return { phase: 'TABLE_DISCUSS', table: nu.table };
      if (nu.kind === 'tiebreak') return { phase: 'TIEBREAK_QUESTION' };
      if (nu.kind === 'splitsteal') return { phase: 'SPLITSTEAL_TALK' };
      return { phase: 'FINALE' };
    }
    case 'QUESTION_DISCUSS':
      return { phase: 'QUESTION_ANSWER', questionIndex: i };
    case 'QUESTION_ANSWER':
      return { phase: 'QUESTION_REVEAL', questionIndex: i };
    case 'QUESTION_REVEAL': {
      const tableNo = ROUND_END[i!];
      if (tableNo === undefined) return { phase: 'QUESTION_DISCUSS', questionIndex: i! + 1 };
      const rec = buildTableRecord(s, tableNo);
      if (rec.held) return { phase: 'NEXT_UP', table: tableNo, nextUp: { kind: 'table', table: tableNo } };
      if (tableNo < 3) return roundStart(s, (tableNo + 1) as RoundNo);
      return { phase: 'NEXT_UP', nextUp: { kind: 'finale' } };
    }
    case 'TABLE_DISCUSS':
      return t === 3 ? { phase: 'FINAL_DECISION', table: 3 } : { phase: 'TABLE_VOTE', table: t };
    case 'FINAL_DECISION':
      resolveFinalDecisions(s);
      return { phase: 'FINAL_DECISION_REVEAL', table: 3 };
    case 'FINAL_DECISION_REVEAL':
      if (votingTeams(s, 3).length > 0) return { phase: 'TABLE_VOTE', table: 3 };
      return { phase: 'NEXT_UP', nextUp: { kind: 'finale' } };
    case 'TABLE_VOTE':
    case 'TABLE_REVOTE': {
      const stage: VoteStage = ph.phase === 'TABLE_VOTE' ? 'main' : 'revote';
      // Voting is compulsory: anyone missing is named and gets a last few seconds.
      if (missingVoters(s, t!, stage).length > 0) return { phase: 'VOTE_GRACE', table: t, voteStage: stage };
      return closeVote(s, t!, stage);
    }
    case 'VOTE_GRACE': {
      const stage = ph.voteStage ?? 'main';
      castMissingVotes(s, t!, stage, at, actor);
      return closeVote(s, t!, stage);
    }
    case 'TABLE_REVEAL':
      if (t! >= 3) return { phase: 'NEXT_UP', nextUp: { kind: 'finale' } };
      // Only once every verdict of this round table is out, so nobody already voted out can be named.
      return openSuccessors(s, t!) ? { phase: 'TABLE_SUCCESSOR', table: t } : { phase: 'ROLE_CHECK', table: t };
    case 'TABLE_SUCCESSOR':
      resolveSuccessors(s, t!, at, actor);
      return { phase: 'ROLE_CHECK', table: t };
    case 'ROLE_CHECK':
      return roundStart(s, (t! + 1) as RoundNo);
    case 'FINALE':
      if (splitStealPending(s)) return { phase: 'NEXT_UP', nextUp: { kind: 'splitsteal' } };
      if (tiebreakPending(s)) return { phase: 'NEXT_UP', nextUp: { kind: 'tiebreak' } };
      return { phase: 'ENDED' };
    case 'SPLITSTEAL_TALK':
      return { phase: 'SPLITSTEAL_CHOOSE' };
    case 'SPLITSTEAL_CHOOSE':
      resolveSplitSteal(s);
      return { phase: 'SPLITSTEAL_REVEAL' };
    case 'SPLITSTEAL_REVEAL':
      // All stole and the next place is tied: the number tie-break settles it.
      if (tiebreakPending(s)) return { phase: 'TIEBREAK_QUESTION' };
      return { phase: 'FINALE', resumeBeat: finaleWinnerBeat(s) };
    case 'TIEBREAK_QUESTION':
      resolveTiebreak(s);
      return { phase: 'TIEBREAK_REVEAL' };
    case 'TIEBREAK_REVEAL':
      // Nobody guessed and the next place is tied: a follow-up tie-break with a new question.
      if (s.tiebreak?.next) {
        s.tiebreak = s.tiebreak.next;
        return { phase: 'TIEBREAK_QUESTION' };
      }
      return { phase: 'FINALE', resumeBeat: finaleWinnerBeat(s) };
    case 'ENDED':
      return bail('wrong_phase', 'The game is over');
  }
}

function closeVote(s: GameState, t: TableNo, stage: VoteStage): StepTarget {
  if (stage === 'main') return resolveMain(s, t) ? { phase: 'TABLE_REVOTE', table: t } : { phase: 'TABLE_REVEAL', table: t };
  resolveRevote(s, t);
  return { phase: 'TABLE_REVEAL', table: t };
}

/** Phones accept answers from the moment the question appears; true once every living player has chosen. */
export function everyoneIn(s: GameState): boolean {
  const ph = s.phase;
  if (s.status !== 'in_game' || !ph || (ph.phase !== 'QUESTION_DISCUSS' && ph.phase !== 'QUESTION_ANSWER')) return false;
  const active = s.players.filter((p) => p.status === 'active');
  return active.length > 0 && active.every((p) => s.answers.some((a) => a.playerId === p.id && a.questionIndex === ph.questionIndex));
}

/** The host's "Everyone is in" tap: from the discussion or the answer step straight to the reveal. */
export function closeAnswers(s: GameState, at: Ms, actor: Actor): void {
  if (!everyoneIn(s)) bail('wrong_phase', 'Not everyone has answered yet');
  enterPhase(s, { phase: 'QUESTION_REVEAL', questionIndex: s.phase!.questionIndex }, at, actor, makeUndo(s, at));
}

/** The step that opens a round: its next-up card (teams) or eyes down (house). */
function roundStart(s: GameState, round: RoundNo): StepTarget {
  return isHouse(s) ? { phase: 'EYES_DOWN', round } : { phase: 'NEXT_UP', nextUp: { kind: 'round', round } };
}

/** First place is tied and the tie-break has not been played yet. */
export function tiebreakPending(s: GameState): boolean {
  return s.tiebreak != null && s.tiebreak.winnerKeys == null;
}

function finaleWinnerBeat(s: GameState): number {
  const i = buildFinaleBeats(s).findIndex((b) => b.kind === 'WINNER');
  return i < 0 ? 0 : i;
}

/** Advance one step (next beat, or next phase) at time `at`. */
export function advance(s: GameState, at: Ms, actor: Actor): void {
  const ph = s.phase;
  if (!ph) bail('wrong_status', 'The game has not started');
  const beats = ph.tableBeats ?? ph.finaleBeats ?? ph.tiebreakBeats ?? ph.splitStealBeats ?? null;
  // A tie for first place: after the LEADERBOARD beat, leave the finale for the tie-break.
  const atLeaderboard = ph.phase === 'FINALE' && ph.finaleBeats?.[ph.beatIndex ?? 0]?.kind === 'LEADERBOARD';
  const tiePending = tiebreakPending(s) || splitStealPending(s);
  if (beats && ph.beatIndex != null && ph.beatIndex < beats.length - 1 && !(atLeaderboard && tiePending)) {
    enterBeat(s, ph.beatIndex + 1, at, actor);
    return;
  }
  if (ph.phase === 'ENDED') bail('wrong_phase', 'The game is over');
  const undo = makeUndo(s, at);
  const target = exitAndChoose(s, at, actor);
  if (target.phase === 'NEXT_UP' && target.nextUp?.kind === 'table') target.table = target.nextUp.table;
  enterPhase(s, target, at, actor, undo);
}

// ---------------------------------------------------------------------------
// Next-step description (console "next" button)
// ---------------------------------------------------------------------------

function teamName(s: GameState, id: string | null): string {
  return (id && teamById(s, id)?.name) || 'the team';
}

function describeStep(s: GameState, beatOnly: boolean): string {
  const ph = s.phase!;
  if (beatOnly && ph.phase === 'TABLE_REVEAL' && ph.tableBeats && ph.beatIndex != null) {
    const b = ph.tableBeats[ph.beatIndex];
    switch (b.kind) {
      case 'INTRO':
        return 'Start the verdicts';
      case 'VOTES':
        return `Reveal ${teamName(s, b.teamId)}'s votes`;
      case 'NAME':
        return `Reveal ${teamName(s, b.teamId)}'s verdict`;
      case 'PAUSE':
        return 'Pause before the role';
      case 'ROLE':
        return 'Reveal the role';
    }
  }
  if (beatOnly && ph.phase === 'SPLITSTEAL_REVEAL' && ph.splitStealBeats && ph.beatIndex != null) {
    const b = ph.splitStealBeats[ph.beatIndex];
    if (b.kind === 'JACKPOT') return 'Reveal the jackpot';
    if (b.kind === 'CHOICE') return `Reveal ${s.splitSteal?.parties.find((p) => p.key === b.partyKey)?.label ?? 'the next'}'s choice`;
    return 'Reveal the outcome';
  }
  if (beatOnly && ph.phase === 'TIEBREAK_REVEAL' && ph.tiebreakBeats && ph.beatIndex != null) {
    const b = ph.tiebreakBeats[ph.beatIndex];
    if (b.kind === 'ANSWER') return 'Reveal the tie-break answer';
    if (b.kind === 'GUESS') return `Show ${s.tiebreak?.parties.find((p) => p.key === b.partyKey)?.label ?? 'the next'} guess`;
    return 'Announce the tie-break winner';
  }
  if (beatOnly && ph.phase === 'FINALE' && ph.finaleBeats && ph.beatIndex != null) {
    const b = ph.finaleBeats[ph.beatIndex];
    switch (b.kind) {
      case 'INTRO':
        return 'Start the finale';
      case 'TARGET':
        return 'Show the pot against the target';
      case 'PLAYER_ROLE':
        return `Reveal ${(b.playerId && playerById(s, b.playerId)?.name) || 'the next'}'s role`;
      case 'ASK':
        return `Ask ${teamName(s, b.teamId)}`;
      case 'PAUSE':
        return 'Pause for effect';
      case 'VERDICT':
        return `Reveal ${teamName(s, b.teamId)}'s traitors`;
      case 'POT':
        return `Show who holds ${teamName(s, b.teamId)}'s pot`;
      case 'LEADERBOARD':
        return 'Show the leaderboard';
      case 'WINNER':
        return 'Announce the winner';
      case 'AWARDS':
        return 'Show the awards';
      case 'DETECTIVE':
        return 'Announce best detective';
    }
  }
  switch (ph.phase) {
    case 'LOBBY':
      return 'Back to the lobby';
    case 'BRIEFING':
      return 'Start the briefing';
    case 'ROLES':
      return 'Show roles on phones';
    case 'NEXT_UP':
      return `Show "${nextUpLabel(s, ph.nextUp!)}"`;
    case 'EYES_DOWN':
      return `Eyes down for round ${ph.round ?? 1}`;
    case 'QUESTION_DISCUSS':
      return `Show question ${ph.questionIndex! + 1}`;
    case 'QUESTION_ANSWER':
      return 'Open answers';
    case 'QUESTION_REVEAL':
      return 'Reveal the answer';
    case 'TABLE_DISCUSS':
      return ph.table === 3 ? 'Start the final vote discussion' : `Start round table ${ph.table}`;
    case 'TABLE_VOTE':
      return 'Open voting';
    case 'TABLE_REVOTE':
      return 'Start the revote';
    case 'VOTE_GRACE':
      return 'Name who has not voted';
    case 'TABLE_SUCCESSOR':
      return 'Let the traitor name a successor';
    case 'ROLE_CHECK':
      return 'Show the role check';
    case 'FINAL_DECISION':
      return 'Open the end-or-banish choice';
    case 'FINAL_DECISION_REVEAL':
      return 'Reveal the choices';
    case 'TABLE_REVEAL':
      return 'Start the verdicts';
    case 'FINALE':
      return ph.beatIndex != null && ph.beatIndex > 0 ? 'Announce the winner' : 'Start the finale';
    case 'TIEBREAK_QUESTION':
      return 'Ask the tie-break question';
    case 'SPLITSTEAL_TALK':
      return 'Start split or steal';
    case 'SPLITSTEAL_CHOOSE':
      return 'Open split or steal choices';
    case 'SPLITSTEAL_REVEAL':
      return 'Reveal the jackpot';
    case 'TIEBREAK_REVEAL':
      return 'Reveal the tie-break answer';
    case 'ENDED':
      return 'End the game';
  }
}

/** Label for what the host's `next` would do now, or null when there is no next. */
export function describeNext(state: GameState): string | null {
  if (!state.phase || (state.status !== 'lobby' && state.status !== 'in_game')) return null;
  if (state.phase.phase === 'ENDED') return null;
  if (state.phase.phase === 'LOBBY') return 'Start the game';
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { undo, log, ...rest } = state;
  const sim = clone({ ...rest, undo: null, log: [] }) as GameState;
  const beforeSeq = sim.phase!.seq;
  try {
    advance(sim, sim.phase!.startedAt, 'system');
  } catch {
    return null;
  }
  return describeStep(sim, sim.phase!.seq === beforeSeq);
}

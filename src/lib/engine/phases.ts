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
} from '@/lib/types';
import { SLOT_ROUNDS } from '@/lib/types';
import { ROUND_END, ROUND_FIRST_Q, ROUND_QUESTION_COUNT } from './defaults';
import { computeFinalResults } from './finale';
import { add, norm } from './fraction';
import {
  buildTableRecord,
  resolveFinalDecisions,
  resolveMain,
  resolveRevote,
  setVoteOptions,
  tableRecord,
  votingTeams,
} from './votes';
import { addLog, bail, clone, livingMembers, maxPicks, playerById, teamById } from './util';

export interface StepTarget {
  phase: Phase;
  questionIndex?: number | null;
  table?: TableNo | null;
  nextUp?: NextUpTarget | null;
}

export const BEAT_PHASES: Phase[] = ['TABLE_REVEAL', 'FINALE', 'FINAL_DECISION_REVEAL'];
export const INPUT_PHASES: Phase[] = ['ROLES', 'QUESTION_ANSWER', 'TABLE_VOTE', 'TABLE_REVOTE', 'FINAL_DECISION'];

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
    case 'QUESTION_DISCUSS':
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
    case 'FINAL_DECISION':
      return s.finalDecisionSeconds * 1000;
    case 'FINAL_DECISION_REVEAL':
      return s.manualReveals ? null : 2 * s.revealBeatSeconds * 1000;
    case 'TABLE_REVEAL':
      return s.manualReveals ? null : s.revealBeatSeconds * 1000;
    case 'FINALE':
      return s.manualReveals ? null : beatUnits * s.finaleBeatSeconds * 1000;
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
    for (const p of living) {
      const a = s.answers.find((x) => x.playerId === p.id && x.questionIndex === i);
      if (a) {
        answered++;
        if (a.option === pq.correctIndex) correct++;
      }
    }
    const size = team.startingSize ?? living.length;
    const gained = size > 0 ? norm(pq.value * correct, size) : { num: 0, den: 1 };
    const potBefore = { ...team.pot };
    team.pot = add(team.pot, gained);
    return { teamId: team.id, correct, living: living.length, answered, gained, potBefore, potAfter: { ...team.pot } };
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
      if (p.role === 'traitor') {
        const limit = maxPicks(s);
        for (const j of s.juryPicks) if (j.suspectIds.length > limit) j.suspectIds = j.suspectIds.slice(0, limit);
      }
      addLog(s, at, 'role_reveal', actor, { playerId: p.id });
    }
  } else if (ph.phase === 'FINALE' && ph.finaleBeats && ph.beatIndex != null) {
    const beat = ph.finaleBeats[ph.beatIndex];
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

export function enterBeat(s: GameState, index: number, at: Ms, actor: Actor): void {
  const ph = s.phase!;
  ph.beatIndex = index;
  let units = 1;
  if (ph.phase === 'FINALE' && ph.finaleBeats) units = ph.finaleBeats[index].units;
  // The verdict always follows the vote totals after a short fixed beat, even
  // with manual reveals, so the host never has to press for it.
  const votesBeat = ph.phase === 'TABLE_REVEAL' && ph.tableBeats?.[index]?.kind === 'VOTES';
  setStepTimer(s, votesBeat ? VOTES_TO_VERDICT_MS : phaseDurationMs(s.settings, ph.phase, ph.table, units), at);
  s.rev += 1;
  applyBeatEffects(s, at, actor);
  addLog(s, at, 'beat', actor, {
    kind: ph.tableBeats?.[index]?.kind ?? ph.finaleBeats?.[index]?.kind ?? null,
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
  };
  const ph: PhaseState = s.phase;
  switch (target.phase) {
    case 'BRIEFING':
      s.status = 'in_game';
      s.startedAt = at;
      s.publicTraitorCount = s.players.filter((p) => p.status !== 'removed' && p.role === 'traitor').length;
      break;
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
      s.finalResults = computeFinalResults(s, at);
      ph.finaleBeats = buildFinaleBeats(s);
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
  if (target.phase === 'TABLE_REVEAL' || target.phase === 'FINALE') {
    ph.beatIndex = 0;
    enterBeat(s, 0, at, actor);
  } else {
    setStepTimer(s, phaseDurationMs(s.settings, target.phase, table), at);
  }
}

/** Run the exit effects of the current phase and return the next step. */
function exitAndChoose(s: GameState): StepTarget {
  const ph = s.phase!;
  const i = ph.questionIndex;
  const t = ph.table;
  switch (ph.phase) {
    case 'LOBBY':
      return { phase: 'BRIEFING' };
    case 'BRIEFING':
      return { phase: 'ROLES' };
    case 'ROLES':
      return { phase: 'NEXT_UP', nextUp: { kind: 'round', round: 1 } };
    case 'NEXT_UP': {
      const nu = ph.nextUp!;
      if (nu.kind === 'round') return { phase: 'QUESTION_DISCUSS', questionIndex: ROUND_FIRST_Q[nu.round] };
      if (nu.kind === 'table') return { phase: 'TABLE_DISCUSS', table: nu.table };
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
      if (tableNo < 3) return { phase: 'NEXT_UP', nextUp: { kind: 'round', round: (tableNo + 1) as RoundNo } };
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
    case 'TABLE_VOTE': {
      const tie = resolveMain(s, t!);
      return tie ? { phase: 'TABLE_REVOTE', table: t } : { phase: 'TABLE_REVEAL', table: t };
    }
    case 'TABLE_REVOTE':
      resolveRevote(s, t!);
      return { phase: 'TABLE_REVEAL', table: t };
    case 'TABLE_REVEAL':
      if (t! < 3) return { phase: 'NEXT_UP', nextUp: { kind: 'round', round: (t! + 1) as RoundNo } };
      return { phase: 'NEXT_UP', nextUp: { kind: 'finale' } };
    case 'FINALE':
      return { phase: 'ENDED' };
    case 'ENDED':
      return bail('wrong_phase', 'The game is over');
  }
}

/** Advance one step (next beat, or next phase) at time `at`. */
export function advance(s: GameState, at: Ms, actor: Actor): void {
  const ph = s.phase;
  if (!ph) bail('wrong_status', 'The game has not started');
  const beats = ph.tableBeats ?? ph.finaleBeats;
  if (beats && ph.beatIndex != null && ph.beatIndex < beats.length - 1) {
    enterBeat(s, ph.beatIndex + 1, at, actor);
    return;
  }
  if (ph.phase === 'ENDED') bail('wrong_phase', 'The game is over');
  const undo = makeUndo(s, at);
  const target = exitAndChoose(s);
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
  if (beatOnly && ph.phase === 'FINALE' && ph.finaleBeats && ph.beatIndex != null) {
    const b = ph.finaleBeats[ph.beatIndex];
    switch (b.kind) {
      case 'INTRO':
        return 'Start the finale';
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
    case 'FINAL_DECISION':
      return 'Open the end-or-banish choice';
    case 'FINAL_DECISION_REVEAL':
      return 'Reveal the choices';
    case 'TABLE_REVEAL':
      return 'Start the verdicts';
    case 'FINALE':
      return 'Start the finale';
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

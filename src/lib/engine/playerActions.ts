import type { Actor, FinalChoice, GameState, Ms, OptionIndex, PhaseState, Player, TableNo, VoteStage, VoteTarget } from '@/lib/types';
import { isRevoting, offeredOptions, openStage, tableRecord, teamTable } from './votes';
import { namings, successorOptions } from './successor';
import { addLog, bail, maxPicks } from './util';
import { partyOf, recordGuessValue } from './tiebreak';
import { splitStealPartyOf } from './splitsteal';
import type { SplitStealChoice } from '@/lib/types';
import { NOBODY } from '@/lib/types';

/** Outcome of recording one input. 'stale' = older than the stored input for the slot (ignored). */
export type RecordResult = 'changed' | 'unchanged' | 'stale';

/**
 * True when an input is older than the one stored for its slot. Tap counters (seq) are per
 * device, so they are compared only between inputs from the same device: a lower seq, or the
 * same seq with an earlier arrival. Across devices, arrival time alone decides.
 */
export function isStale(
  existing: { seq?: number; at: Ms; deviceId?: string | null } | undefined,
  seq: number,
  at: Ms,
  deviceId: string | null = null,
): boolean {
  if (!existing) return false;
  if ((existing.deviceId ?? null) === (deviceId ?? null)) {
    const ex = existing.seq ?? 0;
    return seq < ex || (seq === ex && at < existing.at);
  }
  return at < existing.at;
}

/** The input window is open: not waiting, and paused or before endsAt. */
export function windowOpen(ph: PhaseState | null, now: Ms): boolean {
  if (!ph || ph.waitingForHost || ph.endsAt == null) return false;
  return ph.pausedAt != null || now < ph.endsAt;
}

export function recordConfirm(s: GameState, p: Player, at: Ms, actor: Actor): RecordResult {
  if (s.status !== 'in_game' || s.phase?.phase !== 'ROLES') bail('wrong_phase', 'Roles are not being shown now');
  if (p.status !== 'active' && p.status !== 'watcher') bail('not_allowed', 'You are not playing');
  if (p.roleConfirmedAt != null) return 'unchanged';
  p.roleConfirmedAt = at;
  addLog(s, at, 'confirm_role', actor, { playerId: p.id });
  return 'changed';
}

/** Phones accept answers from the moment the question appears until the reveal. */
export function answersOpen(ph: PhaseState): boolean {
  return ph.phase === 'QUESTION_DISCUSS' || ph.phase === 'QUESTION_ANSWER';
}

export function recordAnswer(s: GameState, p: Player, i: number, option: OptionIndex, at: Ms, actor: Actor, seq = 0, deviceId: string | null = null): RecordResult {
  if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i > 10) bail('validation', 'Unknown question');
  if (![0, 1, 2, 3].includes(option)) bail('validation', 'Choose A, B, C or D');
  const ph = s.phase;
  const passed =
    s.status === 'ended' ||
    s.questionResults.some((r) => r.questionIndex === i) ||
    (ph?.questionIndex != null && i < ph.questionIndex);
  if (s.status !== 'in_game' || !ph || !answersOpen(ph) || ph.questionIndex !== i) {
    if (passed || ph?.questionIndex === i) bail('too_late', 'Answers for that question are closed');
    bail('wrong_phase', 'Answers are not open');
  }
  // Jurors keep answering for their own score (MODIFICATIONS 3); it never counts for the team.
  const jury = p.status === 'banished';
  if (p.status !== 'active' && !jury) bail('not_allowed', 'You cannot answer');
  // The discussion hands over to the answer step, so nothing closes while it waits for the host.
  if (ph.phase === 'QUESTION_ANSWER' && !windowOpen(ph, at)) bail('too_late', 'Answers for that question are closed');
  const pq = s.playQuestions![i];
  const correct = option === pq.correctIndex;
  const existing = s.answers.find((a) => a.playerId === p.id && a.questionIndex === i);
  if (isStale(existing, seq, at, deviceId)) return 'stale';
  if (existing) {
    if (existing.option === option && existing.at === at && (existing.seq ?? 0) === seq) return 'unchanged';
    existing.firstAt = existing.firstAt ?? existing.at;
    existing.option = option;
    existing.at = at;
    existing.correct = correct;
    if (seq) existing.seq = seq;
    else delete existing.seq;
    if (deviceId) existing.deviceId = deviceId;
    else delete existing.deviceId;
  } else {
    s.answers.push({ playerId: p.id, questionIndex: i, option, at, correct, ...(seq ? { seq } : {}), ...(deviceId ? { deviceId } : {}), ...(jury ? { jury: true } : {}) });
  }
  addLog(s, at, 'answer', actor, { playerId: p.id, question: i, option, jury });
  return 'changed';
}

export function recordVote(
  s: GameState,
  p: Player,
  table: TableNo,
  stage: VoteStage,
  target: VoteTarget,
  at: Ms,
  actor: Actor,
  seq = 0,
  deviceId: string | null = null,
): RecordResult {
  const ph = s.phase;
  if (s.status !== 'in_game' || !ph || openStage(ph) !== stage || ph.table !== table) {
    const rec = tableRecord(s, table);
    const closed =
      s.status === 'ended' ||
      (rec != null && rec.teams.some((tt) => (stage === 'main' ? tt.mainTally != null : tt.revoteTally != null)));
    if (closed) bail('too_late', 'Voting has closed');
    bail('wrong_phase', 'Voting is not open');
  }
  if (p.status !== 'active') bail('not_allowed', 'You cannot vote');
  const tt = teamTable(s, table, p.teamId);
  if (!tt || !tt.voting || (stage === 'revote' && !isRevoting(tt))) bail('not_allowed', 'Your team is not voting');
  if (target === p.id) bail('not_allowed', 'You cannot vote for yourself');
  if (!windowOpen(ph, at)) bail('too_late', 'Voting has closed');
  if (!offeredOptions(tt, stage, p.id).includes(target)) bail('validation', 'That is not one of the options');
  const existing = s.votes.find((v) => v.playerId === p.id && v.table === table && v.stage === stage);
  if (existing) {
    // Votes lock on submission: the same vote again (or an older tap) is a no-op.
    if (existing.target === target) return 'unchanged';
    if (isStale(existing, seq, at, deviceId)) return 'stale';
    bail('validation', 'You have already voted');
  }
  s.votes.push({ playerId: p.id, table, stage, target, at, ...(seq ? { seq } : {}), ...(deviceId ? { deviceId } : {}) });
  addLog(s, at, 'vote', actor, { playerId: p.id, table, stage, target });
  return 'changed';
}

/** A banished traitor names who takes over. Locked on submission, like a vote. */
export function recordSuccessor(s: GameState, p: Player, table: TableNo, target: string, at: Ms, actor: Actor): RecordResult {
  const ph = s.phase;
  const tt = namings(s, table).find((x) => x.successor.byId === p.id);
  if (s.status !== 'in_game' || ph?.phase !== 'TABLE_SUCCESSOR' || ph.table !== table) {
    if (tt?.successor.playerId != null) bail('too_late', 'The successor has been chosen');
    bail('wrong_phase', 'No successor is being named now');
  }
  if (!tt || p.status !== 'banished') bail('not_allowed', 'You cannot name a successor');
  if (!windowOpen(ph, at)) bail('too_late', 'The successor has been chosen');
  if (!successorOptions(s, tt.teamId).some((x) => x.id === target)) bail('validation', 'That is not one of the options');
  if (tt.successor.chosenId != null) {
    if (tt.successor.chosenId === target) return 'unchanged';
    bail('validation', 'You have already chosen');
  }
  tt.successor.chosenId = target;
  tt.successor.chosenAt = at;
  addLog(s, at, 'name_successor', actor, { playerId: p.id, table, target });
  return 'changed';
}

export function recordDecision(s: GameState, p: Player, choice: FinalChoice, at: Ms, actor: Actor, seq = 0, deviceId: string | null = null): RecordResult {
  if (choice !== 'end' && choice !== 'banish') bail('validation', 'Choose end or banish');
  const ph = s.phase;
  if (s.status !== 'in_game' || ph?.phase !== 'FINAL_DECISION') {
    const rec = tableRecord(s, 3);
    if (s.status === 'ended' || rec?.teams.some((tt) => tt.finalChoice != null)) bail('too_late', 'The choice has closed');
    bail('wrong_phase', 'The end-or-banish choice is not open');
  }
  if (p.status !== 'active') bail('not_allowed', 'You cannot choose');
  const tt = teamTable(s, 3, p.teamId);
  if (!tt || !tt.eligible) bail('not_allowed', 'Your team sits out');
  if (!windowOpen(ph, at)) bail('too_late', 'The choice has closed');
  const existing = s.finalDecisions.find((d) => d.playerId === p.id);
  if (existing) {
    if (existing.choice === choice) return 'unchanged';
    if (isStale(existing, seq, at, deviceId)) return 'stale';
    bail('validation', 'You have already chosen');
  }
  s.finalDecisions.push({ playerId: p.id, choice, at, ...(seq ? { seq } : {}), ...(deviceId ? { deviceId } : {}) });
  addLog(s, at, 'final_decision', actor, { playerId: p.id, choice });
  return 'changed';
}

export function recordJuryPicks(s: GameState, p: Player, suspectIds: string[], at: Ms, actor: Actor, seq = 0, deviceId: string | null = null): RecordResult {
  if (p.status !== 'banished') bail('not_allowed', 'Only the jury can pick suspects');
  if (s.status !== 'in_game' || !s.phase || s.phase.phase === 'FINALE' || s.phase.phase === 'ENDED' || s.finalResults != null) {
    bail('too_late', 'Jury picks are locked');
  }
  if (!Array.isArray(suspectIds) || suspectIds.some((x) => typeof x !== 'string')) bail('validation', 'Pick a list of players');
  if (new Set(suspectIds).size !== suspectIds.length) bail('validation', 'Each suspect can be picked once');
  for (const id of suspectIds) {
    const target = s.players.find((x) => x.id === id);
    if (!target || target.status !== 'active' || id === p.id) bail('validation', 'You can only pick living players');
  }
  const limit = maxPicks(s, p.id);
  if (suspectIds.length > limit) bail('validation', `You can pick at most ${limit}`);
  const existing = s.juryPicks.find((j) => j.juryPlayerId === p.id);
  if (existing && isStale({ seq: existing.seq, at: existing.updatedAt, deviceId: existing.deviceId }, seq, at, deviceId)) return 'stale';
  if (existing) {
    if (existing.updatedAt === at && (existing.seq ?? 0) === seq && existing.suspectIds.join() === suspectIds.join()) return 'unchanged';
    existing.suspectIds = suspectIds.slice();
    existing.updatedAt = at;
    if (seq) existing.seq = seq;
    else delete existing.seq;
    if (deviceId) existing.deviceId = deviceId;
    else delete existing.deviceId;
  } else {
    s.juryPicks.push({ juryPlayerId: p.id, suspectIds: suspectIds.slice(), updatedAt: at, ...(seq ? { seq } : {}), ...(deviceId ? { deviceId } : {}) });
  }
  addLog(s, at, 'jury_picks', actor, { playerId: p.id, count: suspectIds.length });
  return 'changed';
}

export function recordTiebreakGuess(s: GameState, p: Player, value: number, at: Ms, actor: Actor, seq = 0, deviceId: string | null = null): RecordResult {
  const v = recordGuessValue(value);
  if (v == null) bail('validation', 'Enter a number');
  const ph = s.phase;
  const tb = s.tiebreak;
  if (s.status !== 'in_game' || ph?.phase !== 'TIEBREAK_QUESTION' || !tb) {
    if (tb?.results != null || s.status === 'ended') bail('too_late', 'The tie-break has closed');
    bail('wrong_phase', 'There is no tie-break question now');
  }
  if (p.status !== 'active' || !partyOf(tb, p.id)) bail('not_allowed', 'Only the tied players answer the tie-break');
  if (!windowOpen(ph, at)) bail('too_late', 'The tie-break has closed');
  const existing = tb.guesses.find((g) => g.playerId === p.id);
  if (isStale(existing, seq, at, deviceId)) return 'stale';
  if (existing) {
    if (existing.value === v && existing.at === at && (existing.seq ?? 0) === seq) return 'unchanged';
    existing.value = v;
    existing.at = at;
    if (seq) existing.seq = seq;
    else delete existing.seq;
    if (deviceId) existing.deviceId = deviceId;
    else delete existing.deviceId;
  } else {
    tb.guesses.push({ playerId: p.id, value: v, at, ...(seq ? { seq } : {}), ...(deviceId ? { deviceId } : {}) });
  }
  addLog(s, at, 'tiebreak_guess', actor, { playerId: p.id, value: v });
  return 'changed';
}

export function recordSplitStealChoice(s: GameState, p: Player, choice: SplitStealChoice, at: Ms, actor: Actor, seq = 0, deviceId: string | null = null): RecordResult {
  if (choice !== 'split' && choice !== 'steal') bail('validation', 'Choose split or steal');
  const ph = s.phase;
  const ss = s.splitSteal;
  if (s.status !== 'in_game' || ph?.phase !== 'SPLITSTEAL_CHOOSE' || !ss) {
    if (ss?.results != null || s.status === 'ended') bail('too_late', 'Choices have closed');
    bail('wrong_phase', 'Split or steal is not open');
  }
  if (p.status !== 'active' || !splitStealPartyOf(ss, p.id)) bail('not_allowed', 'Only the tied players choose');
  if (!windowOpen(ph, at)) bail('too_late', 'Choices have closed');
  const existing = ss.picks.find((x) => x.playerId === p.id);
  if (isStale(existing, seq, at, deviceId)) return 'stale';
  if (existing) {
    if (existing.choice === choice && existing.at === at && (existing.seq ?? 0) === seq) return 'unchanged';
    existing.choice = choice;
    existing.at = at;
    if (seq) existing.seq = seq;
    else delete existing.seq;
    if (deviceId) existing.deviceId = deviceId;
    else delete existing.deviceId;
  } else {
    ss.picks.push({ playerId: p.id, choice, at, ...(seq ? { seq } : {}), ...(deviceId ? { deviceId } : {}) });
  }
  addLog(s, at, 'split_steal_choice', actor, { playerId: p.id, choice });
  return 'changed';
}

/** The round table a juror can currently predict, or null (MODIFICATIONS 3). */
export function predictionTable(s: GameState, p: Player): TableNo | null {
  const ph = s.phase;
  if (s.status !== 'in_game' || !ph || p.status !== 'banished') return null;
  const t = ph.table;
  if (t == null || t <= (p.banishedAtTable ?? 0)) return null;
  const rec = s.tables.find((r) => r.table === t);
  if (!rec?.held) return null;
  // Open through the discussion (and, for the final vote, the end-or-banish choice) until the main vote closes.
  const open = ph.phase === 'TABLE_DISCUSS' || ph.phase === 'FINAL_DECISION' || ph.phase === 'FINAL_DECISION_REVEAL' || openStage(ph) === 'main';
  if (!open || rec.teams.every((tt) => tt.mainTally != null)) return null;
  if (ph.phase === 'FINAL_DECISION_REVEAL' && !rec.teams.some((tt) => tt.voting)) return null;
  return t;
}

/** Who a juror may name: any living player, or nobody at the final vote (which can end with no banishment). */
export function predictionOptions(s: GameState, table: TableNo): VoteTarget[] {
  const living = s.players.filter((x) => x.status === 'active').map((x) => x.id);
  return table === 3 ? [...living, NOBODY] : living;
}

export function recordPrediction(s: GameState, p: Player, table: TableNo, target: VoteTarget, at: Ms, actor: Actor, seq = 0, deviceId: string | null = null): RecordResult {
  if (p.status !== 'banished') bail('not_allowed', 'Only the jury makes predictions');
  const open = predictionTable(s, p);
  if (open == null) bail('wrong_phase', 'Predictions are not open');
  if (table !== open) bail('too_late', 'That round table has closed');
  if (openStage(s.phase) === 'main' && !windowOpen(s.phase, at)) bail('too_late', 'Predictions are closed');
  if (!predictionOptions(s, table).includes(target)) bail('validation', 'Pick one of the names on the list');
  const list = (s.juryPredictions = s.juryPredictions ?? []);
  const existing = list.find((x) => x.juryPlayerId === p.id && x.table === table);
  if (isStale(existing, seq, at, deviceId)) return 'stale';
  if (existing) {
    if (existing.target === target && existing.at === at && (existing.seq ?? 0) === seq) return 'unchanged';
    existing.target = target;
    existing.at = at;
    if (seq) existing.seq = seq;
    else delete existing.seq;
    if (deviceId) existing.deviceId = deviceId;
    else delete existing.deviceId;
  } else {
    list.push({ juryPlayerId: p.id, table, target, at, ...(seq ? { seq } : {}), ...(deviceId ? { deviceId } : {}) });
  }
  addLog(s, at, 'jury_predict', actor, { playerId: p.id, table });
  return 'changed';
}

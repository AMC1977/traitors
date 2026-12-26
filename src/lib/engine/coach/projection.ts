import type { GameState, Ms, NextUpTarget, Phase, Projection, RoundNo, Settings, TableNo, TimerSettingKey, TimingFix } from '@/lib/types';
import { ROUND_END, ROUND_FIRST_Q } from '../defaults';
import { isHouse, listText, usesEyesDown, voteFloor } from '../util';
import { tableRecord } from '../votes';
import { tiebreakBeatSeconds, tiebreakSeconds } from '../tiebreak';
import { chooseSeconds, talkSeconds } from '../splitsteal';

interface Cursor {
  phase: Phase;
  q: number | null;
  table: TableNo | null;
  nextUp: NextUpTarget | null;
  /** FINALE resumed after a tie-break: only WINNER and DETECTIVE remain. */
  resume?: boolean;
  /** EYES_DOWN (house). */
  round?: RoundNo | null;
}

/**
 * Teams that will be at or above the vote floor (3 living in teams, 5 at a house table) when table t
 * comes round. Every vote banishes one player, so each table still to come before t costs a member.
 */
function teamsVoting(s: GameState, t: TableNo): number {
  const floor = voteFloor(s);
  return s.teams.filter((team) => {
    let living = s.players.filter((p) => p.teamId === team.id && p.status === 'active').length;
    for (let u = 1; u < t; u++) {
      const tt = tableRecord(s, u as TableNo)?.teams.find((x) => x.teamId === team.id);
      const out = tt?.outcome;
      const done = tt != null && (!tt.voting || (out?.kind === 'banish' && s.players.find((p) => p.id === out.playerId)?.status !== 'active'));
      if (!done && living >= floor) living -= 1;
    }
    return living >= floor;
  }).length;
}

/** The step that opens round r: eyes down (house) or the round card. */
function roundCursor(s: GameState, round: RoundNo): Cursor {
  return isHouse(s)
    ? { phase: 'EYES_DOWN', q: null, table: null, nextUp: null, round }
    : { phase: 'NEXT_UP', q: null, table: null, nextUp: { kind: 'round', round } };
}

/** Voting teams for a table: the record when it is decided, else the projection assumptions. */
function votingCount(s: GameState, t: TableNo): number {
  const rec = tableRecord(s, t);
  if (rec) {
    if (t < 3) return rec.teams.filter((x) => x.voting).length;
    if (rec.teams.some((x) => x.finalChoice != null)) return rec.teams.filter((x) => x.voting).length;
    return 0;
  }
  return t < 3 ? teamsVoting(s, t) : 0;
}

function stepMs(s: GameState, set: Settings, c: Cursor): number {
  const sec = (() => {
    switch (c.phase) {
      case 'LOBBY':
      case 'ENDED':
        return 0;
      case 'BRIEFING':
        return set.briefingSeconds;
      case 'ROLES':
        return set.rolesSeconds;
      case 'NEXT_UP':
        return set.nextUpSeconds;
      case 'EYES_DOWN':
        return set.eyesDownSeconds ?? 45;
      case 'QUESTION_DISCUSS':
        return c.q != null && c.q >= 8 ? set.round3DiscussSeconds ?? set.discussSeconds : set.discussSeconds;
      case 'QUESTION_ANSWER':
        return set.answerSeconds;
      case 'QUESTION_REVEAL':
        return set.revealSeconds;
      case 'TABLE_DISCUSS':
        return c.table === 3 ? set.finalDiscussSeconds : set.tableDiscussSeconds;
      case 'TABLE_VOTE':
        return set.voteSeconds;
      case 'TABLE_REVOTE':
        return set.revoteSeconds;
      case 'VOTE_GRACE':
        return set.voteGraceSeconds ?? 20;
      case 'TABLE_SUCCESSOR':
        return set.successorSeconds ?? 20;
      case 'ROLE_CHECK':
        return set.roleCheckSeconds ?? 15;
      case 'FINAL_DECISION':
        return set.finalDecisionSeconds;
      case 'FINAL_DECISION_REVEAL':
        return 2 * set.revealBeatSeconds;
      case 'TABLE_REVEAL':
        return (1 + 4 * votingCount(s, c.table!)) * set.revealBeatSeconds;
      case 'FINALE':
        if (isHouse(s)) return (2 + s.players.filter((p) => p.status === 'active').length + 3) * set.finaleBeatSeconds;
        return c.resume ? 3 * set.finaleBeatSeconds : (2 + 4 * s.teams.length + 6) * set.finaleBeatSeconds;
      case 'TIEBREAK_QUESTION':
        return tiebreakSeconds(set);
      case 'TIEBREAK_REVEAL':
        return (2 + (s.tiebreak?.parties.length ?? 2)) * tiebreakBeatSeconds(set);
      case 'SPLITSTEAL_TALK':
        return talkSeconds(set);
      case 'SPLITSTEAL_CHOOSE':
        return chooseSeconds(set);
      case 'SPLITSTEAL_REVEAL':
        return (2 + (s.splitSteal?.parties.length ?? 2)) * tiebreakBeatSeconds(set);
    }
  })();
  return sec * 1000;
}

function nextCursor(s: GameState, c: Cursor): Cursor | null {
  const mk = (phase: Phase, extra: Partial<Cursor> = {}): Cursor => ({ phase, q: null, table: null, nextUp: null, ...extra });
  switch (c.phase) {
    case 'LOBBY':
      return isHouse(s) ? mk('ROLES') : mk('BRIEFING');
    case 'BRIEFING':
      return mk('ROLES');
    case 'ROLES':
      return roundCursor(s, 1);
    case 'EYES_DOWN':
      return mk('QUESTION_DISCUSS', { q: ROUND_FIRST_Q[c.round ?? 1] });
    case 'NEXT_UP': {
      const nu = c.nextUp!;
      if (nu.kind === 'round') return usesEyesDown(s) && !isHouse(s) ? mk('EYES_DOWN', { round: nu.round }) : mk('QUESTION_DISCUSS', { q: ROUND_FIRST_Q[nu.round] });
      if (nu.kind === 'table') return mk('TABLE_DISCUSS', { table: nu.table });
      if (nu.kind === 'tiebreak') return mk('TIEBREAK_QUESTION');
      if (nu.kind === 'splitsteal') return mk('SPLITSTEAL_TALK');
      return mk('FINALE');
    }
    case 'QUESTION_DISCUSS':
      return mk('QUESTION_ANSWER', { q: c.q });
    case 'QUESTION_ANSWER':
      return mk('QUESTION_REVEAL', { q: c.q });
    case 'QUESTION_REVEAL': {
      const t = ROUND_END[c.q!];
      if (t === undefined) return mk('QUESTION_DISCUSS', { q: c.q! + 1 });
      if (teamsVoting(s, t) > 0) return mk('NEXT_UP', { table: t, nextUp: { kind: 'table', table: t } });
      if (t < 3) return roundCursor(s, (t + 1) as RoundNo);
      return mk('NEXT_UP', { nextUp: { kind: 'finale' } });
    }
    case 'TABLE_DISCUSS':
      return c.table === 3 ? mk('FINAL_DECISION', { table: 3 }) : mk('TABLE_VOTE', { table: c.table });
    case 'FINAL_DECISION':
      return mk('FINAL_DECISION_REVEAL', { table: 3 });
    case 'FINAL_DECISION_REVEAL':
      return votingCount(s, 3) > 0 ? mk('TABLE_VOTE', { table: 3 }) : mk('NEXT_UP', { nextUp: { kind: 'finale' } });
    case 'TABLE_VOTE':
    case 'TABLE_REVOTE':
    case 'VOTE_GRACE':
      return mk('TABLE_REVEAL', { table: c.table });
    // A successor step is not counted ahead of time: it would tell the host that the role still to
    // be revealed is a traitor's.
    case 'TABLE_SUCCESSOR':
      return mk('ROLE_CHECK', { table: c.table });
    case 'ROLE_CHECK':
      return roundCursor(s, (c.table! + 1) as RoundNo);
    case 'TABLE_REVEAL':
      return c.table! < 3 ? mk('ROLE_CHECK', { table: c.table }) : mk('NEXT_UP', { nextUp: { kind: 'finale' } });
    case 'SPLITSTEAL_TALK':
      return mk('SPLITSTEAL_CHOOSE');
    case 'SPLITSTEAL_CHOOSE':
      return mk('SPLITSTEAL_REVEAL');
    case 'SPLITSTEAL_REVEAL':
      return s.tiebreak && s.tiebreak.winnerKeys == null ? mk('TIEBREAK_QUESTION') : mk('FINALE', { resume: true });
    case 'TIEBREAK_QUESTION':
      return mk('TIEBREAK_REVEAL');
    case 'TIEBREAK_REVEAL':
      return mk('FINALE', { resume: true });
    case 'FINALE':
    case 'ENDED':
      return null;
  }
}

/** Remaining ms from now to the end of FINALE under the projection assumptions. */
function remainingMs(s: GameState, now: Ms, set: Settings): number {
  const ph = s.phase!;
  let total = 0;
  if (ph.phase !== 'LOBBY') {
    // Current step.
    if (ph.pausedAt != null && ph.endsAt != null) total += Math.max(0, ph.endsAt - ph.pausedAt);
    else if (ph.waitingForHost) total += 0;
    else if (ph.endsAt != null) total += Math.max(0, ph.endsAt - now);
    else if (ph.phase === 'TABLE_REVEAL') total += set.revealBeatSeconds * 1000;
    else if (ph.phase === 'FINALE' && ph.finaleBeats && ph.beatIndex != null) total += ph.finaleBeats[ph.beatIndex].units * set.finaleBeatSeconds * 1000;
    else if (ph.phase === 'FINAL_DECISION_REVEAL') total += 2 * set.revealBeatSeconds * 1000;
    else if (ph.phase === 'TIEBREAK_REVEAL' || ph.phase === 'SPLITSTEAL_REVEAL') total += tiebreakBeatSeconds(set) * 1000;
    // Remaining beats of the current beat phase.
    if (ph.phase === 'TABLE_REVEAL' && ph.tableBeats && ph.beatIndex != null) {
      total += (ph.tableBeats.length - 1 - ph.beatIndex) * set.revealBeatSeconds * 1000;
    }
    if (ph.phase === 'FINALE' && ph.finaleBeats && ph.beatIndex != null) {
      const units = ph.finaleBeats.slice(ph.beatIndex + 1).reduce((a, b) => a + b.units, 0);
      total += units * set.finaleBeatSeconds * 1000;
    }
  }
  // A pending tie-break interrupts the finale before its WINNER beat.
  if (ph.phase === 'FINALE' && s.splitSteal && s.splitSteal.results == null) {
    total += set.nextUpSeconds * 1000;
    for (const phase of ['SPLITSTEAL_TALK', 'SPLITSTEAL_CHOOSE', 'SPLITSTEAL_REVEAL'] as const) {
      total += stepMs(s, set, { phase, q: null, table: null, nextUp: null });
    }
  }
  if (ph.phase === 'SPLITSTEAL_REVEAL' && ph.splitStealBeats && ph.beatIndex != null) {
    total += (ph.splitStealBeats.length - 1 - ph.beatIndex) * tiebreakBeatSeconds(set) * 1000;
  }
  if (ph.phase === 'FINALE' && s.tiebreak && s.tiebreak.winnerKeys == null) {
    total += set.nextUpSeconds * 1000 + stepMs(s, set, { phase: 'TIEBREAK_QUESTION', q: null, table: null, nextUp: null });
    total += stepMs(s, set, { phase: 'TIEBREAK_REVEAL', q: null, table: null, nextUp: null });
  }
  if (ph.phase === 'TIEBREAK_REVEAL' && ph.tiebreakBeats && ph.beatIndex != null) {
    total += (ph.tiebreakBeats.length - 1 - ph.beatIndex) * tiebreakBeatSeconds(set) * 1000;
  }
  let c: Cursor | null = nextCursor(s, { phase: ph.phase, q: ph.questionIndex, table: ph.table, nextUp: ph.nextUp, round: ph.round ?? null });
  let guard = 0;
  while (c && guard++ < 200) {
    total += stepMs(s, set, c);
    c = nextCursor(s, c);
  }
  return total;
}

/** Planned run length (lobby allowance + the whole schedule) for these settings, as if in the lobby. */
export function nominalRunSeconds(state: GameState, settings: Settings): number {
  let total = 0;
  let c: Cursor | null = nextCursor(state, { phase: 'LOBBY', q: null, table: null, nextUp: null });
  let guard = 0;
  while (c && guard++ < 200) {
    total += stepMs(state, settings, c);
    c = nextCursor(state, c);
  }
  return settings.lobbyBudgetSeconds + total / 1000;
}

export function projectRun(state: GameState, now: Ms, settings?: Settings): Projection | null {
  const ph = state.phase;
  if (!ph || (state.status !== 'lobby' && state.status !== 'in_game') || ph.phase === 'ENDED') return null;
  const set = settings ?? state.settings;
  const projectedEndAt = now + remainingMs(state, now, set);
  const startedAt = state.startedAt ?? now;
  const projectedRunSeconds = set.lobbyBudgetSeconds + (projectedEndAt - startedAt) / 1000;
  const targetRunSeconds = set.targetRunMinutes * 60;
  const deltaSeconds = projectedRunSeconds - targetRunSeconds;
  const status = deltaSeconds > 60 ? 'late' : deltaSeconds < -180 ? 'early' : 'on_time';
  return { projectedRunSeconds, targetRunSeconds, deltaSeconds, projectedEndAt, status };
}

const LEVERS: { key: TimerSettingKey; floor: number; label: string }[] = [
  { key: 'tableDiscussSeconds', floor: 60, label: 'round-table discussion' },
  { key: 'discussSeconds', floor: 25, label: 'question discussion' },
  { key: 'round3DiscussSeconds', floor: 30, label: 'round 3 discussion' },
  { key: 'finalDiscussSeconds', floor: 30, label: 'final-vote discussion' },
  { key: 'revealSeconds', floor: 10, label: 'question reveals' },
  { key: 'finaleBeatSeconds', floor: 6, label: 'finale beats' },
  { key: 'briefingSeconds', floor: 60, label: 'the briefing' },
  { key: 'revealBeatSeconds', floor: 4, label: 'vote-reveal beats' },
  { key: 'voteSeconds', floor: 20, label: 'voting' },
  { key: 'eyesDownSeconds', floor: 30, label: 'eyes down' },
  { key: 'roleCheckSeconds', floor: 10, label: 'the role checks' },
];

/** The coach's timing fix when the run is projected late, else null. */
export function computeFix(state: GameState, now: Ms): TimingFix | null {
  const base = projectRun(state, now);
  if (!base || base.status !== 'late') return null;
  const goal = base.targetRunSeconds;
  const patched: Settings = { ...state.settings };
  const changes: Partial<Record<TimerSettingKey, number>> = {};
  const briefingAhead = state.phase?.phase === 'LOBBY';
  let projected = base.projectedRunSeconds;
  for (const lever of LEVERS) {
    if (projected <= goal) break;
    if (lever.key === 'briefingSeconds' && (!briefingAhead || isHouse(state))) continue;
    if (lever.key === 'eyesDownSeconds' && !isHouse(state)) continue;
    while (projected > goal && (patched[lever.key] ?? 0) > lever.floor) {
      patched[lever.key] = Math.max(lever.floor, (patched[lever.key] ?? 0) - 5);
      changes[lever.key] = patched[lever.key];
      projected = projectRun(state, now, patched)!.projectedRunSeconds;
    }
  }
  const keys = Object.keys(changes).sort() as TimerSettingKey[];
  if (keys.length === 0) return null;
  const id = 'fix:' + keys.map((k) => `${k}=${changes[k]}`).join(',');
  const parts = LEVERS.filter((l) => changes[l.key] !== undefined).map((l) => `${l.label} to ${changes[l.key]} s`);
  const label = 'Shorten ' + listText(parts);
  return { id, label, changes: changes as TimingFix['changes'], projectedRunSecondsAfter: projected };
}

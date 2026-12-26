import type { ChecklistItem, CoachMessage, CoachOutput, GameState, Ms } from '@/lib/types';
import { describeNext, everyoneIn, nextUpLabel } from '../phases';
import { publishCheck, rosterPlayers, slottedQuestions, teamSize } from '../setup';
import { isConnected, isHouse, listText, playerById, rolesAtStart } from '../util';
import { houseSource, houseStartCheck } from '../house';
import { missingVoters, openStage, requiredVoters, tableRecord } from '../votes';
import { namings } from '../successor';
import { eligibleGuessers } from '../tiebreak';
import { eligibleChoosers } from '../splitsteal';
import { screenView } from '../views/screen';
import { computeFix, projectRun } from './projection';
import { sayThis } from './sayThis';
import { clock } from './text';

function remaining(state: GameState, now: Ms): number | null {
  const ph = state.phase;
  if (!ph || ph.endsAt == null) return null;
  if (ph.pausedAt != null) return Math.max(0, ph.endsAt - ph.pausedAt);
  if (ph.waitingForHost) return 0;
  return Math.max(0, ph.endsAt - now);
}

function houseChecklist(state: GameState, opts?: { rehearsalDone?: boolean }): ChecklistItem[] {
  const src = houseSource(state);
  const active = state.players.filter((p) => p.status === 'active');
  const items: Omit<ChecklistItem, 'current'>[] = [
    {
      id: 'source',
      label: 'Choose the questions: a blind draw, or a sealed set by code',
      done: src.kind !== 'sealed' || (src.sealed != null && src.sealed.problems.length === 0),
    },
    { id: 'rehearsal', label: 'Run a rehearsal', done: opts?.rehearsalDone === true || state.isRehearsal },
    { id: 'lobby', label: 'Open the lobby and put the big screen on', done: state.status !== 'setup' },
    { id: 'host', label: 'Join on your own phone as the host', done: active.some((p) => p.isHost) },
    { id: 'roster', label: 'Get 5 to 8 players joined', done: active.length >= 5 && active.length <= 8 && active.every((p) => p.joinedAt != null) },
  ];
  const firstOpen = items.findIndex((i) => !i.done);
  return items.map((i, idx) => ({ ...i, current: idx === firstOpen }));
}

function checklist(state: GameState, opts?: { rehearsalDone?: boolean }): ChecklistItem[] {
  if (isHouse(state)) return houseChecklist(state, opts);
  const roster = rosterPlayers(state);
  const check = publishCheck(state);
  const qs = slottedQuestions(state);
  const teamsOk = state.teams.length >= 2 && state.teams.length <= 3 && state.teams.every((t) => teamSize(state, t.id) >= 4);
  const mixOk = !check.warnings.some((w) => w.includes('knowable'));
  const items: Omit<ChecklistItem, 'current'>[] = [
    { id: 'roster', label: 'Load the roster (8 to 24 players)', done: roster.length >= 8 && roster.length <= 24 },
    { id: 'teams', label: 'Set the teams', done: teamsOk },
    { id: 'questions', label: 'Fill the 11 question slots', done: qs.every((q) => q != null) },
    { id: 'mix', label: 'Check the knowable mix in each round', done: qs.every((q) => q != null) && mixOk },
    { id: 'rehearsal', label: 'Run a rehearsal', done: opts?.rehearsalDone === true || state.isRehearsal },
    { id: 'publish', label: 'Publish the briefings', done: state.status !== 'setup' },
    {
      id: 'links',
      label: 'Send everyone their link',
      done: state.status !== 'setup' && roster.length > 0 && roster.every((p) => p.briefingOpenedAt != null || p.joinedAt != null),
    },
  ];
  const firstOpen = items.findIndex((i) => !i.done);
  return items.map((i, idx) => ({ ...i, current: idx === firstOpen }));
}

function waitingNames(state: GameState): string[] {
  const ph = state.phase;
  if (!ph) return [];
  const active = state.players.filter((p) => p.status === 'active');
  switch (ph.phase) {
    case 'ROLES':
      return active.filter((p) => p.roleConfirmedAt == null).map((p) => p.name);
    case 'QUESTION_ANSWER':
      return active.filter((p) => !state.answers.some((a) => a.playerId === p.id && a.questionIndex === ph.questionIndex)).map((p) => p.name);
    case 'TABLE_VOTE':
    case 'TABLE_REVOTE':
    case 'VOTE_GRACE':
      return missingVoters(state, ph.table!, openStage(ph)!).map((p) => p.name);
    case 'TABLE_SUCCESSOR':
      return namings(state, ph.table!)
        .filter((tt) => tt.successor.chosenId == null)
        .map((tt) => playerById(state, tt.successor.byId)?.name ?? '');
    case 'FINAL_DECISION': {
      const rec = tableRecord(state, 3);
      const teams = new Set((rec?.teams ?? []).filter((t) => t.eligible).map((t) => t.teamId));
      return active.filter((p) => teams.has(p.teamId) && !state.finalDecisions.some((d) => d.playerId === p.id)).map((p) => p.name);
    }
    case 'SPLITSTEAL_CHOOSE': {
      const ids = new Set(eligibleChoosers(state));
      return active.filter((p) => ids.has(p.id) && !state.splitSteal?.picks.some((x) => x.playerId === p.id)).map((p) => p.name);
    }
    case 'TIEBREAK_QUESTION': {
      const ids = new Set(eligibleGuessers(state));
      return active.filter((p) => ids.has(p.id) && !state.tiebreak?.guesses.some((g) => g.playerId === p.id)).map((p) => p.name);
    }
    default:
      return [];
  }
}

function nowLine(state: GameState, now: Ms): string {
  if (state.status === 'setup') return 'Setting up';
  if (state.status === 'published') return 'Briefings published';
  const ph = state.phase;
  if (!ph) return 'Setting up';
  const left = clock(remaining(state, now));
  const active = state.players.filter((p) => p.status === 'active');
  let line: string;
  switch (ph.phase) {
    case 'LOBBY': {
      const roster = state.players.filter((p) => p.status !== 'removed');
      line = `Lobby: ${roster.filter((p) => p.joinedAt != null).length} of ${roster.length} phones joined`;
      break;
    }
    case 'BRIEFING':
      line = `Briefing: ${left} left`;
      break;
    case 'ROLES':
      line = `Role check: ${active.filter((p) => p.roleConfirmedAt != null).length} of ${active.length} confirmed`;
      break;
    case 'NEXT_UP':
      line = `Next up card: ${nextUpLabel(state, ph.nextUp!)}`;
      break;
    case 'EYES_DOWN':
      line = `Eyes down for round ${ph.round ?? 1}, ${left}`;
      break;
    case 'QUESTION_DISCUSS':
      line = `Question ${ph.questionIndex! + 1} of 11, discuss, ${left}`;
      break;
    case 'QUESTION_ANSWER': {
      const n = active.filter((p) => state.answers.some((a) => a.playerId === p.id && a.questionIndex === ph.questionIndex)).length;
      line = `Answers open, ${n} of ${active.length} in, ${left}`;
      break;
    }
    case 'QUESTION_REVEAL':
      line = `Reveal of question ${ph.questionIndex! + 1}, ${left}`;
      break;
    case 'TABLE_DISCUSS':
      line = ph.table === 3 ? `Final vote discussion, ${left}` : `Round table ${ph.table}, ${left}`;
      break;
    case 'TABLE_VOTE':
    case 'TABLE_REVOTE':
    case 'VOTE_GRACE': {
      const waiting = waitingNames(state);
      const stage = openStage(ph)!;
      const all = requiredVoters(state, ph.table!, stage).length;
      line =
        ph.phase === 'VOTE_GRACE'
          ? `Last chance to vote for ${listText(waiting) || 'nobody'}, ${left}`
          : `${stage === 'main' ? 'Voting' : 'Revote'}: ${all - waiting.length} of ${all}, ${left}`;
      break;
    }
    case 'TABLE_SUCCESSOR':
      line = `A banished traitor is naming a successor, ${left}`;
      break;
    case 'ROLE_CHECK':
      line = `Everyone checks their role, ${left}`;
      break;
    case 'TABLE_REVEAL': {
      const b = ph.tableBeats?.[ph.beatIndex ?? 0];
      const team = state.teams.find((t) => t.id === b?.teamId)?.name;
      line = `Verdicts, round table ${ph.table}: ${b?.kind.toLowerCase() ?? 'intro'}${team ? ` (${team})` : ''}`;
      break;
    }
    case 'FINAL_DECISION': {
      const waiting = waitingNames(state).length;
      const chosen = state.finalDecisions.length;
      line = `End or banish: ${chosen} of ${chosen + waiting} chosen, ${left}`;
      break;
    }
    case 'FINAL_DECISION_REVEAL':
      line = "Revealing each team's choice";
      break;
    case 'FINALE': {
      const b = ph.finaleBeats?.[ph.beatIndex ?? 0];
      const team = state.teams.find((t) => t.id === b?.teamId)?.name;
      if (b?.kind === 'TARGET') line = 'Finale: the pot against the target';
      else if (b?.kind === 'PLAYER_ROLE') line = `Finale: revealing ${playerById(state, b.playerId ?? '')?.name ?? 'a player'}'s role`;
      else line = `Finale: ${b?.kind.toLowerCase() ?? 'intro'}${team ? ` (${team})` : ''}`;
      break;
    }
    case 'TIEBREAK_QUESTION': {
      const ids = eligibleGuessers(state);
      const n = ids.filter((id) => state.tiebreak?.guesses.some((g) => g.playerId === id)).length;
      line = `Tie-break: ${n} of ${ids.length} guesses in, ${left}`;
      break;
    }
    case 'SPLITSTEAL_TALK':
      line = `Split or steal: talking, ${left}`;
      break;
    case 'SPLITSTEAL_CHOOSE': {
      const ids = eligibleChoosers(state);
      const n = ids.filter((id) => state.splitSteal?.picks.some((x) => x.playerId === id)).length;
      line = `Split or steal: ${n} of ${ids.length} locked in, ${left}`;
      break;
    }
    case 'SPLITSTEAL_REVEAL': {
      const b = ph.splitStealBeats?.[ph.beatIndex ?? 0];
      line = `Split or steal reveal: ${b?.kind.toLowerCase() ?? 'jackpot'}`;
      break;
    }
    case 'TIEBREAK_REVEAL': {
      const b = ph.tiebreakBeats?.[ph.beatIndex ?? 0];
      line = `Tie-break reveal: ${b?.kind.toLowerCase() ?? 'answer'}`;
      break;
    }
    case 'ENDED':
      return 'Game over';
  }
  if (ph.pausedAt != null) line += ' (paused)';
  else if (ph.waitingForHost) line += ' (waiting for you)';
  return line;
}

function messages(state: GameState, now: Ms, fixId: string | null, lateText: string | null): CoachMessage[] {
  const out: CoachMessage[] = [];
  const roster = state.players.filter((p) => p.status !== 'removed');
  const traitors = roster.filter((p) => p.role === 'traitor');
  const ph = state.phase;
  const house = isHouse(state);
  if (!house && (state.status === 'published' || state.status === 'lobby')) {
    const unopened = roster.filter((p) => p.briefingOpenedAt == null && p.joinedAt == null);
    if (unopened.length > 0) {
      const briefed = traitors.filter((p) => p.briefingOpenedAt != null).length;
      out.push({
        id: 'links-unopened',
        severity: 'info',
        text: `${unopened.length} of ${roster.length} players have not opened their link: ${listText(unopened.map((p) => p.name))}. Traitors briefed: ${briefed} of ${traitors.length}. Send everyone a reminder.`,
        dismissable: false,
        actions: [],
      });
    }
  }
  if ((state.status === 'lobby' || state.status === 'in_game') && !(state.screenLastSeenAt != null && now - state.screenLastSeenAt < 40_000)) {
    out.push({
      id: 'open-screen',
      severity: 'action',
      text: 'Open the big screen on the TV.',
      dismissable: true,
      actions: [{ kind: 'link', label: 'Open the big screen', href: `/screen/${state.screenToken}` }],
    });
  }
  if (house && state.status === 'lobby') {
    const missing = state.players.filter((x) => x.status === 'active' && x.joinedAt == null && !x.isBot);
    if (missing.length > 0) {
      const names = listText(missing.map((p) => p.name));
      out.push({
        id: 'missing-players',
        severity: 'action',
        text: `${names} ${missing.length === 1 ? 'has' : 'have'} not joined yet. Starting without them takes ${missing.length === 1 ? 'that name' : 'those names'} off the table.`,
        dismissable: true,
        actions: [{ kind: 'host_action', label: 'Start without them', action: { type: 'start', force: true } }],
      });
    }
  }
  if (!house && state.status === 'lobby') {
    const missing = state.players.filter((x) => x.status === 'active' && x.joinedAt == null);
    if (missing.length > 0) {
      const gone = new Set(missing.map((p) => p.id));
      const sizes = state.teams.map((t) => {
        const n = state.players.filter((x) => x.teamId === t.id && x.status === 'active' && !gone.has(x.id)).length;
        return `${t.name} ${n}`;
      });
      const tCount = traitors.filter((x) => !gone.has(x.id)).length;
      const names = listText(missing.map((p) => p.name));
      const one = missing.length === 1;
      out.push({
        id: 'missing-players',
        severity: 'action',
        text: `${names} ${one ? 'has' : 'have'} not joined. Wait for them, remove ${one ? 'them' : 'any who are not coming'}, or start anyway: anyone not removed stays in their team, can still join from their link, and scores nothing until they do. If you remove ${one ? 'them' : 'all of them'}: ${sizes.join(', ')}; ${tCount} traitor${tCount === 1 ? '' : 's'}.`,
        dismissable: true,
        actions: [
          { kind: 'host_action', label: 'Start anyway', action: { type: 'start', force: true } },
          ...missing.map((p) => ({
            kind: 'host_action' as const,
            label: `Remove ${p.name}`,
            action: { type: 'remove_player' as const, playerId: p.id },
          })),
        ],
      });
    }
  }
  for (const j of state.joinRequests.filter((x) => x.status === 'pending')) {
    const p = playerById(state, j.playerId);
    out.push({
      id: `rejoin:${j.id}`,
      severity: 'action',
      text: `${p?.name ?? 'A player'} wants to join on a new phone.`,
      dismissable: true,
      actions: [
        { kind: 'host_action', label: 'Approve', action: { type: 'approve_rejoin', requestId: j.id } },
        { kind: 'host_action', label: 'Reject', action: { type: 'reject_rejoin', requestId: j.id } },
      ],
    });
  }
  if (state.status === 'in_game') {
    for (const p of state.players) {
      if (p.status !== 'active' || p.joinedAt == null || isConnected(p, now)) continue;
      if (p.isBot && p.activeDeviceId == null) continue;
      out.push({
        id: `disconnected:${p.id}`,
        severity: 'problem',
        text: `${p.name}'s phone is not connected. Ask ${p.name} to reopen their link.`,
        dismissable: true,
        actions: [],
      });
    }
    for (const t of state.teams) {
      const living = state.players.filter((p) => p.teamId === t.id && p.status === 'active').length;
      if (house && living <= 4) {
        out.push({
          id: `too-few:${t.id}`,
          severity: 'info',
          text: `Only ${living} players are left at the table, so there will be no more votes.`,
          dismissable: false,
          actions: [],
        });
      } else if (!house && living === 2) {
        out.push({
          id: `two-left:${t.id}`,
          severity: 'info',
          text: `${t.name} can no longer vote and will sit out round tables.`,
          dismissable: false,
          actions: [],
        });
      }
    }
  }
  const early = state.status === 'lobby' || (state.status === 'in_game' && (ph?.phase === 'BRIEFING' || ph?.phase === 'ROLES'));
  const drawn = !rolesAtStart(state) || state.status === 'in_game';
  if (!house && drawn && early && traitors.length < 2) {
    out.push({
      id: 'traitor-short',
      severity: 'action',
      text: `Only ${traitors.length} traitor${traitors.length === 1 ? ' is' : 's are'} in the game. Consider appointing a replacement.`,
      dismissable: true,
      actions: [{ kind: 'host_action', label: 'Appoint a replacement traitor', action: { type: 'appoint_replacement_traitor' } }],
    });
  }
  if (lateText) {
    out.push({
      id: 'late',
      severity: 'problem',
      text: lateText,
      dismissable: true,
      actions: fixId ? [{ kind: 'host_action', label: 'Apply the fix', action: { type: 'apply_coach_fix', fixId } }] : [],
    });
  }
  if (state.status === 'ended') {
    out.push({
      id: 'after-game',
      severity: 'action',
      text: 'Announce the winner and best detective, export the results, then delete the session data.',
      dismissable: true,
      actions: [{ kind: 'link', label: 'Download results (CSV)', href: `/api/host/sessions/${state.id}/results.csv` }],
    });
  }
  return out.filter((m) => !state.coachDismissed.includes(m.id));
}

function forYourEyes(state: GameState, now: Ms): string[] {
  const ph = state.phase;
  const out: string[] = [];
  if (state.status === 'lobby' && !isHouse(state) && !rolesAtStart(state)) {
    const traitors = state.players.filter((p) => p.status !== 'removed' && p.role === 'traitor');
    if (traitors.length < 2) {
      out.push(`Only ${traitors.length} traitor${traitors.length === 1 ? ' is' : 's are'} here. Consider appointing a replacement.`);
    }
    const missing = state.players.filter((p) => p.status === 'active' && p.joinedAt == null);
    if (missing.length) out.push(`Not joined: ${listText(missing.map((p) => p.name))}.`);
  }
  if (!ph || state.status !== 'in_game') return out;
  const waiting = waitingNames(state);
  if (ph.phase === 'QUESTION_ANSWER') {
    const left = remaining(state, now);
    if (left != null && left <= 5000 && waiting.length) out.push(`Not answered: ${listText(waiting)}.`);
  } else if (waiting.length) {
    const what =
      ph.phase === 'ROLES' ? 'Not confirmed' : ph.phase === 'TIEBREAK_QUESTION' ? 'Not guessed' : ph.phase === 'FINAL_DECISION' || ph.phase === 'SPLITSTEAL_CHOOSE' || ph.phase === 'TABLE_SUCCESSOR' ? 'Not chosen' : openStage(ph) ? 'Not voted' : null;
    if (what) out.push(`${what}: ${listText(waiting)}.`);
  }
  return out;
}

const EVERYONE_IN_NEXT = 'Everyone is in. Skip to the answer, or let the timer run';

function nextLine(state: GameState, opts?: { rehearsalDone?: boolean }): { next: string; needsHost: boolean } {
  if (state.status === 'setup' || state.status === 'published') {
    const items = checklist(state, opts);
    const cur = items.find((i) => i.current);
    if (cur) return { next: cur.label, needsHost: true };
    return { next: 'Open the lobby when you reach the venue', needsHost: true };
  }
  const ph = state.phase!;
  if (ph.phase === 'LOBBY') return { next: 'Press Start when the room is ready', needsHost: true };
  if (ph.phase === 'ENDED') return { next: 'Export results, then delete the session', needsHost: true };
  const label = describeNext(state) ?? 'Continue';
  const waits = ph.waitingForHost || ph.endsAt == null;
  if (waits) return { next: `Press Next: ${label}`, needsHost: true };
  if (ph.pausedAt != null) return { next: `Paused. Resume, then: ${label}`, needsHost: true };
  if (everyoneIn(state)) return { next: EVERYONE_IN_NEXT, needsHost: false };
  return { next: `${label} (automatic)`, needsHost: false };
}

/** Steps whose next label could hint at hidden inputs (a tie, who has acted): the host's phone gets a plain one. */
const PLAIN_NEXT: Partial<Record<string, string>> = {
  ROLES: 'Start eyes down',
  QUESTION_ANSWER: 'Reveal the answer',
  TABLE_VOTE: 'Close the vote',
  TABLE_REVOTE: 'Close the revote',
  VOTE_GRACE: 'Let the game vote for them',
  FINAL_DECISION: 'Reveal the choice',
};

/** Next-button label safe for a playing host (TECH_SPEC 17.5). */
export function safeNextLabel(state: GameState): string | null {
  const ph = state.phase;
  if (!ph) return null;
  if (state.status === 'lobby' && ph.phase === 'LOBBY') return 'Start the game';
  return PLAIN_NEXT[ph.phase] ?? describeNext(state);
}

/**
 * The coach on a playing host's phone: now, next and say-this, plus only the names of players
 * who have not yet acted. Nothing else private.
 */
export function hostPhoneCoach(state: GameState, now: Ms): { now: string; next: string; sayThis: string[]; waiting: string[] } {
  let next: string;
  if (state.status === 'setup') next = 'Open the lobby from the console';
  else if (state.status === 'ended') next = 'The game is over';
  else if (state.phase?.phase === 'LOBBY') {
    const check = houseStartCheck(state);
    next = check.ok ? 'Press Start when everyone is in' : check.problems[0];
  } else {
    const ph = state.phase!;
    const label = safeNextLabel(state) ?? 'Continue';
    if (ph.waitingForHost || ph.endsAt == null) next = `Press Next: ${label}`;
    else if (ph.pausedAt != null) next = `Paused. Resume, then: ${label}`;
    else if (everyoneIn(state)) next = EVERYONE_IN_NEXT;
    else next = `${label} (automatic)`;
  }
  return {
    now: nowLine(state, now),
    next,
    sayThis: sayThis(screenView(state, now)),
    waiting: state.status === 'in_game' ? waitingNames(state) : [],
  };
}

export function coach(state: GameState, now: Ms, opts?: { rehearsalDone?: boolean }): CoachOutput {
  const projection = projectRun(state, now);
  const fix = projection?.status === 'late' ? computeFix(state, now) : null;
  let lateText: string | null = null;
  if (projection?.status === 'late') {
    const mins = (projection.projectedRunSeconds / 60).toFixed(1);
    lateText = `Running late: projected ${mins} minutes against a ${state.settings.targetRunMinutes}-minute target.${fix ? ` Suggested fix: ${fix.label}.` : ''}`;
  }
  const { next, needsHost } = nextLine(state, opts);
  const inSetup = state.status === 'setup' || state.status === 'published';
  return {
    now: nowLine(state, now),
    next,
    nextNeedsHost: needsHost,
    sayThis: sayThis(screenView(state, now)),
    forYourEyes: forYourEyes(state, now),
    messages: messages(state, now, fix?.id ?? null, lateText),
    checklist: inSetup ? checklist(state, opts) : null,
    projection,
    fix,
  };
}


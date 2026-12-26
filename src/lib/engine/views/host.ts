import type { GameState, HostPlayer, HostView, LivePanel, Ms } from '@/lib/types';
import { originsOf } from '../origins';
import { OPTION_LETTERS } from '@/lib/types';
import { defaultRulesFor } from '@/lib/rules';
import { TIEBREAK_QUESTIONS } from '@/lib/questions/tiebreak';
import { eligibleGuessers } from '../tiebreak';
import { eligibleChoosers } from '../splitsteal';
import { canUndo, undoStatus } from '../actions';
import { coach, hostPhoneCoach, safeNextLabel } from '../coach';
import { houseSource, houseStartCheck } from '../house';
import { display } from '../fraction';
import { describeNext, everyoneIn } from '../phases';
import {
  defaultTeamCount,
  defaultTraitorCount,
  effectiveTeamCount,
  effectiveTraitorCount,
  publishCheck,
  rosterPlayers,
  startCheck,
} from '../setup';
import { clone, isConnected, isHouse, listText } from '../util';
import { openStage, requiredVoters, tableRecord } from '../votes';
import { namings } from '../successor';
import { timerOf } from './common';
import { voteLabel } from './screen';

function livePanel(state: GameState): LivePanel {
  const empty: LivePanel = { kind: null, done: [], waiting: [], liveCorrect: null, liveSpread: null };
  const ph = state.phase;
  if (!ph || state.status !== 'in_game') return empty;
  const active = state.players.filter((p) => p.status === 'active');
  const split = (
    group: typeof active,
    detail: (id: string) => string | null | undefined,
  ): Pick<LivePanel, 'done' | 'waiting'> => {
    const done: LivePanel['done'] = [];
    const waiting: LivePanel['waiting'] = [];
    for (const p of group) {
      const d = detail(p.id);
      if (d !== undefined) done.push({ playerId: p.id, name: p.name, teamId: p.teamId, detail: d });
      else waiting.push({ playerId: p.id, name: p.name, teamId: p.teamId });
    }
    return { done, waiting };
  };
  switch (ph.phase) {
    case 'ROLES':
      return { kind: 'roles', ...split(active, (id) => (active.find((p) => p.id === id)!.roleConfirmedAt != null ? null : undefined)), liveCorrect: null, liveSpread: null };
    case 'SPLITSTEAL_CHOOSE': {
      const ss = state.splitSteal;
      const ids = new Set(eligibleChoosers(state));
      return {
        kind: 'decisions',
        ...split(
          active.filter((p) => ids.has(p.id)),
          (id) => ss?.picks.find((x) => x.playerId === id)?.choice,
        ),
        liveCorrect: null,
        liveSpread: null,
      };
    }
    case 'TIEBREAK_QUESTION': {
      const tb = state.tiebreak;
      const ids = new Set(eligibleGuessers(state));
      return {
        kind: 'answers',
        ...split(
          active.filter((p) => ids.has(p.id)),
          (id) => {
            const g = tb?.guesses.find((x) => x.playerId === id);
            return g ? String(g.value) : undefined;
          },
        ),
        liveCorrect: null,
        liveSpread: null,
      };
    }
    case 'TABLE_SUCCESSOR': {
      const open = new Map(namings(state, ph.table!).map((tt) => [tt.successor.byId, tt.successor] as const));
      return {
        kind: 'decisions',
        ...split(
          state.players.filter((p) => open.has(p.id)),
          (id) => {
            const c = open.get(id)?.chosenId;
            return c ? voteLabel(state, c) : undefined;
          },
        ),
        liveCorrect: null,
        liveSpread: null,
      };
    }
    case 'QUESTION_DISCUSS':
    case 'QUESTION_ANSWER': {
      const i = ph.questionIndex!;
      const ans = (id: string) => state.answers.find((a) => a.playerId === id && a.questionIndex === i);
      return {
        kind: 'answers',
        ...split(active, (id) => {
          const a = ans(id);
          return a ? OPTION_LETTERS[a.option] : undefined;
        }),
        liveCorrect: state.teams.map((t) => {
          const living = active.filter((p) => p.teamId === t.id);
          return { teamId: t.id, correct: living.filter((p) => ans(p.id)?.correct).length, living: living.length };
        }),
        liveSpread: state.teams.map((t) => {
          const spread = { A: 0, B: 0, C: 0, D: 0, none: 0 };
          for (const p of active.filter((x) => x.teamId === t.id)) {
            const a = ans(p.id);
            if (a) spread[OPTION_LETTERS[a.option]] += 1;
            else spread.none += 1;
          }
          return { teamId: t.id, spread };
        }),
      };
    }
    case 'TABLE_VOTE':
    case 'TABLE_REVOTE':
    case 'VOTE_GRACE': {
      const stage = openStage(ph)!;
      return {
        kind: 'votes',
        ...split(
          requiredVoters(state, ph.table!, stage),
          (id) => {
            const v = state.votes.find((x) => x.playerId === id && x.table === ph.table && x.stage === stage);
            return v ? voteLabel(state, v.target) : undefined;
          },
        ),
        liveCorrect: null,
        liveSpread: null,
      };
    }
    case 'FINAL_DECISION': {
      const rec = tableRecord(state, 3);
      const teams = new Set((rec?.teams ?? []).filter((tt) => tt.eligible).map((tt) => tt.teamId));
      return {
        kind: 'decisions',
        ...split(
          active.filter((p) => teams.has(p.teamId)),
          (id) => state.finalDecisions.find((d) => d.playerId === id)?.choice,
        ),
        liveCorrect: null,
        liveSpread: null,
      };
    }
    default:
      return empty;
  }
}

/**
 * House party, real game, before ENDED: the console may sit in front of a playing host, so it
 * gets no hidden data at all (TECH_SPEC 17.5). Applied over the full view, field by field.
 */
function redact(view: HostView, state: GameState, now: Ms): HostView {
  const ph = view.phase;
  const waiting = hostPhoneCoach(state, now).waiting;
  const blank = Array.from({ length: view.slots.length }, () => null);
  return {
    ...view,
    redacted: true,
    // No private links either: opening a player's phone would show their role and eyes-down answers.
    players: view.players.map((p) => ({ ...p, role: null, replacementTraitor: false, personalPath: null, recruited: false })),
    questionPool: [],
    slots: blank,
    playQuestions: null,
    currentQuestion: null,
    traitorsBriefed: { opened: 0, total: 0 },
    // Beats still to come would show whether someone is about to be banished.
    phase: ph
      ? {
          ...ph,
          tableBeats: ph.tableBeats ? ph.tableBeats.slice(0, (ph.beatIndex ?? 0) + 1) : null,
          finaleBeats: ph.finaleBeats ? ph.finaleBeats.map((b) => ({ ...b })) : null,
        }
      : null,
    live: {
      kind: view.live.kind,
      done: view.live.done.map((d) => ({ playerId: d.playerId, name: d.name, teamId: d.teamId, detail: null })),
      waiting: view.live.waiting,
      liveCorrect: null,
      liveSpread: null,
    },
    answers: [],
    votes: [],
    finalDecisions: [],
    juryPicks: [],
    tables: [],
    finalResults: null,
    nextLabel: safeNextLabel(state),
    coach: {
      ...view.coach,
      next: hostPhoneCoach(state, now).next,
      forYourEyes: waiting.length > 0 ? [`Still to act: ${listText(waiting)}.`] : [],
    },
    tiebreakQuestion: null,
    tiebreak: null,
    tiebreakBank: [],
    splitSteal: null,
    log: [],
  };
}

export function hostView(state: GameState, now: Ms, opts?: { rehearsalDone?: boolean }): HostView {
  const full = fullHostView(state, now, opts);
  if (!isHouse(state)) return full;
  const view: HostView = {
    ...full,
    mode: 'house',
    redacted: false,
    houseSource: clone(houseSource(state)),
    hostPin: state.hostPin ?? null,
    startCheck: houseStartCheck(state),
    players: full.players.map((p) => ({ ...p, isHost: state.players.find((x) => x.id === p.id)?.isHost === true })),
  };
  return !state.isRehearsal && state.status !== 'ended' ? redact(view, state, now) : view;
}

function fullHostView(state: GameState, now: Ms, opts?: { rehearsalDone?: boolean }): HostView {
  const ph = state.phase;
  const roster = state.players.filter((p) => p.status !== 'removed');
  const traitors = roster.filter((p) => p.role === 'traitor');
  const players: HostPlayer[] = state.players.map((p) => ({
    id: p.id,
    name: p.name,
    teamId: p.teamId,
    role: p.role,
    status: p.status,
    personalPath: p.token ? `/play/${p.token}` : null,
    briefingOpenedAt: p.briefingOpenedAt,
    joinedAt: p.joinedAt,
    connected: isConnected(p, now),
    lastSeenAt: p.lastSeenAt,
    roleConfirmed: p.roleConfirmedAt != null,
    addedLate: p.addedLate,
    replacementTraitor: p.replacementTraitor,
    isBot: p.isBot,
    autoPlay: p.isBot && p.autoPlay !== false,
    banishedAtTable: p.banishedAtTable,
    recruited: p.recruitedAt != null,
  }));
  const timed = state.status === 'in_game' && ph != null && ph.endsAt != null;
  return {
    kind: 'host',
    rev: state.rev,
    serverNow: now,
    session: {
      id: state.id,
      name: state.name,
      status: state.status,
      joinCode: state.joinCode,
      screenPath: `/screen/${state.screenToken}`,
      isRehearsal: state.isRehearsal,
      screenConnected: state.screenLastSeenAt != null && now - state.screenLastSeenAt < 40_000,
      createdAt: state.createdAt,
      lobbyOpenedAt: state.lobbyOpenedAt,
      startedAt: state.startedAt,
      endedAt: state.endedAt,
    },
    origins: clone(originsOf(state)),
    replay: state.replay ? { sessionId: state.replay.sessionId } : null,
    settings: clone(state.settings),
    effective: {
      teamCount: effectiveTeamCount(state),
      traitorCount: effectiveTraitorCount(state),
      defaultTeamCount: defaultTeamCount(rosterPlayers(state).length),
      defaultTraitorCount: defaultTraitorCount(rosterPlayers(state).length),
    },
    rulesTemplate: clone(state.rulesTemplate ?? defaultRulesFor(state)),
    rulesIsDefault: state.rulesTemplate == null,
    players,
    teams: state.teams.map((t) => {
      const members = state.players.filter((p) => p.teamId === t.id);
      return {
        id: t.id,
        name: t.name,
        colour: t.colour,
        startingSize: t.startingSize,
        pot: { num: t.pot.num, den: t.pot.den },
        potDisplay: display(t.pot),
        living: members.filter((p) => p.status === 'active').length,
        memberIds: members.map((p) => p.id),
      };
    }),
    questionPool: clone(state.questionPool),
    slots: state.slots.slice(),
    questionsLocked: state.status !== 'setup',
    playQuestions: state.playQuestions ? clone(state.playQuestions) : null,
    publish: state.publish ? clone(state.publish) : null,
    publicTraitorCount: state.publicTraitorCount,
    traitorsBriefed: { opened: traitors.filter((p) => p.briefingOpenedAt != null).length, total: traitors.length },
    linksOpened: { opened: roster.filter((p) => p.briefingOpenedAt != null).length, total: roster.length },
    phase: ph ? clone(ph) : null,
    timer: timerOf(state),
    currentQuestion:
      ph && ph.questionIndex != null && state.playQuestions ? clone(state.playQuestions[ph.questionIndex]) : null,
    live: livePanel(state),
    answers: clone(state.answers),
    votes: clone(state.votes),
    finalDecisions: clone(state.finalDecisions),
    juryPicks: clone(state.juryPicks),
    questionResults: clone(state.questionResults),
    tables: clone(state.tables),
    finalResults: state.finalResults ? clone(state.finalResults) : null,
    joinRequests: state.joinRequests
      .slice()
      .sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || b.createdAt - a.createdAt)
      .map((j) => ({
        id: j.id,
        playerId: j.playerId,
        deviceId: j.deviceId,
        createdAt: j.createdAt,
        status: j.status,
        decidedAt: j.decidedAt,
        deviceLabel: j.deviceLabel ?? null,
        seenBefore: j.seenBefore ?? false,
      })),
    nextLabel: describeNext(state),
    canUndo: canUndo(state),
    undoBlockedReason: undoStatus(state).reason,
    canPause: timed && ph!.pausedAt == null && !ph!.waitingForHost,
    everyoneIn: everyoneIn(state),
    canResume: state.status === 'in_game' && ph != null && ph.pausedAt != null,
    publishCheck: publishCheck(state),
    startCheck: startCheck(state),
    coach: coach(state, now, opts),
    tiebreakQuestion: state.tiebreakQuestion ? clone(state.tiebreakQuestion) : null,
    tiebreak: state.tiebreak ? clone(state.tiebreak) : null,
    tiebreakBank: clone(TIEBREAK_QUESTIONS),
    splitSteal: state.splitSteal ? clone(state.splitSteal) : null,
    log: clone(state.log.slice(-200)),
  };
}

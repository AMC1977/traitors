import type {
  TableNo,
  VoteStage,
  GameState,
  HostPanel,
  JuryPanel,
  Ms,
  Player,
  PlayerResultPublic,
  PlayerScreen,
  PlayerView,
  PublicTeam,
  Role,
} from '@/lib/types';
import { display } from '../fraction';
import { everyoneIn, nextUpLabel, tiebreakPending } from '../phases';
import { splitStealPending } from '../splitsteal';
import { effectiveTraitorCount } from '../setup';
import { isRevoting, offeredOptions, openStage, shownTally, tableRecord } from '../votes';
import { predictionOptions, predictionTable, windowOpen } from '../playerActions';
import { namings, successorOptions } from '../successor';
import { hostPhoneCoach, safeNextLabel } from '../coach';
import { playerRecord, publicAwards, recordLine } from '../awards';
import { houseStartCheck } from '../house';
import { isConnected, usesEyesDown } from '../util';
import {
  aidIndex,
  beatIndexOf,
  briefingQuestions,
  remainingBriefing,
  ownRole,
  publicDetective,
  publicLeaderboard,
  publicMaxPicks,
  publicRole,
  publicSpread,
  publicTeams,
  splitStealOutcomeShown,
  splitStealPartyRows,
  splitStealRevealRows,
  splitStealWinnerLabels,
  reached,
  tiebreakRevealParties,
  tiebreakWinnerLabels,
  revealedCorrectIndex,
  teamHistory,
  timerOf,
  eyesDownMarks,
  eyesDownQuestions,
  houseHeader,
  isHouseState,
  publicHouseResult,
} from './common';
import { voteLabel } from './screen';

export const HOW_TO_WIN: Record<Role, string> = {
  faithful: 'You are faithful. Score well, and find your traitor before the end.',
  traitor: "You are a traitor. You know the answers. Survive to the end and your team's pot is yours.",
};

/** What a successor reads at their role check. The heading above it says "You are now a traitor". */
export function successorHowToWin(s: GameState): string {
  const tick = s.settings.traitorTick ?? 'always';
  const how = tick === 'always' ? 'A green tick marks each right answer. ' : tick === 'hold' ? 'Hold each question to see a green tick on the right answer. ' : '';
  return `You are now a traitor. ${how}Survive to the end and the pot is yours.`;
}

export const HOUSE_HOW_TO_WIN: Record<Role, string> = {
  faithful: 'You are faithful. Use what the traitors know, get the pot to the target, then find them before the end.',
  traitor: 'You are a traitor. You will see the answers before each round. Get the pot to the target, survive to the end, and it is yours.',
};

function houseResult(state: GameState, me: Player, role: Role): PlayerResultPublic {
  const fr = state.finalResults;
  const h = fr?.house;
  const r = fr?.players.find((x) => x.playerId === me.id);
  const holds = r ? r.display : 0;
  const won = r?.won ?? false;
  const detectiveWinner = fr?.detective.awarded === true && fr.detective.winnerId === me.id;
  let line: string;
  if (me.status === 'watcher') line = 'You watched this game.';
  else if (!h) line = '';
  else if (h.outcome === 'short') line = `The pot reached ${h.potDisplay}, short of the ${h.target} target. Nobody wins.`;
  else if (won && role === 'traitor') line = h.winnerIds.length > 1 ? `You survived and split the pot. You hold ${holds}. You won!` : `You survived and took the pot. You hold ${holds}. You won!`;
  else if (won) line = `Every traitor was caught. The faithful share the pot of ${holds}. You won!`;
  else if (role === 'traitor') line = 'You were banished, so you hold nothing.';
  else line = 'The pot reached the target, but a traitor survived and took it.';
  const record = me.status === 'watcher' ? null : playerRecord(state, me.id);
  if (record && !won) line += ` ${recordLine(record)}`;
  return { role, holdsDisplay: holds, rank: r?.rank ?? null, won, line, bestDetective: detectiveWinner, record };
}

function myResult(state: GameState, me: Player, role: Role): PlayerResultPublic {
  if (isHouseState(state)) return houseResult(state, me, role);
  const fr = state.finalResults;
  const r = fr?.players.find((x) => x.playerId === me.id);
  const holds = r ? r.display : 0;
  const detectiveWinner = fr?.detective.awarded === true && fr.detective.winnerId === me.id;
  const tf = fr?.teams.find((t) => t.teamId === me.teamId);
  let line: string;
  if (me.status === 'watcher') line = 'You watched this game.';
  else if (r?.rank == null) {
    if (role === 'traitor') line = 'You were banished, so you hold nothing.';
    else if (tf && tf.livingTraitorIds.length > 0) line = 'A traitor stole your team\'s pot. You hold nothing.';
    else line = 'You hold nothing.';
  } else if (role === 'traitor') {
    line = (tf?.livingTraitorIds.length ?? 1) > 1 ? `You split your team's pot. You hold ${holds}.` : `You stole your team's pot. You hold ${holds}.`;
  } else {
    line = `Your team finished clean. You share ${holds}.`;
  }
  const tiePending = (tiebreakPending(state) || splitStealPending(state)) && r?.rank === 1;
  if (tiePending) line += ' You are tied for first: a tie-break question decides it.';
  else if (r?.won) line += ' You won!';
  const won = tiePending ? false : r?.won ?? false;
  // MODIFICATIONS 9: nobody leaves with just "You hold nothing": add their own record.
  const record = me.status === 'watcher' ? null : playerRecord(state, me.id);
  if (record && !won) line += ` ${recordLine(record)}`;
  return { role, holdsDisplay: holds, rank: r?.rank ?? null, won, line, bestDetective: detectiveWinner, record };
}

/** Own vote only: who the game voted for on this player's behalf, if it had to. */
function gameVote(state: GameState, playerId: string, table: TableNo, stage: VoteStage): { gameVotedFor?: string } {
  const v = state.votes.find((x) => x.playerId === playerId && x.table === table && x.stage === stage && x.byGame);
  return v ? { gameVotedFor: voteLabel(state, v.target) } : {};
}

function screenFor(state: GameState, me: Player, now: Ms): PlayerScreen {
  if (me.status === 'removed') return { type: 'removed' };
  const team = state.teams.find((t) => t.id === me.teamId);
  const role: Role = ownRole(state, me.id) ?? 'faithful';
  const teammateNames = state.players
    .filter((p) => p.teamId === me.teamId && p.id !== me.id && p.status !== 'removed')
    .map((p) => p.name);
  if (state.status === 'setup') return { type: 'withdrawn' };
  if (state.status === 'published') {
    return {
      type: 'briefing',
      // Eyes down: roles are drawn on the night, so the briefing has none yet.
      role: ownRole(state, me.id),
      teamName: team?.name ?? '',
      teamColour: team?.colour ?? '',
      teammates: teammateNames,
      traitorCount: effectiveTraitorCount(state),
      traitorBriefing:
        role === 'traitor'
          ? { questions: briefingQuestions(state), questionsChanged: state.publish?.questionsChanged ?? false }
          : null,
    };
  }
  const ph = state.phase!;
  const readOnly = me.status !== 'active';
  switch (ph.phase) {
    case 'LOBBY':
      return { type: 'lobby', teammates: teammateNames };
    case 'BRIEFING':
      return { type: 'listen', traitorCount: state.publicTraitorCount ?? 0 };
    case 'ROLES':
      return {
        type: 'role',
        role,
        howToWin: (isHouseState(state) ? HOUSE_HOW_TO_WIN : HOW_TO_WIN)[role],
        confirmed: me.roleConfirmedAt != null,
        replacementBriefing: me.replacementTraitor && role === 'traitor' ? briefingQuestions(state) : null,
      };
    case 'NEXT_UP': {
      return { type: 'nextUp', target: ph.nextUp!, label: nextUpLabel(state, ph.nextUp!) };
    }
    case 'TABLE_SUCCESSOR': {
      const mine = me.status === 'banished' ? namings(state, ph.table!).find((tt) => tt.successor.byId === me.id) : undefined;
      return {
        type: 'successor',
        table: ph.table!,
        naming: mine
          ? { options: successorOptions(state, mine.teamId).map((p) => ({ id: p.id, name: p.name })), myChoice: mine.successor.chosenId }
          : null,
      };
    }
    case 'ROLE_CHECK': {
      if (me.status !== 'active') return { type: 'roleCheck', table: ph.table!, check: null };
      // Only the player this step turned: someone already a traitor is told nothing.
      const recruited = namings(state, ph.table!).some((tt) => tt.successor.effective && tt.successor.playerId === me.id);
      // With the tick off and no eyes down, a successor's only source is the answers still to come.
      const list = recruited && state.settings.traitorTick === 'off' && !usesEyesDown(state);
      return {
        type: 'roleCheck',
        table: ph.table!,
        check: {
          role,
          howToWin: recruited ? successorHowToWin(state) : (isHouseState(state) ? HOUSE_HOW_TO_WIN : HOW_TO_WIN)[role],
          recruited,
          briefing: list ? remainingBriefing(state, ph.table! + 1) : null,
        },
      };
    }
    case 'EYES_DOWN': {
      const ed = eyesDownQuestions(state);
      const round = ed?.round ?? 1;
      if (readOnly || !ed) return { type: 'eyesDownWait', round };
      const out: Extract<PlayerScreen, { type: 'eyesDown' }> = { type: 'eyesDown', round, value: ed.value, questions: ed.questions };
      const marks = eyesDownMarks(state, me.id);
      if (marks !== undefined) out.marks = marks;
      return out;
    }
    case 'QUESTION_DISCUSS':
    case 'QUESTION_ANSWER': {
      const i = ph.questionIndex!;
      const q = state.playQuestions![i];
      const stage = ph.phase === 'QUESTION_DISCUSS' ? 'discuss' : 'answer';
      // Jurors keep answering for their own score (MODIFICATIONS 3).
      const juror = me.status === 'banished';
      const mine = readOnly && !juror ? null : state.answers.find((a) => a.playerId === me.id && a.questionIndex === i);
      const out: Extract<PlayerScreen, { type: 'question' }> = {
        type: 'question',
        number: i + 1,
        round: q.round,
        value: q.value,
        text: q.text,
        options: [q.options[0], q.options[1], q.options[2], q.options[3]],
        stage,
        canAnswer: (!readOnly || juror) && (stage === 'discuss' || windowOpen(ph, now)),
        myAnswer: mine ? mine.option : null,
        readOnly: readOnly && !juror,
      };
      if (juror) out.juryAnswer = true;
      const aid = aidIndex(state, me.id);
      if (aid !== undefined) {
        out.aidCorrectIndex = aid;
        out.aidMode = state.settings.traitorTick === 'hold' ? 'hold' : 'always';
      }
      return out;
    }
    case 'QUESTION_REVEAL': {
      const i = ph.questionIndex!;
      const q = state.playQuestions![i];
      const correctIndex = revealedCorrectIndex(state, i)!;
      const juror = me.status === 'banished';
      const mine = readOnly && !juror ? null : state.answers.find((a) => a.playerId === me.id && a.questionIndex === i);
      const res = state.questionResults.find((r) => r.questionIndex === i)?.teams.find((t) => t.teamId === me.teamId);
      return {
        type: 'questionResult',
        number: i + 1,
        round: q.round,
        text: q.text,
        options: [q.options[0], q.options[1], q.options[2], q.options[3]],
        correctIndex,
        funFact: q.funFact,
        myAnswer: mine ? mine.option : null,
        myCorrect: readOnly && !(juror && mine) ? null : mine != null && mine.option === correctIndex,
        readOnly,
        teamCorrect: res?.correct ?? 0,
        teamLiving: res?.living ?? 0,
        gainedDisplay: res ? display(res.gained) : 0,
        potDisplay: res ? display(res.potAfter) : team ? display(team.pot) : 0,
        teamSpread: res?.spread ? publicSpread(res.spread) : null,
      };
    }
    case 'TABLE_DISCUSS': {
      const tt = tableRecord(state, ph.table!)?.teams.find((x) => x.teamId === me.teamId);
      return {
        type: 'tableDiscuss',
        table: ph.table!,
        eligible: tt?.eligible ?? false,
        skipReason: tt?.skipReason ?? null,
        history: teamHistory(state, me.teamId),
      };
    }
    case 'TABLE_VOTE':
    case 'TABLE_REVOTE':
    case 'VOTE_GRACE': {
      const stage = openStage(ph)!;
      const tt = tableRecord(state, ph.table!)?.teams.find((x) => x.teamId === me.teamId);
      const voting = !readOnly && tt != null && tt.voting && (stage === 'main' || isRevoting(tt));
      const mine = state.votes.find((v) => v.playerId === me.id && v.table === ph.table && v.stage === stage);
      return {
        type: 'vote',
        table: ph.table!,
        stage,
        voting,
        skipReason: tt?.skipReason ?? null,
        options: voting && tt ? offeredOptions(tt, stage, me.id).map((o) => ({ target: o, label: voteLabel(state, o) })) : [],
        myVote: mine ? mine.target : null,
        ...(ph.phase === 'VOTE_GRACE' ? { grace: true } : {}),
        ...(stage === 'revote' ? gameVote(state, me.id, ph.table!, 'main') : {}),
      };
    }
    case 'FINAL_DECISION': {
      const tt = tableRecord(state, 3)?.teams.find((x) => x.teamId === me.teamId);
      const mine = state.finalDecisions.find((d) => d.playerId === me.id);
      return {
        type: 'finalDecision',
        eligible: !readOnly && (tt?.eligible ?? false),
        skipReason: tt?.skipReason ?? null,
        myChoice: mine ? mine.choice : null,
      };
    }
    case 'FINAL_DECISION_REVEAL': {
      const rec = tableRecord(state, 3);
      return {
        type: 'finalDecisionReveal',
        teams: state.teams.map((t) => {
          const tt = rec?.teams.find((x) => x.teamId === t.id);
          const outcome: 'end' | 'banish' | 'sits_out' = !tt || !tt.eligible ? 'sits_out' : tt.finalChoice === 'banish' ? 'banish' : 'end';
          return { teamId: t.id, name: t.name, colour: t.colour, outcome };
        }),
      };
    }
    case 'TABLE_REVEAL': {
      const tt = tableRecord(state, ph.table!)?.teams.find((x) => x.teamId === me.teamId);
      const beats = ph.tableBeats ?? [];
      const bi = ph.beatIndex ?? 0;
      const voting = tt?.voting ?? false;
      let result: Extract<PlayerScreen, { type: 'verdict' }>['result'] = null;
      if (voting && tt && reached(bi, beatIndexOf(beats, 'NAME', me.teamId))) {
        const banishedId = tt.outcome?.kind === 'banish' ? tt.outcome.playerId : null;
        const banished = banishedId ? state.players.find((p) => p.id === banishedId) : undefined;
        result = {
          tally: shownTally(tt).map((e) => ({ label: voteLabel(state, e.target), votes: e.votes })),
          banishedName: banished ? banished.name : null,
          banishedRole: banished && reached(bi, beatIndexOf(beats, 'ROLE', me.teamId)) ? publicRole(banished) : null,
          youWereBanished: banishedId === me.id,
        };
        if (reached(bi, beatIndexOf(beats, 'ROLE', me.teamId)) && tt.catchBonus) result.catchBonus = tt.catchBonus;
        if (tt.outcome?.kind === 'banish' && tt.outcome.byDraw) result.byDraw = true;
      }
      const stage = tt?.revoteTally ? 'revote' : 'main';
      return { type: 'verdict', table: ph.table!, voting, result, ...gameVote(state, me.id, ph.table!, stage) };
    }
    case 'FINALE': {
      const beats = ph.finaleBeats ?? [];
      const shown = reached(ph.beatIndex, beatIndexOf(beats, isHouseState(state) ? 'WINNER' : 'LEADERBOARD', null));
      return { type: 'finale', myResult: shown ? myResult(state, me, role) : null };
    }
    case 'TIEBREAK_QUESTION': {
      const tb = state.tiebreak;
      const party = tb && me.status === 'active' ? tb.parties.find((p) => p.memberIds.includes(me.id)) ?? null : null;
      const mine = party ? tb!.guesses.find((g) => g.playerId === me.id) : undefined;
      return {
        type: 'tiebreakQuestion',
        text: tb?.question.text ?? '',
        unit: tb?.question.unit ?? null,
        inParty: party != null,
        partyLabel: party ? party.label : null,
        canGuess: party != null && windowOpen(ph, now),
        myGuess: mine ? mine.value : null,
      };
    }
    case 'TIEBREAK_REVEAL': {
      const tb = state.tiebreak;
      const winners = tiebreakWinnerLabels(state);
      return {
        type: 'tiebreakReveal',
        text: tb?.question.text ?? '',
        unit: tb?.question.unit ?? null,
        answer: tb ? tb.question.answer : null,
        parties: tiebreakRevealParties(state).map((p) => ({
          key: p.key,
          label: p.label,
          colour: p.colour,
          guess: p.guess,
          distance: p.distance,
          shown: p.shown,
        })),
        winnerLabels: winners,
        youWon: winners == null ? null : state.finalResults?.players.find((x) => x.playerId === me.id)?.won ?? false,
      };
    }
    case 'SPLITSTEAL_TALK':
    case 'SPLITSTEAL_CHOOSE': {
      const ss = state.splitSteal;
      const party = ss && me.status === 'active' ? ss.parties.find((p) => p.memberIds.includes(me.id)) ?? null : null;
      const rows = splitStealPartyRows(state);
      if (ph.phase === 'SPLITSTEAL_TALK') {
        return {
          type: 'splitStealTalk',
          inParty: party != null,
          partyLabel: party ? party.label : null,
          partyKey: party ? party.key : null,
          jackpot: ss?.jackpotDisplay ?? 0,
          parties: rows.map((p) => ({ key: p.key, kind: p.kind, label: p.label, colour: p.colour, display: p.display })),
        };
      }
      const mine = party ? ss!.picks.find((x) => x.playerId === me.id) : undefined;
      return {
        type: 'splitStealChoose',
        inParty: party != null,
        partyLabel: party ? party.label : null,
        partyKey: party ? party.key : null,
        canChoose: party != null && windowOpen(ph, now),
        myChoice: mine ? mine.choice : null,
        jackpot: ss?.jackpotDisplay ?? 0,
        parties: rows.map((p) => ({ key: p.key, kind: p.kind, label: p.label, colour: p.colour, chosen: p.chosen, eligible: p.eligible })),
      };
    }
    case 'SPLITSTEAL_REVEAL': {
      const shown = splitStealOutcomeShown(state);
      const r = state.finalResults?.players.find((x) => x.playerId === me.id);
      return {
        type: 'splitStealReveal',
        jackpot: state.splitSteal?.jackpotDisplay ?? 0,
        parties: splitStealRevealRows(state),
        outcome: shown ? state.splitSteal!.outcome : null,
        youWon: shown ? (splitStealWinnerLabels(state) == null ? false : r?.won ?? false) : null,
        myHolding: shown ? r?.display ?? 0 : null,
      };
    }
    case 'ENDED':
      if (isHouseState(state)) {
        return {
          type: 'ended',
          myResult: myResult(state, me, role),
          leaderboard: [],
          detective: publicDetective(state),
          house: publicHouseResult(state),
          awards: publicAwards(state, state.finalResults?.awards),
        };
      }
      return {
        type: 'ended',
        myResult: myResult(state, me, role),
        leaderboard: publicLeaderboard(state),
        detective: publicDetective(state),
        awards: publicAwards(state, state.finalResults?.awards),
      };
  }
}

function juryPanel(state: GameState, me: Player): JuryPanel | null {
  if (me.status !== 'banished') return null;
  const role: Role = ownRole(state, me.id) ?? 'faithful';
  const pick = state.juryPicks.find((j) => j.juryPlayerId === me.id);
  const canPick =
    state.status === 'in_game' &&
    state.phase != null &&
    state.phase.phase !== 'FINALE' &&
    state.phase.phase !== 'ENDED' &&
    state.finalResults == null;
  return {
    myRole: role,
    banishedAtTable: me.banishedAtTable ?? 1,
    sharesTeamResult: role === 'faithful',
    canPick,
    maxPicks: publicMaxPicks(state, me.id),
    candidates: state.teams.flatMap((t) =>
      state.players
        .filter((p) => p.teamId === t.id && p.status === 'active' && p.id !== me.id)
        .map((p) => ({ id: p.id, name: p.name, teamId: t.id, teamName: t.name, colour: t.colour })),
    ),
    myPicks: pick ? pick.suspectIds.slice() : [],
    juryScore: state.answers.filter((a) => a.playerId === me.id && a.jury && a.correct && revealedCorrectIndex(state, a.questionIndex) != null).length,
    prediction: (() => {
      const t = predictionTable(state, me);
      if (t == null) return null;
      const mine = (state.juryPredictions ?? []).find((x) => x.juryPlayerId === me.id && x.table === t);
      return { table: t, options: predictionOptions(state, t).map((o) => ({ target: o, label: voteLabel(state, o) })), myTarget: mine ? mine.target : null };
    })(),
  };
}

/** House host's control strip and coach (TECH_SPEC 17.5): public data plus who has not acted. */
function hostPanel(state: GameState, me: Player, now: Ms): HostPanel | null {
  if (!isHouseState(state) || !me.isHost || me.status === 'removed') return null;
  const ph = state.phase;
  const inGame = state.status === 'in_game' && ph != null && ph.phase !== 'ENDED';
  const timed = inGame && ph!.endsAt != null;
  const paused = inGame && ph!.pausedAt != null;
  const notJoined = state.players.filter((p) => p.status === 'active' && p.joinedAt == null && !p.isBot).map((p) => p.name);
  // Judged as if the unjoined names were dropped, which is what "start anyway" does.
  const startProblems = state.status === 'lobby' ? houseStartCheck(state, true).problems : [];
  return {
    status: state.status,
    phase: ph ? ph.phase : null,
    seq: ph?.seq ?? null,
    beat: ph?.beatIndex ?? null,
    nextLabel: state.status === 'lobby' || inGame ? safeNextLabel(state) : null,
    canStart: state.status === 'lobby' && startProblems.length === 0,
    canNext: inGame,
    canPause: timed && !paused && !ph!.waitingForHost,
    canResume: paused,
    canAddTime: timed,
    canSkip: timed,
    everyoneIn: everyoneIn(state),
    startProblems,
    notJoined,
    coach: hostPhoneCoach(state, now),
    joinRequests: state.joinRequests
      .filter((j) => j.status === 'pending')
      .map((j) => ({
        id: j.id,
        playerName: state.players.find((p) => p.id === j.playerId)?.name ?? '',
        deviceLabel: j.deviceLabel ?? null,
        seenBefore: j.seenBefore === true,
        createdAt: j.createdAt,
      })),
    players: state.players
      .filter((p) => p.status !== 'removed')
      .map((p) => ({ id: p.id, name: p.name, status: p.status, connected: isConnected(p, now) || (p.isBot && p.activeDeviceId == null), isHost: p.isHost === true })),
    screenPath: `/screen/${state.screenToken}`,
  };
}

/** After the game: this player's own link to the new one, and whether they may set it up. */
function replayFor(state: GameState, me: Player): PlayerView['replay'] {
  if (state.status !== 'ended' || state.isRehearsal || me.status === 'removed') return null;
  const token = state.replay?.tokens[me.id];
  return { path: token ? `/play/${token}` : null, canCreate: isHouseState(state) && me.isHost === true };
}

export function playerView(state: GameState, playerId: string, now: Ms): PlayerView {
  const me = state.players.find((p) => p.id === playerId);
  if (!me) throw new Error('playerView: unknown player');
  const teams: PublicTeam[] = publicTeams(state);
  const myTeam = teams.find((t) => t.id === me.teamId) ?? {
    id: me.teamId,
    name: '',
    colour: '',
    potDisplay: 0,
    living: 0,
    startingSize: 0,
  };
  return {
    kind: 'player',
    rev: state.rev,
    serverNow: now,
    sessionName: state.name,
    joinCode: state.joinCode,
    status: state.status,
    phase: state.phase ? state.phase.phase : null,
    timer: timerOf(state),
    me: { id: me.id, name: me.name, teamId: me.teamId, status: me.status },
    myTeam,
    teammates: state.players
      .filter((p) => p.teamId === me.teamId)
      .map((p) => ({ id: p.id, name: p.name, status: p.status })),
    teams,
    screen: screenFor(state, me, now),
    jury: juryPanel(state, me),
    mode: state.settings.mode ?? 'teams',
    house: isHouseState(state) ? { ...houseHeader(state)!, isHost: me.isHost === true } : null,
    hostPanel: hostPanel(state, me, now),
    replay: replayFor(state, me),
  };
}

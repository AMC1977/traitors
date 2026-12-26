/**
 * Big-screen projection. Must never import ownRole, briefingQuestions or aidIndex.
 */
import type { GameState, Ms, RoundNo, ScreenStage, ScreenView } from '@/lib/types';
import { NOBODY, SLOT_ROUNDS } from '@/lib/types';
import { defaultRulesFor, renderRules, rulesNumbers } from '@/lib/rules';
import { display } from '../fraction';
import { publicAwards } from '../awards';
import { nextUpLabel } from '../phases';
import { isRevoting, missingVoters, openStage, shownTally, tableRecord } from '../votes';
import { namings } from '../successor';
import {
  beatIndexOf,
  publicDetective,
  publicLeaderboard,
  publicSpread,
  splitStealOutcomeShown,
  splitStealPartyRows,
  splitStealRevealRows,
  splitStealWinnerLabels,
  tiebreakCrownPassedTo,
  tiebreakRevealParties,
  tiebreakWinnerLabels,
  publicRole,
  publicTeams,
  reached,
  revealedCorrectIndex,
  revealedRoles,
  teamHistory,
  timerOf,
  eyesDownQuestions,
  houseHeader,
  isHouseState,
  publicHouseResult,
} from './common';

export function voteLabel(state: GameState, target: string): string {
  if (target === NOBODY) return 'Nobody';
  return state.players.find((p) => p.id === target)?.name ?? 'Unknown';
}

function stageOf(state: GameState): ScreenStage {
  const ph = state.phase;
  if (state.status === 'setup' || state.status === 'published' || !ph) return { type: 'notOpen' };
  const living = (teamId: string) => state.players.filter((p) => p.teamId === teamId && p.status === 'active');
  switch (ph.phase) {
    case 'LOBBY':
      return {
        type: 'lobby',
        teams: state.teams.map((t) => ({
          teamId: t.id,
          players: state.players
            .filter((p) => p.teamId === t.id && p.status !== 'removed')
            .map((p) => ({ name: p.name, joined: p.joinedAt != null })),
        })),
      };
    case 'BRIEFING':
      return { type: 'briefing', rules: renderRules(state.rulesTemplate ?? defaultRulesFor(state), rulesNumbers(state)) };
    case 'ROLES': {
      const active = state.players.filter((p) => p.status === 'active');
      return {
        type: 'roles',
        traitorCount: state.publicTraitorCount ?? 0,
        confirmed: active.filter((p) => p.roleConfirmedAt != null).length,
        total: active.length,
      };
    }
    case 'NEXT_UP':
      return { type: 'nextUp', target: ph.nextUp!, label: nextUpLabel(state, ph.nextUp!) };
    case 'QUESTION_DISCUSS':
    case 'QUESTION_ANSWER': {
      const i = ph.questionIndex!;
      const q = state.playQuestions![i];
      const stage = ph.phase === 'QUESTION_DISCUSS' ? 'discuss' : 'answer';
      return {
        type: 'question',
        number: i + 1,
        round: q.round,
        value: q.value,
        text: q.text,
        options: [q.options[0], q.options[1], q.options[2], q.options[3]],
        stage,
        teams: state.teams.map((t) => {
          const l = living(t.id);
          return {
            teamId: t.id,
            answered: stage === 'answer' ? l.filter((p) => state.answers.some((a) => a.playerId === p.id && a.questionIndex === i)).length : 0,
            living: l.length,
          };
        }),
      };
    }
    case 'QUESTION_REVEAL': {
      const i = ph.questionIndex!;
      const q = state.playQuestions![i];
      const res = state.questionResults.find((r) => r.questionIndex === i);
      return {
        type: 'questionReveal',
        number: i + 1,
        round: q.round,
        value: q.value,
        text: q.text,
        options: [q.options[0], q.options[1], q.options[2], q.options[3]],
        correctIndex: revealedCorrectIndex(state, i)!,
        funFact: q.funFact,
        teams: state.teams.map((t) => {
          const r = res?.teams.find((x) => x.teamId === t.id);
          return {
            teamId: t.id,
            correct: r?.correct ?? 0,
            living: r?.living ?? 0,
            gainedDisplay: r ? display(r.gained) : 0,
            potBeforeDisplay: r ? display(r.potBefore) : display(t.pot),
            potAfterDisplay: r ? display(r.potAfter) : display(t.pot),
            spread: r?.spread ? publicSpread(r.spread) : null,
          };
        }),
      };
    }
    case 'TABLE_DISCUSS': {
      const rec = tableRecord(state, ph.table!);
      return {
        type: 'tableDiscuss',
        table: ph.table!,
        teams: state.teams.map((t) => {
          const tt = rec?.teams.find((x) => x.teamId === t.id);
          return {
            teamId: t.id,
            eligible: tt?.eligible ?? false,
            skipReason: tt?.skipReason ?? null,
            history: teamHistory(state, t.id),
          };
        }),
      };
    }
    case 'TABLE_VOTE':
    case 'TABLE_REVOTE':
    case 'VOTE_GRACE': {
      const stage = openStage(ph)!;
      const rec = tableRecord(state, ph.table!);
      return {
        type: 'tableVote',
        table: ph.table!,
        stage,
        ...(ph.phase === 'VOTE_GRACE' ? { waitingFor: missingVoters(state, ph.table!, stage).map((p) => p.name) } : {}),
        teams: state.teams.map((t) => {
          const tt = rec?.teams.find((x) => x.teamId === t.id);
          const l = living(t.id);
          return {
            teamId: t.id,
            voting: tt?.voting ?? false,
            revoting: stage === 'revote' && tt != null && isRevoting(tt),
            skipReason: tt?.skipReason ?? null,
            voted: l.filter((p) => state.votes.some((v) => v.playerId === p.id && v.table === ph.table && v.stage === stage)).length,
            living: l.length,
          };
        }),
      };
    }
    case 'TABLE_SUCCESSOR':
      return {
        type: 'successor',
        table: ph.table!,
        traitorNames: namings(state, ph.table!).map((tt) => voteLabel(state, tt.successor.byId)),
      };
    case 'ROLE_CHECK':
      return { type: 'roleCheck', table: ph.table!, successors: namings(state, ph.table!).length };
    case 'TABLE_REVEAL': {
      const beats = ph.tableBeats ?? [];
      const bi = ph.beatIndex ?? 0;
      const beat = beats[bi];
      const rec = tableRecord(state, ph.table!);
      const teams: Extract<ScreenStage, { type: 'tableReveal' }>['teams'] = [];
      for (const t of state.teams) {
        const votesIdx = beatIndexOf(beats, 'VOTES', t.id);
        if (!reached(bi, votesIdx)) continue;
        const tt = rec?.teams.find((x) => x.teamId === t.id);
        const entry: (typeof teams)[number] = {
          teamId: t.id,
          tally: tt ? shownTally(tt).map((e) => ({ label: voteLabel(state, e.target), votes: e.votes })) : [],
          nameShown: reached(bi, beatIndexOf(beats, 'NAME', t.id)),
        };
        if (entry.nameShown) {
          entry.banishedName = tt?.outcome?.kind === 'banish' ? voteLabel(state, tt.outcome.playerId) : null;
          if (tt?.outcome?.kind === 'banish' && tt.outcome.byDraw) entry.byDraw = true;
        }
        if (reached(bi, beatIndexOf(beats, 'ROLE', t.id)) && tt?.outcome?.kind === 'banish') {
          const p = state.players.find((x) => x.id === (tt.outcome as { playerId: string }).playerId);
          const role = p ? publicRole(p) : null;
          if (role) entry.role = role;
          if (tt.catchBonus) entry.catchBonus = tt.catchBonus;
        }
        teams.push(entry);
      }
      return { type: 'tableReveal', table: ph.table!, beat: beat?.kind ?? 'INTRO', currentTeamId: beat?.teamId ?? null, teams };
    }
    case 'FINAL_DECISION': {
      const rec = tableRecord(state, 3);
      return {
        type: 'finalDecision',
        teams: state.teams.map((t) => {
          const tt = rec?.teams.find((x) => x.teamId === t.id);
          const l = living(t.id);
          return {
            teamId: t.id,
            eligible: tt?.eligible ?? false,
            chosen: l.filter((p) => state.finalDecisions.some((d) => d.playerId === p.id)).length,
            living: l.length,
          };
        }),
      };
    }
    case 'FINAL_DECISION_REVEAL': {
      const rec = tableRecord(state, 3);
      return {
        type: 'finalDecisionReveal',
        teams: state.teams.map((t) => {
          const tt = rec?.teams.find((x) => x.teamId === t.id);
          const outcome: 'end' | 'banish' | 'sits_out' = !tt || !tt.eligible ? 'sits_out' : tt.finalChoice === 'banish' ? 'banish' : 'end';
          return { teamId: t.id, outcome };
        }),
      };
    }
    case 'FINALE': {
      if (isHouseState(state)) return houseFinaleStage(state);
      const beats = ph.finaleBeats ?? [];
      const bi = ph.beatIndex ?? 0;
      const beat = beats[bi];
      const fr = state.finalResults;
      return {
        type: 'finale',
        beat: beat?.kind ?? 'INTRO',
        currentTeamId: beat?.teamId ?? null,
        teams: state.teams.map((t) => {
          const tf = fr?.teams.find((x) => x.teamId === t.id);
          const entry: Extract<ScreenStage, { type: 'finale' }>['teams'][number] = {
            teamId: t.id,
            asked: reached(bi, beatIndexOf(beats, 'ASK', t.id)),
            potDisplay: display(t.pot),
          };
          if (reached(bi, beatIndexOf(beats, 'VERDICT', t.id))) {
            entry.traitorNames = (tf?.livingTraitorIds ?? []).map((id) => state.players.find((p) => p.id === id)?.name ?? '');
          }
          if (reached(bi, beatIndexOf(beats, 'POT', t.id))) {
            const n = tf?.livingTraitorIds.length ?? 0;
            entry.heldBy = n === 0 ? 'team' : n === 1 ? 'traitor' : 'traitors';
          }
          return entry;
        }),
        leaderboard: reached(bi, beatIndexOf(beats, 'LEADERBOARD', null)) ? publicLeaderboard(state) : null,
        showWinner: reached(bi, beatIndexOf(beats, 'WINNER', null)),
        detective: reached(bi, beatIndexOf(beats, 'DETECTIVE', null)) ? publicDetective(state) : null,
        awards: reached(bi, beatIndexOf(beats, 'AWARDS', null)) ? publicAwards(state, state.finalResults?.awards) : null,
      };
    }
    case 'TIEBREAK_QUESTION': {
      const tb = state.tiebreak;
      const active = new Set(state.players.filter((p) => p.status === 'active').map((p) => p.id));
      return {
        type: 'tiebreakQuestion',
        text: tb?.question.text ?? '',
        unit: tb?.question.unit ?? null,
        parties: (tb?.parties ?? []).map((p) => {
          const eligible = p.memberIds.filter((id) => active.has(id));
          return {
            key: p.key,
            kind: p.kind,
            label: p.label,
            colour: p.colour,
            submitted: eligible.filter((id) => tb!.guesses.some((g) => g.playerId === id)).length,
            eligible: eligible.length,
          };
        }),
      };
    }
    case 'TIEBREAK_REVEAL': {
      const tb = state.tiebreak;
      const beat = ph.tiebreakBeats?.[ph.beatIndex ?? 0];
      return {
        type: 'tiebreakReveal',
        beat: beat?.kind ?? 'ANSWER',
        currentPartyKey: beat?.partyKey ?? null,
        text: tb?.question.text ?? '',
        unit: tb?.question.unit ?? null,
        answer: tb ? tb.question.answer : null,
        funFact: tb?.question.funFact ?? null,
        parties: tiebreakRevealParties(state),
        winnerLabels: tiebreakWinnerLabels(state),
        crownPassedTo: tiebreakCrownPassedTo(state),
      };
    }
    case 'SPLITSTEAL_TALK':
      return {
        type: 'splitStealTalk',
        jackpot: state.splitSteal?.jackpotDisplay ?? 0,
        parties: splitStealPartyRows(state).map((p) => ({ key: p.key, kind: p.kind, label: p.label, colour: p.colour, display: p.display })),
      };
    case 'SPLITSTEAL_CHOOSE':
      return {
        type: 'splitStealChoose',
        jackpot: state.splitSteal?.jackpotDisplay ?? 0,
        parties: splitStealPartyRows(state).map((p) => ({
          key: p.key,
          kind: p.kind,
          label: p.label,
          colour: p.colour,
          chosen: p.chosen,
          eligible: p.eligible,
        })),
      };
    case 'SPLITSTEAL_REVEAL': {
      const beat = ph.splitStealBeats?.[ph.beatIndex ?? 0];
      const shown = splitStealOutcomeShown(state);
      return {
        type: 'splitStealReveal',
        beat: beat?.kind ?? 'JACKPOT',
        currentPartyKey: beat?.partyKey ?? null,
        jackpot: state.splitSteal?.jackpotDisplay ?? 0,
        parties: splitStealRevealRows(state),
        outcome: shown ? state.splitSteal!.outcome : null,
        winnerLabels: splitStealWinnerLabels(state),
        crownPassedTo: shown ? state.splitSteal!.crownPassedTo : null,
      };
    }
    case 'EYES_DOWN': {
      const ed = eyesDownQuestions(state);
      const round = ed?.round ?? 1;
      return { type: 'eyesDown', round, label: `Round ${round}: ${ed?.questions.length ?? 0} questions at ${ed?.value ?? 0} points` };
    }
    case 'ENDED':
      return isHouseState(state)
        ? { type: 'ended', leaderboard: [], detective: publicDetective(state), house: publicHouseResult(state), awards: publicAwards(state, state.finalResults?.awards) }
        : { type: 'ended', leaderboard: publicLeaderboard(state), detective: publicDetective(state), awards: publicAwards(state, state.finalResults?.awards) };
  }
}

/** House finale: fields appear beat by beat (TECH_SPEC 17.4). */
function houseFinaleStage(state: GameState): ScreenStage {
  const ph = state.phase!;
  const beats = ph.finaleBeats ?? [];
  const bi = ph.beatIndex ?? 0;
  const beat = beats[bi];
  const h = state.finalResults?.house ?? null;
  const at = (kind: string) => beats.findIndex((b) => b.kind === kind);
  const players: { name: string; role: 'faithful' | 'traitor' | null; current: boolean }[] = [];
  beats.forEach((b, i) => {
    if (b.kind !== 'PLAYER_ROLE' || i > bi || !b.playerId) return;
    const p = state.players.find((x) => x.id === b.playerId);
    if (!p || p.status === 'removed') return;
    players.push({ name: p.name, role: publicRole(p), current: i === bi });
  });
  const winnerShown = reached(bi, at('WINNER'));
  return {
    type: 'houseFinale',
    beat: beat?.kind ?? 'TARGET',
    potDisplay: houseHeader(state)?.potDisplay ?? 0,
    target: state.settings.potTarget ?? 550,
    reached: h ? h.reached : null,
    players,
    outcome: winnerShown && h ? h.outcome : null,
    winnerNames: winnerShown && h ? h.winnerIds.map((id) => state.players.find((p) => p.id === id)?.name ?? '').filter(Boolean) : null,
    detective: reached(bi, at('DETECTIVE')) ? publicDetective(state) : null,
    awards: reached(bi, at('AWARDS')) ? publicAwards(state, state.finalResults?.awards) : null,
  };
}

function roundOf(state: GameState): RoundNo | null {
  const ph = state.phase;
  if (!ph) return null;
  if (ph.questionIndex != null) return SLOT_ROUNDS[ph.questionIndex];
  if (ph.phase === 'NEXT_UP' && ph.nextUp?.kind === 'round') return ph.nextUp.round;
  if (ph.phase === 'EYES_DOWN') return ph.round ?? 1;
  return null;
}

export function screenView(state: GameState, now: Ms): ScreenView {
  return {
    kind: 'screen',
    rev: state.rev,
    serverNow: now,
    sessionName: state.name,
    joinCode: state.joinCode,
    status: state.status,
    phase: state.phase ? state.phase.phase : null,
    timer: timerOf(state),
    teams: publicTeams(state),
    publicTraitorCount: state.publicTraitorCount,
    revealedRoles: revealedRoles(state),
    soundOn: state.settings.soundOn,
    round: roundOf(state),
    stage: stageOf(state),
    mode: state.settings.mode ?? 'teams',
    house: houseHeader(state),
    nextScreenToken: state.status === 'ended' ? state.replay?.screenToken ?? null : null,
  };
}

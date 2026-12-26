import type { GameState, Ms, OptionIndex, Player, Rng } from '@/lib/types';

import { recordAnswer, recordConfirm, recordDecision, recordJuryPicks, recordSplitStealChoice, recordSuccessor, recordTiebreakGuess, recordVote } from './playerActions';
import { eligibleGuessers } from './tiebreak';
import { eligibleChoosers } from './splitsteal';
import { hash01, hash32, mulberry32, randInt, shuffle } from './rng';
import { missingVoters, offeredOptions, openStage, teamTable } from './votes';
import { namings, successorOptions } from './successor';
import { EngineError, maxPicks } from './util';

/**
 * Earliest point in a window at which a bot acts. TECH_SPEC 10 says 0.6; raised to 0.8 so that
 * the shortest legal rehearsal (both teams banish twice) cannot drop under 28 minutes.
 */
export const BOT_U_MIN = 0.8;

type BotTask = (p: Player, at: Ms, rng: Rng) => void;

function taskFor(s: GameState): { candidates: Player[]; act: BotTask } | null {
  const ph = s.phase!;
  const bots = s.players.filter((p) => p.isBot && p.autoPlay !== false);
  switch (ph.phase) {
    case 'ROLES':
      return {
        candidates: bots.filter((p) => p.status === 'active' && p.roleConfirmedAt == null),
        act: (p, at) => recordConfirm(s, p, at, 'bot'),
      };
    case 'QUESTION_ANSWER': {
      const i = ph.questionIndex!;
      return {
        candidates: bots.filter((p) => p.status === 'active' && !s.answers.some((a) => a.playerId === p.id && a.questionIndex === i)),
        act: (p, at, rng) => {
          const pq = s.playQuestions![i];
          const pCorrect = p.role === 'traitor' ? 0.85 : pq.tag === 'knowable' ? 0.6 : 0.3;
          let option: OptionIndex = pq.correctIndex;
          if (rng() >= pCorrect) {
            const wrong = ([0, 1, 2, 3] as OptionIndex[]).filter((o) => o !== pq.correctIndex);
            option = wrong[randInt(rng, wrong.length)];
          }
          recordAnswer(s, p, i, option, at, 'bot');
        },
      };
    }
    case 'TABLE_VOTE':
    case 'TABLE_REVOTE':
    case 'VOTE_GRACE': {
      const t = ph.table!;
      const stage = openStage(ph)!;
      const missing = new Set(missingVoters(s, t, stage).map((p) => p.id));
      return {
        candidates: bots.filter((p) => missing.has(p.id)),
        act: (p, at, rng) => {
          const tt = teamTable(s, t, p.teamId)!;
          const options = offeredOptions(tt, stage, p.id);
          if (options.length === 0) return;
          recordVote(s, p, t, stage, options[randInt(rng, options.length)], at, 'bot');
        },
      };
    }
    case 'TABLE_SUCCESSOR': {
      const t = ph.table!;
      const open = namings(s, t).filter((tt) => tt.successor.chosenId == null);
      return {
        candidates: bots.filter((p) => p.status === 'banished' && open.some((tt) => tt.successor.byId === p.id)),
        act: (p, at, rng) => {
          const options = successorOptions(s, p.teamId);
          if (options.length > 0) recordSuccessor(s, p, t, options[randInt(rng, options.length)].id, at, 'bot');
        },
      };
    }
    case 'FINAL_DECISION':
      return {
        candidates: bots.filter(
          (p) => p.status === 'active' && teamTable(s, 3, p.teamId)?.eligible === true && !s.finalDecisions.some((d) => d.playerId === p.id),
        ),
        act: (p, at, rng) => recordDecision(s, p, rng() < 0.3 ? 'banish' : 'end', at, 'bot'),
      };
    case 'SPLITSTEAL_CHOOSE': {
      const ss = s.splitSteal;
      if (!ss) return null;
      const eligible = new Set(eligibleChoosers(s));
      return {
        candidates: bots.filter((p) => eligible.has(p.id) && !ss.picks.some((x) => x.playerId === p.id)),
        act: (p, at, rng) => {
          const party = ss.parties.find((x) => x.memberIds.includes(p.id))!;
          const pSteal = party.kind === 'traitor' ? 0.5 : 0.3;
          recordSplitStealChoice(s, p, rng() < pSteal ? 'steal' : 'split', at, 'bot');
        },
      };
    }
    case 'TIEBREAK_QUESTION': {
      const tb = s.tiebreak;
      if (!tb) return null;
      const eligible = new Set(eligibleGuessers(s));
      return {
        candidates: bots.filter((p) => eligible.has(p.id) && !tb.guesses.some((g) => g.playerId === p.id)),
        act: (p, at, rng) => {
          const a = tb.question.answer;
          const raw = a * (0.5 + rng());
          recordTiebreakGuess(s, p, Number.isInteger(a) ? Math.round(raw) : Math.round(raw * 100) / 100, at, 'bot');
        },
      };
    }
    case 'TABLE_DISCUSS': {
      const limit = maxPicks(s);
      if (limit <= 0) return null;
      return {
        candidates: bots.filter((p) => {
          if (p.status !== 'banished') return false;
          const pick = s.juryPicks.find((j) => j.juryPlayerId === p.id);
          return !pick || pick.updatedAt < ph.enteredAt;
        }),
        act: (p, at, rng) => {
          const living = s.players.filter((x) => x.status === 'active' && x.id !== p.id).map((x) => x.id);
          recordJuryPicks(s, p, shuffle(living, rng).slice(0, Math.min(maxPicks(s, p.id), living.length)), at, 'bot');
        },
      };
    }
    default:
      return null;
  }
}

/**
 * Rehearsal bots act late in each input window (60-98% of it). Returns true if
 * any bot acted (or, with dry, would act). Never acts while paused or untimed.
 */
export function botStep(s: GameState, now: Ms, rng?: Rng, dry = false): boolean {
  const ph = s.phase;
  if (!ph || s.status !== 'in_game') return false;
  if (ph.endsAt == null || ph.durationMs == null || ph.pausedAt != null) return false;
  const task = taskFor(s);
  if (!task) return false;
  const D = ph.durationMs;
  const endsAt = ph.endsAt;
  const elapsed = D - (endsAt - Math.min(now, endsAt));
  const due: { p: Player; at: Ms; u: number }[] = [];
  for (const p of task.candidates) {
    const u = BOT_U_MIN + (0.98 - BOT_U_MIN) * hash01(`${s.botSeed}:${ph.seq}:${p.id}`);
    if (elapsed >= u * D) due.push({ p, at: Math.floor(endsAt - (1 - u) * D), u });
  }
  if (due.length === 0) return false;
  if (dry) return true;
  due.sort((a, b) => a.at - b.at);
  let acted = false;
  for (const d of due) {
    const r = rng ?? mulberry32(hash32(`${s.botSeed}:${ph.seq}:${d.p.id}:choice`));
    try {
      task.act(d.p, Math.max(d.at, ph.startedAt), r);
      acted = true;
    } catch (e) {
      if (!(e instanceof EngineError)) throw e;
    }
  }
  if (acted) s.rev += 1;
  return acted;
}


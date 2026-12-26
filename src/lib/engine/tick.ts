import type { GameState, Ms, Rng } from '@/lib/types';
import { botStep } from './bots';
import { advance } from './phases';
import { openStage, requiredVoters, tableRecord } from './votes';
import { namings } from './successor';
import { eligibleGuessers } from './tiebreak';
import { eligibleChoosers } from './splitsteal';
import { clone } from './util';

function maxAt(times: (number | null | undefined)[]): number | null {
  if (times.some((t) => t == null)) return null;
  if (times.length === 0) return null;
  return Math.max(...(times as number[]));
}

/** If every required player has acted in the current input step, the time of the last action. */
export function earlyExitAt(s: GameState): number | null {
  const ph = s.phase;
  if (!ph) return null;
  const active = s.players.filter((p) => p.status === 'active');
  let at: number | null = null;
  switch (ph.phase) {
    case 'ROLES':
      at = maxAt(active.map((p) => p.roleConfirmedAt));
      break;
    case 'QUESTION_ANSWER': {
      const i = ph.questionIndex;
      // The last first answer ends the step. When everyone had already answered during the
      // discussion the step runs its full time (or until the host taps "Everyone is in").
      at = maxAt(
        active.map((p) => {
          const a = s.answers.find((x) => x.playerId === p.id && x.questionIndex === i);
          return a?.firstAt ?? a?.at;
        }),
      );
      if (at != null && at < ph.enteredAt) return null;
      break;
    }
    case 'TABLE_VOTE':
    case 'TABLE_REVOTE':
    case 'VOTE_GRACE': {
      const stage = openStage(ph)!;
      at = maxAt(
        requiredVoters(s, ph.table!, stage).map((p) => s.votes.find((v) => v.playerId === p.id && v.table === ph.table && v.stage === stage)?.at),
      );
      break;
    }
    case 'TABLE_SUCCESSOR':
      // A banished traitor who has left never answers: the timer picks for them.
      at = maxAt(namings(s, ph.table!).map((tt) => tt.successor.chosenAt));
      break;
    case 'FINAL_DECISION': {
      const rec = tableRecord(s, 3);
      if (!rec) return null;
      const teams = new Set(rec.teams.filter((tt) => tt.eligible).map((tt) => tt.teamId));
      const voters = active.filter((p) => teams.has(p.teamId));
      at = maxAt(voters.map((p) => s.finalDecisions.find((d) => d.playerId === p.id)?.at));
      break;
    }
    case 'SPLITSTEAL_CHOOSE': {
      const ss = s.splitSteal;
      if (!ss) return null;
      at = maxAt(eligibleChoosers(s).map((id) => ss.picks.find((x) => x.playerId === id)?.at));
      break;
    }
    case 'TIEBREAK_QUESTION': {
      const tb = s.tiebreak;
      if (!tb) return null;
      at = maxAt(eligibleGuessers(s).map((id) => tb.guesses.find((g) => g.playerId === id)?.at));
      break;
    }
    default:
      return null;
  }
  // Never before the moment the step last started running (entry, resume, or undo re-base):
  // actions cast while paused, or restored by undo, must not schedule the next phase in the past.
  if (at == null || ph.pausedAt != null) return null;
  return Math.max(at, ph.startedAt, ph.enteredAt);
}

function running(s: GameState): boolean {
  return (s.status === 'lobby' || s.status === 'in_game') && s.phase != null && s.phase.phase !== 'LOBBY' && s.phase.phase !== 'ENDED';
}

function needsWork(s: GameState, now: Ms): boolean {
  if (!running(s)) return false;
  if (botStep(s, now, undefined, true)) return true;
  const ph = s.phase!;
  if (ph.pausedAt != null) return false;
  if (ph.endsAt != null && now >= ph.endsAt) return s.settings.autoRun || !ph.waitingForHost;
  return s.settings.autoRun && earlyExitAt(s) != null;
}

/** Runs the tick loop on an already-cloned state. Returns true if anything changed. */
export function runTick(s: GameState, now: Ms, rng?: Rng, skipBotsOnce = false): boolean {
  let changed = false;
  let skipBots = skipBotsOnce;
  for (let iter = 0; iter < 500; iter++) {
    if (!running(s)) break;
    if (!skipBots && botStep(s, now, rng)) changed = true;
    skipBots = false;
    const ph = s.phase!;
    if (ph.pausedAt != null) break;
    const early = s.settings.autoRun ? earlyExitAt(s) : null;
    if (ph.endsAt != null && now >= ph.endsAt) {
      if (early != null && early < ph.endsAt) {
        advance(s, early, 'system');
        changed = true;
        continue;
      }
      if (!s.settings.autoRun) {
        if (!ph.waitingForHost) {
          ph.waitingForHost = true;
          s.rev += 1;
          changed = true;
        }
        break;
      }
      // A step that sat waiting for the host never replays from its old endsAt.
      advance(s, ph.waitingForHost ? Math.max(ph.endsAt, now) : ph.endsAt, 'system');
      changed = true;
      continue;
    }
    if (early != null) {
      advance(s, early, 'system');
      changed = true;
      continue;
    }
    break;
  }
  if (changed) s.updatedAt = Math.max(s.updatedAt, now);
  return changed;
}

/** Advance timers, bots and early exits up to `now`. Returns the same object when nothing changed. */
export function tick(state: GameState, now: Ms, rng?: Rng): GameState {
  if (!needsWork(state, now)) return state;
  const s = clone(state);
  return runTick(s, now, rng) ? s : state;
}

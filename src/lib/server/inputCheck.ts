import type { GameState, PendingInput } from '@/lib/types';

/**
 * After folding, does the state hold this input, the same choice from an earlier
 * identical tap (a resend), or a later input for the same slot that replaced it?
 * False means the fold refused it (its window had closed first), so the request
 * must not be acknowledged.
 */
export function inputCounted(s: GameState, input: PendingInput): boolean {
  const mine = (r: { at: number; seq?: number; deviceId?: string | null }) =>
    r.at === input.at && (r.seq ?? 0) === input.seq && (r.deviceId ?? null) === (input.deviceId ?? null);
  const kept = (r: { at: number; seq?: number; deviceId?: string | null } | undefined, same = false) =>
    !!r && (mine(r) || same || r.at > input.at);
  const a = input.value;
  switch (a.type) {
    case 'confirm_role':
      return s.players.find((p) => p.id === input.playerId)?.roleConfirmedAt != null;
    case 'answer': {
      const r = s.answers.find((x) => x.playerId === input.playerId && x.questionIndex === a.questionIndex);
      return kept(r, r?.option === a.option);
    }
    case 'vote': {
      const r = s.votes.find((x) => x.playerId === input.playerId && x.table === a.table && x.stage === a.stage);
      // The game voted because this one came too late.
      if (r?.byGame) return false;
      return kept(r, r?.target === a.target);
    }
    case 'name_successor':
      return s.tables.some((t) => t.table === a.table && t.teams.some((tt) => tt.successor?.byId === input.playerId && tt.successor.chosenId === a.target));
    case 'final_decision': {
      const r = s.finalDecisions.find((x) => x.playerId === input.playerId);
      return kept(r, r?.choice === a.choice);
    }
    case 'jury_picks': {
      const r = s.juryPicks.find((j) => j.juryPlayerId === input.playerId);
      const same = !!r && r.suspectIds.length === a.suspectIds.length && r.suspectIds.every((x, i) => x === a.suspectIds[i]);
      return kept(r ? { at: r.updatedAt, seq: r.seq, deviceId: r.deviceId } : undefined, same);
    }
    case 'split_steal_choice': {
      const r = s.splitSteal?.picks.find((x) => x.playerId === input.playerId);
      return kept(r, r?.choice === a.choice);
    }
    case 'tiebreak_guess': {
      const r = s.tiebreak?.guesses.find((x) => x.playerId === input.playerId);
      return kept(r, r?.value === a.value);
    }
    case 'jury_predict': {
      const r = (s.juryPredictions ?? []).find((x) => x.juryPlayerId === input.playerId && x.table === a.table);
      return kept(r, r?.target === a.target);
    }
    default:
      return unknownAction(a);
  }
}

/** A new kind of action must say here how to recognise it: the compiler stops at this line until it does. */
function unknownAction(_: never): boolean {
  return false;
}

/** How far a paused or untimed step lets the store move an input later for ordering. */
const PAUSED_ORDER_SLACK_MS = 1000;

/**
 * The latest time the store may give this input to keep inputs in save order: just
 * before the deadline of the window it arrived in (from the live state at arrival),
 * so ordering never makes an on-time input late. Jury picks are never moved (their
 * time breaks detective ties).
 */
export function latestStoredAt(live: GameState, input: PendingInput): number {
  if (input.kind === 'jury') return input.at;
  // Only a player's FIRST input in a slot can complete "everyone has acted" and so end
  // a window early, cancelling later changes by others. A change (the slot is already
  // filled) can never do that, so it keeps its true arrival time; moving it could only
  // put it after a window that closed early.
  if (slotFilled(live, input)) return input.at;
  const ph = live.phase;
  if (!ph || ph.pausedAt != null || ph.endsAt == null) return input.at + PAUSED_ORDER_SLACK_MS;
  return Math.max(input.at, ph.endsAt - 1);
}

/** Whether the live state already holds an input from this player for this slot. */
export function slotFilled(s: GameState, input: PendingInput): boolean {
  const a = input.value;
  switch (a.type) {
    case 'confirm_role':
      return s.players.find((p) => p.id === input.playerId)?.roleConfirmedAt != null;
    case 'answer':
      return s.answers.some((x) => x.playerId === input.playerId && x.questionIndex === a.questionIndex);
    case 'vote':
      return s.votes.some((x) => x.playerId === input.playerId && x.table === a.table && x.stage === a.stage);
    case 'name_successor':
      return s.tables.some((t) => t.table === a.table && t.teams.some((tt) => tt.successor?.byId === input.playerId && tt.successor.chosenId != null));
    case 'final_decision':
      return s.finalDecisions.some((x) => x.playerId === input.playerId);
    case 'jury_picks':
      return s.juryPicks.some((j) => j.juryPlayerId === input.playerId);
    case 'split_steal_choice':
      return !!s.splitSteal?.picks.some((x) => x.playerId === input.playerId);
    case 'tiebreak_guess':
      return !!s.tiebreak?.guesses.some((x) => x.playerId === input.playerId);
    case 'jury_predict':
      return (s.juryPredictions ?? []).some((x) => x.juryPlayerId === input.playerId && x.table === a.table);
    default:
      return unknownAction(a);
  }
}

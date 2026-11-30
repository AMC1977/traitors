import type { GameState, PendingInput } from '@/lib/types';

/**
 * After folding, does the state hold this input, or a later input for the same
 * slot that replaced it? False means the fold refused it (its window had closed
 * first), so the request must not be acknowledged.
 */
export function inputCounted(s: GameState, input: PendingInput): boolean {
  const mine = (r: { at: number; seq?: number; deviceId?: string | null }) =>
    r.at === input.at && (r.seq ?? 0) === input.seq && (r.deviceId ?? null) === (input.deviceId ?? null);
  const kept = (r: { at: number; seq?: number; deviceId?: string | null } | undefined) => !!r && (mine(r) || r.at > input.at);
  const a = input.value;
  switch (a.type) {
    case 'confirm_role':
      return s.players.find((p) => p.id === input.playerId)?.roleConfirmedAt != null;
    case 'answer':
      return kept(s.answers.find((r) => r.playerId === input.playerId && r.questionIndex === a.questionIndex));
    case 'vote':
      return kept(s.votes.find((r) => r.playerId === input.playerId && r.table === a.table && r.stage === a.stage));
    case 'final_decision':
      return kept(s.finalDecisions.find((r) => r.playerId === input.playerId));
    case 'jury_picks': {
      const r = s.juryPicks.find((j) => j.juryPlayerId === input.playerId);
      return kept(r ? { at: r.updatedAt, seq: r.seq, deviceId: r.deviceId } : undefined);
    }
    case 'split_steal_choice':
      return kept(s.splitSteal?.picks.find((r) => r.playerId === input.playerId));
    case 'tiebreak_guess':
      return kept(s.tiebreak?.guesses.find((r) => r.playerId === input.playerId));
    default:
      return false;
  }
}

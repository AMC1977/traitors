/**
 * Player inputs without whole-state compare-and-swap.
 *
 * Contract for the server (storage layer):
 * 1. On a player action, call validateInput(state, playerId, action, now) against the latest
 *    loaded state. It decides with the request's arrival time `now` and never mutates the state.
 *    On success, write the returned PendingInput to the per-player inputs store, replacing any
 *    stored input for the same slot (playerId + kind + key) only if the new one is not stale
 *    (higher seq, or equal seq and later `at`).
 * 2. Whenever the state is loaded for any purpose, call applyInputs(state, pending, now) BEFORE
 *    tick(state, now). applyInputs walks the timeline in `at` order: it ticks up to each input's
 *    `at`, applies the input as the old playerAction would have at that moment, and so an input
 *    that arrived before its window closed counts even when folded later. Because the inputs are
 *    in the state before tick runs, "everyone has acted" early exits work as before.
 * 3. Folding is idempotent: applying the same input twice, or an input older than what the state
 *    already holds for that slot, changes nothing. Pending inputs can be cleared once a write of
 *    the folded state has succeeded.
 */
import type { EngineResult, ErrorCode, GameState, Ms, PendingInput, PendingInputKind, PlayerAction, Player } from '@/lib/types';
import {
  recordAnswer,
  recordConfirm,
  recordDecision,
  recordJuryPicks,
  recordSplitStealChoice,
  recordTiebreakGuess,
  recordVote,
} from './playerActions';
import { runTick, tick } from './tick';
import { addLog, bail, clone, EngineError } from './util';

export function inputSlot(action: PlayerAction): { kind: PendingInputKind; key: string } {
  switch (action.type) {
    case 'confirm_role':
      return { kind: 'role', key: 'role' };
    case 'answer':
      return { kind: 'answer', key: `q${action.questionIndex}` };
    case 'vote':
      return { kind: 'vote', key: `t${action.table}:${action.stage}` };
    case 'final_decision':
      return { kind: 'final', key: 'final' };
    case 'split_steal_choice':
      return { kind: 'splitsteal', key: 'splitsteal' };
    case 'tiebreak_guess':
      return { kind: 'tiebreak', key: 'tiebreak' };
    case 'jury_picks':
      return { kind: 'jury', key: 'jury' };
    default:
      return bail('bad_request', 'Unknown action');
  }
}

function seqOf(action: PlayerAction): number {
  const n = (action as { seq?: unknown }).seq;
  return typeof n === 'number' && Number.isFinite(n) ? Math.floor(n) : 0;
}

/** Applies one action at time `at`. Returns true if the state changed. Throws EngineError when refused. */
export function applyAction(s: GameState, p: Player, action: PlayerAction, at: Ms): boolean {
  const actor = `player:${p.id}` as const;
  const seq = seqOf(action);
  let changed: boolean;
  switch (action.type) {
    case 'confirm_role':
      changed = recordConfirm(s, p, at, actor);
      break;
    case 'answer':
      changed = recordAnswer(s, p, action.questionIndex, action.option, at, actor, seq);
      break;
    case 'vote':
      changed = recordVote(s, p, action.table, action.stage, action.target, at, actor, seq);
      break;
    case 'final_decision':
      changed = recordDecision(s, p, action.choice, at, actor, seq);
      break;
    case 'jury_picks':
      changed = recordJuryPicks(s, p, action.suspectIds, at, actor, seq);
      break;
    case 'tiebreak_guess':
      changed = recordTiebreakGuess(s, p, action.value, at, actor, seq);
      break;
    case 'split_steal_choice':
      changed = recordSplitStealChoice(s, p, action.choice, at, actor, seq);
      break;
    default:
      return bail('bad_request', 'Unknown action');
  }
  // A simulated player's own phone took over: the bot must never overwrite a human choice.
  if (changed && p.isBot && p.autoPlay !== false) {
    p.autoPlay = false;
    addLog(s, at, 'auto_play_off', actor, { playerId: p.id });
  }
  return changed;
}

export type ValidateResult = { ok: true; input: PendingInput } | { ok: false; error: ErrorCode; message: string };

/** Validates an input as of `now` (same rules as the old player action); never mutates `state`. */
export function validateInput(state: GameState, playerId: string, action: PlayerAction, now: Ms): ValidateResult {
  try {
    if (action == null || typeof action !== 'object') bail('bad_request', 'Missing action');
    const slot = inputSlot(action);
    const ticked = tick(state, now);
    const s = ticked === state ? clone(state) : ticked;
    const p = s.players.find((x) => x.id === playerId);
    if (!p) bail('not_found', 'No such player');
    if (p.status === 'removed') bail('not_allowed', 'You have been removed from the game');
    applyAction(s, p, action, now);
    return {
      ok: true,
      input: { playerId, kind: slot.kind, key: slot.key, value: clone(action), at: now, seq: seqOf(action) },
    };
  } catch (e) {
    if (e instanceof EngineError) return { ok: false, error: e.code, message: e.message };
    throw e;
  }
}

/**
 * Folds pending inputs into the state in `at` order (ticking up to each input's time first).
 * Refused or stale inputs are dropped. Returns the same object when nothing changed.
 */
export function applyInputs(state: GameState, inputs: PendingInput[], now: Ms): GameState {
  if (!inputs || inputs.length === 0) return state;
  const s = clone(state);
  let changed = false;
  const ordered = inputs
    .filter((x) => x && typeof x.at === 'number' && x.at <= now)
    .slice()
    .sort((a, b) => a.at - b.at || a.seq - b.seq);
  for (const input of ordered) {
    if (runTick(s, input.at)) changed = true;
    const p = s.players.find((x) => x.id === input.playerId);
    if (!p || p.status === 'removed') continue;
    try {
      if (applyAction(s, p, input.value, input.at)) changed = true;
    } catch (e) {
      if (!(e instanceof EngineError)) throw e;
    }
  }
  if (!changed) return state;
  s.rev += 1;
  s.updatedAt = Math.max(s.updatedAt, now);
  return s;
}

/** Old single-call path: validate then fold. */
export function applyOne(state: GameState, playerId: string, action: PlayerAction, now: Ms): EngineResult {
  const v = validateInput(state, playerId, action, now);
  if (!v.ok) return { ok: false, error: v.error, message: v.message };
  return { ok: true, state: applyInputs(state, [v.input], now) };
}

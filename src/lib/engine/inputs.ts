/**
 * Player inputs without whole-state compare-and-swap.
 *
 * Contract for the server (storage layer):
 * 1. On a player action, call validateInput(state, playerId, action, now, deviceId) against the
 *    latest loaded state. It decides with the request's arrival time `now` and never mutates the
 *    state. `ignored: true` means the input is older than what is already stored for its slot
 *    (it will change nothing); the request can still be acknowledged.
 * 2. Store every validated PendingInput APPEND-ONLY until the folded state is committed. Do not
 *    replace inputs for the same slot in the store: applyInputs decides which input of a slot wins
 *    (per-device seq, then arrival time), and the rev guarantee below needs the set to only grow.
 * 3. Whenever the state is loaded, call applyInputs(state, pending, now) BEFORE tick(state, now).
 *    applyInputs walks the timeline in a fixed total order (at, seq, playerId, kind, key): it ticks
 *    up to each input's `at`, then applies the input as the old player action would have at that
 *    moment. An input that arrived before its window closed therefore counts even when folded
 *    later, and "everyone has acted" early exits see it.
 * 4. Once a write of the folded state succeeds, the folded inputs can be deleted.
 *
 * Determinism and the view cursor (`rev`):
 * - applyInputs(state, inputs, now) followed by tick(_, now) is a pure function of the stored
 *   state, the SET of inputs with `at <= now` (order and duplicates do not matter) and `now`.
 * - The resulting rev = stored rev + INPUT_REV_WEIGHT x (number of distinct inputs with at <= now)
 *   + the bumps of every tick step and applied change. It never decreases as `now` grows or as
 *   the input set grows, and it is strictly greater whenever the derived views could differ
 *   (every state change in tick bumps rev, and every extra input adds INPUT_REV_WEIGHT, which is
 *   larger than any number of tick bumps an input can remove by ending a window early).
 */
import type { ErrorCode, GameState, Ms, PendingInput, PendingInputKind, PlayerAction, Player } from '@/lib/types';
import type { EngineResult } from '@/lib/types';
import {
  recordAnswer,
  recordConfirm,
  recordDecision,
  recordJuryPicks,
  recordSplitStealChoice,
  recordTiebreakGuess,
  recordVote,
  recordSuccessor,
  type RecordResult, recordPrediction } from './playerActions';
import { runTick, tick } from './tick';
import { addLog, bail, clone, EngineError } from './util';

/** Rev added per pending input folded (see the guarantee above). */
export const INPUT_REV_WEIGHT = 10_000;

export function inputSlot(action: PlayerAction): { kind: PendingInputKind; key: string } {
  switch (action.type) {
    case 'confirm_role':
      return { kind: 'role', key: 'role' };
    case 'answer':
      return { kind: 'answer', key: `q${action.questionIndex}` };
    case 'vote':
      return { kind: 'vote', key: `t${action.table}:${action.stage}` };
    case 'name_successor':
      return { kind: 'successor', key: `s${action.table}` };
    case 'final_decision':
      return { kind: 'final', key: 'final' };
    case 'split_steal_choice':
      return { kind: 'splitsteal', key: 'splitsteal' };
    case 'tiebreak_guess':
      return { kind: 'tiebreak', key: 'tiebreak' };
    case 'jury_picks':
      return { kind: 'jury', key: 'jury' };
    case 'jury_predict':
      return { kind: 'predict', key: `p${action.table}` };
    default:
      return bail('bad_request', 'Unknown action');
  }
}

function seqOf(action: PlayerAction): number {
  const n = (action as { seq?: unknown }).seq;
  return typeof n === 'number' && Number.isFinite(n) ? Math.floor(n) : 0;
}

/** Applies one action at time `at`. Throws EngineError when refused. */
export function applyAction(s: GameState, p: Player, action: PlayerAction, at: Ms, deviceId: string | null = null): RecordResult {
  const actor = `player:${p.id}` as const;
  const seq = seqOf(action);
  let r: RecordResult;
  switch (action.type) {
    case 'confirm_role':
      r = recordConfirm(s, p, at, actor);
      break;
    case 'answer':
      r = recordAnswer(s, p, action.questionIndex, action.option, at, actor, seq, deviceId);
      break;
    case 'vote':
      r = recordVote(s, p, action.table, action.stage, action.target, at, actor, seq, deviceId);
      break;
    case 'name_successor':
      r = recordSuccessor(s, p, action.table, action.target, at, actor);
      break;
    case 'final_decision':
      r = recordDecision(s, p, action.choice, at, actor, seq, deviceId);
      break;
    case 'jury_picks':
      r = recordJuryPicks(s, p, action.suspectIds, at, actor, seq, deviceId);
      break;
    case 'tiebreak_guess':
      r = recordTiebreakGuess(s, p, action.value, at, actor, seq, deviceId);
      break;
    case 'split_steal_choice':
      r = recordSplitStealChoice(s, p, action.choice, at, actor, seq, deviceId);
      break;
    case 'jury_predict':
      r = recordPrediction(s, p, action.table, action.target, at, actor, seq, deviceId);
      break;
    default:
      return bail('bad_request', 'Unknown action');
  }
  // A simulated player's own phone took over: the bot must never overwrite a human choice.
  if (r === 'changed' && p.isBot && p.autoPlay !== false) {
    p.autoPlay = false;
    addLog(s, at, 'auto_play_off', actor, { playerId: p.id });
  }
  return r;
}

export type ValidateResult =
  | { ok: true; input: PendingInput; ignored?: boolean }
  | { ok: false; error: ErrorCode; message: string };

/** Validates an input as of `now` (same rules as the old player action); never mutates `state`. */
export function validateInput(
  state: GameState,
  playerId: string,
  action: PlayerAction,
  now: Ms,
  deviceId: string | null = null,
): ValidateResult {
  try {
    if (action == null || typeof action !== 'object') bail('bad_request', 'Missing action');
    const slot = inputSlot(action);
    const ticked = tick(state, now);
    const s = ticked === state ? clone(state) : ticked;
    const p = s.players.find((x) => x.id === playerId);
    if (!p) bail('not_found', 'No such player');
    if (p.status === 'removed') bail('not_allowed', 'You have been removed from the game');
    const r = applyAction(s, p, action, now, deviceId);
    const input: PendingInput = { playerId, kind: slot.kind, key: slot.key, value: clone(action), at: now, seq: seqOf(action), deviceId };
    return r === 'stale' ? { ok: true, input, ignored: true } : { ok: true, input };
  } catch (e) {
    if (e instanceof EngineError) return { ok: false, error: e.code, message: e.message };
    throw e;
  }
}

function orderKey(x: PendingInput): string {
  return JSON.stringify([x.playerId, x.kind, x.key, x.deviceId ?? null, x.value]);
}

/** Distinct inputs with at <= now in the fixed fold order. */
function foldOrder(inputs: PendingInput[], now: Ms): PendingInput[] {
  const seen = new Set<string>();
  const out: PendingInput[] = [];
  for (const x of inputs) {
    if (!x || typeof x.at !== 'number' || x.at > now) continue;
    const id = `${x.at}|${x.seq}|${orderKey(x)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(x);
  }
  return out.sort((a, b) => a.at - b.at || a.seq - b.seq || (orderKey(a) < orderKey(b) ? -1 : orderKey(a) > orderKey(b) ? 1 : 0));
}

/**
 * Folds pending inputs into the state (see the contract above). Refused or stale inputs change
 * nothing but still count towards rev. Returns the same object only when there is no input to fold.
 */
export function applyInputs(state: GameState, inputs: PendingInput[], now: Ms): GameState {
  const ordered = foldOrder(inputs ?? [], now);
  if (ordered.length === 0) return state;
  const s = clone(state);
  s.rev += INPUT_REV_WEIGHT * ordered.length;
  for (const input of ordered) {
    runTick(s, input.at);
    const p = s.players.find((x) => x.id === input.playerId);
    if (!p || p.status === 'removed') continue;
    try {
      if (applyAction(s, p, input.value, input.at, input.deviceId ?? null) === 'changed') s.rev += 1;
    } catch (e) {
      if (!(e instanceof EngineError)) throw e;
    }
  }
  s.updatedAt = Math.max(s.updatedAt, ordered[ordered.length - 1].at);
  return s;
}

/** Old single-call path: validate then apply at once (rev + 1 when something changed). */
export function applyOne(state: GameState, playerId: string, action: PlayerAction, now: Ms, deviceId: string | null = null): EngineResult {
  const v = validateInput(state, playerId, action, now, deviceId);
  if (!v.ok) return { ok: false, error: v.error, message: v.message };
  if (v.ignored) return { ok: true, state, ignored: true };
  const s = clone(state);
  runTick(s, now);
  const p = s.players.find((x) => x.id === playerId)!;
  try {
    const r = applyAction(s, p, action, now, deviceId);
    if (r === 'changed') {
      s.rev += 1;
      s.updatedAt = Math.max(s.updatedAt, now);
    }
  } catch (e) {
    if (e instanceof EngineError) return { ok: false, error: e.code, message: e.message };
    throw e;
  }
  return { ok: true, state: s };
}

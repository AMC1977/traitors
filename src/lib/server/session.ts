import { randomBytes, randomInt } from 'node:crypto';
import type { Actor, EngineCtx, EngineResult, ErrorCode, GameState, Ms, PendingInput, Rng } from '@/lib/types';
import { applyInputs, mulberry32, tick } from '@/lib/engine';
import { getStore, isDuplicateKeyError, presenceInState, type PlayerTokenInfo, type ServerStore, type TokenRow } from '@/lib/store';
import { ApiFailure } from './http';
import { loadInputs, loadStored, rememberState } from './stateCache';

const BASE62 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const JOIN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
/** CAS attempts before `conflict` (TECH_SPEC 7.1 says 5; raised after review for busy answer windows). */
export const MAX_ATTEMPTS = 10;

export function randomFrom(alphabet: string, n: number): string {
  let out = '';
  for (let i = 0; i < n; i++) out += alphabet[randomInt(alphabet.length)];
  return out;
}

/** `${prefix}_` + 10 random base62 chars. */
export function newId(prefix: string): string {
  return `${prefix}_${randomFrom(BASE62, 10)}`;
}

/** 18 random bytes, base64url (24 chars). */
export function newToken(): string {
  return randomBytes(18).toString('base64url');
}

export function newJoinCode(): string {
  return randomFrom(JOIN_ALPHABET, 5);
}

export function makeCtx(now: Ms, actor: Actor): EngineCtx {
  return { now, rng: Math.random, actor, newId, newToken };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Jittered backoff, growing with the attempt number, capped at ~150 ms. */
function backoff(attempt: number): Promise<void> {
  const cap = Math.min(150, 40 + attempt * 20);
  return sleep(10 + Math.floor(Math.random() * (cap - 10)));
}

/** Token rows for a state; `deviceId` mirrors `activeDeviceId` for the cheap moved-device check. */
function tokenRows(state: GameState): TokenRow[] {
  return state.players
    .filter((p): p is typeof p & { token: string } => typeof p.token === 'string' && p.token.length > 0)
    .map((p) => ({ token: p.token, playerId: p.id, deviceId: p.activeDeviceId }));
}

function tokenKey(state: GameState): string {
  return tokenRows(state)
    .map((t) => `${t.token}:${t.playerId}:${t.deviceId ?? ''}`)
    .sort()
    .join('|');
}

export async function syncTokens(store: ServerStore, state: GameState): Promise<void> {
  await store.syncPlayerTokens(state.id, tokenRows(state), state.version);
}

/**
 * Token rows are a cache of the state. After a committed write a failed sync is
 * logged, never reported: polls heal the row from the state, and every host action
 * and claim re-syncs.
 */
export async function syncTokensBestEffort(store: ServerStore, state: GameState): Promise<void> {
  try {
    await syncTokens(store, state);
  } catch (e) {
    console.error('[api] token sync failed (will heal on a later request):', e instanceof Error ? e.message : e);
  }
}

export type StepOutcome<T> =
  | { ok: true; state: GameState; extra: T }
  | { ok: false; error: ErrorCode; message: string };

export interface SessionResult<T> {
  /** The state as stored after this request (or as it would be stored, if a read lost a write race). */
  state: GameState;
  /**
   * The live state for views: `state` with every pending input folded and ticked to
   * `now`. Never stored directly.
   */
  live: GameState;
  /** inputs_rev at load time; views expose `rev = live.rev + inputsRev`. */
  inputsRev: number;
  /** Pending inputs as loaded (for folding a just-submitted input in memory). */
  inputs: PendingInput[];
  now: Ms;
  extra: T;
}

/**
 * How far behind `now` a READ may tick the stored state. An input validated at
 * time t is committed by t + (submit latency); a read that cuts at now - GRACE and
 * reads the inputs after `now` therefore sees every input with at <= cut, so no
 * persisted state ever closes a window over an input still in flight. The player
 * action route refuses to acknowledge an input whose submit took longer than
 * INPUT_ACK_LIMIT_MS (< GRACE). Views are always live (folded and ticked to now).
 */
export const INPUT_GRACE_MS = 2000;
export const INPUT_ACK_LIMIT_MS = 1500;

/** Deterministic bot randomness per state, so every instance computes the same live state. */
export function rngFor(state: GameState): Rng {
  return mulberry32(((state.botSeed >>> 0) ^ Math.imul(state.rev + 1, 2654435761)) >>> 0);
}

/**
 * How far the stored inputs have been folded into this state: every input with
 * at <= this is already in it. A server-owned field kept in the state JSON (engine
 * clones preserve it; views never read it). Stored input times are commit-ordered,
 * and every write guards on inputs_rev, so the boundary is exact: an input saved
 * after the write that set it always has a later `at`, unless its save took longer
 * than the grace period, in which case it is (correctly) never folded and never
 * confirmed. Without it, an input already folded but not yet deleted (or still in a
 * cached list) would be counted again, inflating the poll cursor on some instances.
 */
const FOLDED_KEY = 'inputsFoldedThrough';

export function foldedThrough(state: GameState): Ms {
  const v = (state as unknown as Record<string, unknown>)[FOLDED_KEY];
  return typeof v === 'number' ? v : 0;
}

function withFoldedThrough(state: GameState, at: Ms): GameState {
  const next = Math.max(foldedThrough(state), at);
  if (next === foldedThrough(state)) return state;
  return { ...state, [FOLDED_KEY]: next } as GameState;
}

/** Inputs not yet folded into `state`. */
export function unfolded(state: GameState, inputs: PendingInput[]): PendingInput[] {
  const f = foldedThrough(state);
  return f > 0 ? inputs.filter((i) => i.at > f) : inputs;
}

/** Fold pending inputs up to `at` (in `at` order), then tick to `at`. Same object if nothing changed. */
export function settle(state: GameState, inputs: PendingInput[], at: Ms): GameState {
  const pending = unfolded(state, inputs);
  const folded = pending.length ? applyInputs(state, pending, at) : state;
  return tick(folded, at, rngFor(folded));
}

export interface RunOpts {
  /** Fixed request-arrival time used on every attempt (mutations). Default: fresh per attempt. */
  now?: Ms;
  /** Re-sync token rows even if they look unchanged. */
  forceSync?: boolean;
  /**
   * 'now': fold and tick the stored state to `now` before the step (host actions, which
   * act on the current step). 'grace' (default): only to now - INPUT_GRACE_MS.
   */
  persistTo?: 'now' | 'grace';
  /** Reads: on a CAS conflict, do not retry; serve the computed state unsaved. */
  readOnly?: boolean;
  /**
   * Reads only. 'always' (default): persist the fold/tick whenever it changes the
   * stored state (the console's poll, one writer per second). 'lagging': persist only
   * when the stored state is more than PERSIST_LAG_MS behind the cut (phones and
   * screens: a fallback for when no console is polling), so dozens of pollers do not
   * all race to write the same ~100 KB state.
   */
  persist?: 'always' | 'lagging';
  /** CAS attempts before `conflict` (default MAX_ATTEMPTS). */
  maxAttempts?: number;
}

export const PERSIST_LAG_MS = 5000;

/** Whether the stored state is behind `cut2` (an input or a deadline older than it is not yet folded). */
function lagsBehind(state: GameState, inputs: PendingInput[], cut2: Ms): boolean {
  if (inputs.some((i) => i.at <= cut2)) return true;
  const ph = state.phase;
  if ((state.status === 'lobby' || state.status === 'in_game') && ph && ph.pausedAt == null && !ph.waitingForHost) {
    if (ph.endsAt != null && ph.endsAt <= cut2) return true;
  }
  return false;
}

/**
 * The request pipeline: load (cached by version) with pending inputs, fold inputs and
 * tick (to the persist cut), apply `step`, CAS if anything changed, then delete the
 * inputs that the written state now holds. On conflict, reload and redo (up to
 * MAX_ATTEMPTS, jittered backoff), then `conflict`; reads (`readOnly`) instead serve
 * what they computed. A committed write is never reported as a failure.
 */
export async function runSession<T>(
  sessionId: string,
  step: (settled: GameState, now: Ms) => StepOutcome<T>,
  store: ServerStore = getStore(),
  opts?: RunOpts,
): Promise<SessionResult<T>> {
  const attempts = opts?.maxAttempts ?? MAX_ATTEMPTS;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0) await backoff(attempt);
    // `now` is fixed before reading inputs (see INPUT_GRACE_MS).
    const now = opts?.now ?? Date.now();
    const cut = opts?.persistTo === 'now' ? now : now - INPUT_GRACE_MS;
    const loadedAll = await loadStored(store, sessionId);
    if (!loadedAll) throw new ApiFailure('not_found', 'Session not found.');
    const { stored, meta } = loadedAll;
    const inputs = await loadInputs(store, sessionId, meta.inputsRev);
    const loaded = stored.state;
    const settled = settle(loaded, inputs, cut);
    const outcome = step(settled, now);
    const stepped = outcome.ok ? (outcome.state === settled ? settled : tick(outcome.state, cut, rngFor(outcome.state))) : settled;
    // Any write records that every input up to `cut` is now in the state (kept across
    // engine steps that rebuild the state, such as undo).
    const target =
      stepped === loaded ? loaded : withFoldedThrough(Object.assign({}, stepped, { [FOLDED_KEY]: foldedThrough(loaded) }) as GameState, cut);
    // A lagging-only read writes when its step changed something, or the store is well behind.
    const skipWrite =
      opts?.readOnly && opts.persist === 'lagging' && (!outcome.ok || outcome.state === settled) && !lagsBehind(loaded, unfolded(loaded, inputs), cut - PERSIST_LAG_MS);
    if (target !== loaded && !skipWrite) {
      const v = await store.casSession(sessionId, stored.version, target, meta.inputsRev);
      if (v === null) {
        if (!opts?.readOnly || !outcome.ok) continue;
      } else {
        target.version = v;
        rememberState(store, sessionId, v, target);
        // Committed: from here on nothing may turn this into a failure response.
        if (opts?.forceSync || tokenKey(target) !== tokenKey(loaded)) await syncTokensBestEffort(store, target);
        await deleteFoldedBestEffort(store, sessionId, inputs, cut);
      }
    } else if (opts?.forceSync && outcome.ok) {
      await syncTokensBestEffort(store, target);
    }
    if (!outcome.ok) throw new ApiFailure(outcome.error, outcome.message);
    const live = settle(target, inputs, now);
    return { state: target, live, inputsRev: meta.inputsRev, inputs, now, extra: outcome.extra };
  }
  throw new ApiFailure('conflict', 'The game is busy. Try again.');
}

/**
 * After a committed write that folded every input with at <= cut, those inputs are
 * in the stored state (or were refused at their own time, which folding again would
 * repeat), so they can go. Exact (slot, seq, at) matches only: a newer tap survives.
 */
async function deleteFoldedBestEffort(store: ServerStore, sessionId: string, inputs: PendingInput[], cut: Ms): Promise<void> {
  const done = inputs.filter((i) => i.at <= cut);
  if (!done.length) return;
  try {
    await store.deleteInputs(sessionId, done);
  } catch (e) {
    console.error('[api] deleting folded inputs failed (harmless, folding is idempotent):', e instanceof Error ? e.message : e);
  }
}

/** Load, fold and tick (persisting if that changed anything; never retried). */
export function loadTicked(sessionId: string, store?: ServerStore): Promise<SessionResult<undefined>> {
  return runSession(sessionId, (s) => ({ ok: true, state: s, extra: undefined }), store, { readOnly: true });
}

/** Load, fold, tick to now, then apply an engine mutation built with a fresh ctx for this attempt (host actions). */
export function mutateSession(
  sessionId: string,
  actor: Actor,
  fn: (state: GameState, ctx: EngineCtx) => EngineResult,
  store?: ServerStore,
  requestNow: Ms = Date.now(),
): Promise<SessionResult<undefined>> {
  return runSession(
    sessionId,
    (s, now) => {
      const r = fn(s, makeCtx(now, actor));
      return r.ok ? { ok: true, state: r.state, extra: undefined } : r;
    },
    store,
    { now: requestNow, forceSync: true, persistTo: 'now' },
  );
}

/**
 * The poll cursor: inputsRev * CURSOR_SPAN + rev. inputs_rev only grows, so any new
 * input moves the cursor up whatever the fold did to rev; with inputs_rev unchanged,
 * the live rev only grows (persisting a fold or a deadline never lowers it). A plain
 * sum could repeat: one more input (+1) and one fewer fold (-1) gave the same number
 * for different content. Fast paths compare the same composition of stored values.
 */
export const CURSOR_SPAN = 1_000_000;

export function cursorOf(rev: number, inputsRev: number): number {
  return inputsRev * CURSOR_SPAN + rev;
}

export function viewRev(state: GameState, inputsRev: number): number {
  return cursorOf(state.rev, inputsRev);
}

/** Returns a copy of a view with the combined poll cursor. */
export function withViewRev<V extends { rev: number }>(view: V, state: GameState, inputsRev: number): V {
  return { ...view, rev: viewRev(state, inputsRev) };
}

/**
 * Whether a computed view with cursor `rev` may be answered as "unchanged" for `since`.
 * Never in bot sessions: bots act inside tick with randomness, so two computations of
 * the same cursor can differ.
 */
export function unchangedOk(since: number | null, rev: number, state: GameState): boolean {
  return since !== null && since === rev && !presenceInState(state);
}

/**
 * Inserts a freshly created session. On a duplicate join code or screen token,
 * regenerates both and retries (5 times). Then syncs player tokens.
 */
export async function insertNewSession(state: GameState, store: ServerStore = getStore()): Promise<GameState> {
  let s = state;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      await store.createSession(s);
      s.version = 1;
      if (tokenRows(s).length > 0) await syncTokensBestEffort(store, s);
      return s;
    } catch (e) {
      if (!isDuplicateKeyError(e)) throw e;
      s = { ...s, joinCode: newJoinCode(), screenToken: newToken() };
    }
  }
  throw new ApiFailure('conflict', 'Could not allocate a unique join code. Try again.');
}

/** Resolves the player (and presence row) for a request's token, or throws `unauthorized`. */
export async function playerForToken(token: string | null, store: ServerStore = getStore()): Promise<PlayerTokenInfo> {
  if (!token) throw new ApiFailure('unauthorized', 'Missing player token.');
  const hit = await store.findPlayerByToken(token);
  if (!hit) throw new ApiFailure('unauthorized', 'This link is not valid.');
  return hit;
}

/** Whether `deviceId` is not the player's active device (TECH_SPEC 5.11). */
export function isMoved(state: GameState, playerId: string, deviceId: string | null): boolean {
  const p = state.players.find((x) => x.id === playerId);
  if (!p || p.activeDeviceId === null) return false;
  return deviceId !== p.activeDeviceId;
}

/** Whether the token row's device mirror disagrees with the state (stale or failed sync). */
export function rowOutOfSync(rowDeviceId: string | null, state: GameState, playerId: string): boolean {
  const p = state.players.find((x) => x.id === playerId);
  return !!p && (p.activeDeviceId ?? null) !== rowDeviceId;
}

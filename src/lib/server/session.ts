import { randomBytes, randomInt } from 'node:crypto';
import type { Actor, EngineCtx, EngineResult, ErrorCode, GameState, Ms } from '@/lib/types';
import { tick } from '@/lib/engine';
import { getStore, isDuplicateKeyError, type PlayerTokenInfo, type ServerStore, type TokenRow } from '@/lib/store';
import { ApiFailure } from './http';
import { loadStored, rememberState } from './stateCache';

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
  /** The state after the step (as stored). */
  state: GameState;
  now: Ms;
  extra: T;
}

/**
 * The request pipeline (TECH_SPEC 7.1): load, tick, apply `step`, tick again (so
 * early exits an action triggers happen at once, which the cheap poll relies on),
 * then CAS if anything changed. On conflict, reload and redo the whole step (up to
 * MAX_ATTEMPTS, jittered backoff), then `conflict`. `step` may return the same state
 * object to mean "no change". An error outcome still persists the tick (if any) and
 * then throws ApiFailure.
 *
 * `opts.forceSync`: re-sync token rows even if they look unchanged (heals a sync
 * that failed after an earlier successful CAS; rows are a cache of the state).
 *
 * `opts.now`: a fixed request-arrival time used on every attempt (mutations), so
 * a retry after a conflict never turns an on-time answer into `too_late`. Reads
 * omit it and take a fresh time per attempt.
 */
export async function runSession<T>(
  sessionId: string,
  step: (ticked: GameState, now: Ms) => StepOutcome<T>,
  store: ServerStore = getStore(),
  opts?: { now?: Ms; forceSync?: boolean },
): Promise<SessionResult<T>> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) await backoff(attempt);
    const stored = await loadStored(store, sessionId);
    if (!stored) throw new ApiFailure('not_found', 'Session not found.');
    const now = opts?.now ?? Date.now();
    const loaded = stored.state;
    const ticked = tick(loaded, now, Math.random);
    const outcome = step(ticked, now);
    const target = outcome.ok ? (outcome.state === ticked ? ticked : tick(outcome.state, now, Math.random)) : ticked;
    if (target !== loaded) {
      const v = await store.casSession(sessionId, stored.version, target);
      if (v === null) continue;
      target.version = v;
      rememberState(store, sessionId, v, target);
      // Committed: from here on nothing may turn this into a failure response.
      if (opts?.forceSync || tokenKey(target) !== tokenKey(loaded)) await syncTokensBestEffort(store, target);
    } else if (opts?.forceSync && outcome.ok) {
      await syncTokensBestEffort(store, target);
    }
    if (!outcome.ok) throw new ApiFailure(outcome.error, outcome.message);
    return { state: target, now, extra: outcome.extra };
  }
  throw new ApiFailure('conflict', 'The game is busy. Try again.');
}

/** Load and tick (persisting the tick if it changed anything). */
export function loadTicked(sessionId: string, store?: ServerStore): Promise<SessionResult<undefined>> {
  return runSession(sessionId, (s) => ({ ok: true, state: s, extra: undefined }), store);
}

/** Load, tick, then apply an engine mutation built with a fresh ctx for this attempt. */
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
    { now: requestNow, forceSync: true },
  );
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

import { randomBytes, randomInt } from 'node:crypto';
import type { Actor, EngineCtx, EngineResult, ErrorCode, GameState, Ms, Store } from '@/lib/types';
import { tick } from '@/lib/engine';
import { getStore, isDuplicateKeyError } from '@/lib/store';
import { ApiFailure } from './http';

const BASE62 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const JOIN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const MAX_ATTEMPTS = 5;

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

function backoff(): Promise<void> {
  return sleep(20 + Math.floor(Math.random() * 61));
}

/** Sorted `token:playerId` list, to detect changes needing a token sync. */
function tokenPairs(state: GameState): { token: string; playerId: string }[] {
  return state.players
    .filter((p): p is typeof p & { token: string } => typeof p.token === 'string' && p.token.length > 0)
    .map((p) => ({ token: p.token, playerId: p.id }));
}

function tokenKey(state: GameState): string {
  return tokenPairs(state)
    .map((t) => `${t.token}:${t.playerId}`)
    .sort()
    .join('|');
}

export async function syncTokens(store: Store, state: GameState): Promise<void> {
  await store.syncPlayerTokens(state.id, tokenPairs(state));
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
 * The request pipeline (TECH_SPEC 7.1): load, tick, apply `step`, CAS the result if
 * it changed. On conflict, reload and redo the whole step (up to 5 attempts with
 * 20-80 ms backoff), then `conflict`. `step` may return the same state object to
 * mean "no change". An error outcome still persists the tick (if any) and then
 * throws ApiFailure.
 */
export async function runSession<T>(
  sessionId: string,
  step: (ticked: GameState, now: Ms) => StepOutcome<T>,
  store: Store = getStore(),
): Promise<SessionResult<T>> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) await backoff();
    const stored = await store.getSession(sessionId);
    if (!stored) throw new ApiFailure('not_found', 'Session not found.');
    const now = Date.now();
    const loaded = stored.state;
    const ticked = tick(loaded, now, Math.random);
    const outcome = step(ticked, now);
    const target = outcome.ok ? outcome.state : ticked;
    if (target !== loaded) {
      const v = await store.casSession(sessionId, stored.version, target);
      if (v === null) continue;
      target.version = v;
      if (tokenKey(target) !== tokenKey(loaded)) await syncTokens(store, target);
    }
    if (!outcome.ok) throw new ApiFailure(outcome.error, outcome.message);
    return { state: target, now, extra: outcome.extra };
  }
  throw new ApiFailure('conflict', 'The game is busy. Try again.');
}

/** Load and tick (persisting the tick if it changed anything). */
export function loadTicked(sessionId: string, store?: Store): Promise<SessionResult<undefined>> {
  return runSession(sessionId, (s) => ({ ok: true, state: s, extra: undefined }), store);
}

/** Load, tick, then apply an engine mutation built with a fresh ctx for this attempt. */
export function mutateSession(
  sessionId: string,
  actor: Actor,
  fn: (state: GameState, ctx: EngineCtx) => EngineResult,
  store?: Store,
): Promise<SessionResult<undefined>> {
  return runSession(
    sessionId,
    (s, now) => {
      const r = fn(s, makeCtx(now, actor));
      return r.ok ? { ok: true, state: r.state, extra: undefined } : r;
    },
    store,
  );
}

/**
 * Inserts a freshly created session. On a duplicate join code or screen token,
 * regenerates both and retries (5 times). Then syncs player tokens.
 */
export async function insertNewSession(state: GameState, store: Store = getStore()): Promise<GameState> {
  let s = state;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      await store.createSession(s);
      s.version = 1;
      if (tokenPairs(s).length > 0) await syncTokens(store, s);
      return s;
    } catch (e) {
      if (!isDuplicateKeyError(e)) throw e;
      s = { ...s, joinCode: newJoinCode(), screenToken: newToken() };
    }
  }
  throw new ApiFailure('conflict', 'Could not allocate a unique join code. Try again.');
}

/** Resolves the player for a request's token, or throws `unauthorized`. */
export async function playerForToken(
  token: string | null,
  store: Store = getStore(),
): Promise<{ sessionId: string; playerId: string }> {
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

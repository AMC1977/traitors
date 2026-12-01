import type { EngineCtx, EngineResult, GameState, Ms } from '@/lib/types';
import { getStore, PRESENCE_WRITE_MS, type PlayerTokenInfo, type ServerStore } from '@/lib/store';
import { deviceIdHeader, playerToken } from './auth';
import { ApiFailure } from './http';
import { isMoved, makeCtx, playerForToken, rowOutOfSync, runSession, syncTokensBestEffort, type SessionResult } from './session';

export interface PlayerRequest {
  store: ServerStore;
  token: string;
  info: PlayerTokenInfo;
  sessionId: string;
  playerId: string;
  deviceId: string | null;
  /** Request arrival time (fixed across CAS retries). */
  arrivedAt: Ms;
}

export async function resolvePlayerRequest(req: Request): Promise<PlayerRequest> {
  const arrivedAt = Date.now();
  const store = getStore();
  const token = playerToken(req);
  const info = await playerForToken(token, store);
  return { store, token: token!, info, sessionId: info.sessionId, playerId: info.playerId, deviceId: deviceIdHeader(req), arrivedAt };
}

export function playerExists(state: GameState, playerId: string): boolean {
  return state.players.some((p) => p.id === playerId);
}

/**
 * True when the token row says the requester IS the active device (or none is set),
 * so the cheap path may answer. A mismatch never means "moved" by itself: the row is
 * only a cache, so the caller falls through to the state, which decides.
 */
export function rowMatchesDevice(pr: PlayerRequest): boolean {
  return pr.info.deviceId === null || pr.deviceId === pr.info.deviceId;
}

/** Re-syncs the token rows when the row's device mirror disagrees with the state. */
export async function healRowIfStale(pr: PlayerRequest, state: GameState): Promise<void> {
  if (rowOutOfSync(pr.info.deviceId, state, pr.playerId)) await syncTokensBestEffort(pr.store, state);
}

/** Presence: one tiny row update at most every 15 s; never touches the state or rev. */
export async function touchPresence(pr: PlayerRequest, now: Ms): Promise<void> {
  if (pr.info.lastSeenAt == null || now - pr.info.lastSeenAt > PRESENCE_WRITE_MS) {
    await pr.store.touchPlayerPresence(pr.token, now);
  }
}

/**
 * Runs a player mutation at the request's arrival time: player must exist; unless
 * `skipDeviceCheck`, the request device must be the active device (else `moved`).
 */
export function mutateAsPlayer(
  pr: PlayerRequest,
  fn: (state: GameState, ctx: EngineCtx) => EngineResult,
  opts?: { skipDeviceCheck?: boolean; forceSync?: boolean; maxAttempts?: number },
): Promise<SessionResult<undefined>> {
  return runSession(
    pr.sessionId,
    (s, now) => {
      if (!playerExists(s, pr.playerId)) return { ok: false, error: 'unauthorized', message: 'This link is no longer valid.' };
      if (!opts?.skipDeviceCheck && isMoved(s, pr.playerId, pr.deviceId)) {
        return { ok: false, error: 'moved', message: 'This player is now using another device.' };
      }
      const r = fn(s, makeCtx(now, `player:${pr.playerId}`));
      return r.ok ? { ok: true, state: r.state, extra: undefined } : r;
    },
    pr.store,
    { now: pr.arrivedAt, forceSync: opts?.forceSync, maxAttempts: opts?.maxAttempts },
  );
}

export function requireDeviceId(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new ApiFailure('bad_request', 'A device id is required.');
  const v = value.trim();
  if (v.length > 100) throw new ApiFailure('bad_request', 'The device id is too long.');
  return v;
}

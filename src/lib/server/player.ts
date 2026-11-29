import type { EngineCtx, EngineResult, GameState, Store } from '@/lib/types';
import { getStore } from '@/lib/store';
import { deviceIdHeader, playerToken } from './auth';
import { ApiFailure } from './http';
import { isMoved, makeCtx, playerForToken, runSession, type SessionResult } from './session';

export interface PlayerRequest {
  store: Store;
  sessionId: string;
  playerId: string;
  deviceId: string | null;
}

export async function resolvePlayerRequest(req: Request): Promise<PlayerRequest> {
  const store = getStore();
  const { sessionId, playerId } = await playerForToken(playerToken(req), store);
  return { store, sessionId, playerId, deviceId: deviceIdHeader(req) };
}

export function playerExists(state: GameState, playerId: string): boolean {
  return state.players.some((p) => p.id === playerId);
}

/**
 * Runs a player mutation: player must exist; unless `skipDeviceCheck`, the request
 * device must be the active device (else `moved`).
 */
export function mutateAsPlayer(
  pr: PlayerRequest,
  fn: (state: GameState, ctx: EngineCtx) => EngineResult,
  opts?: { skipDeviceCheck?: boolean },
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
  );
}

export function requireDeviceId(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new ApiFailure('bad_request', 'A device id is required.');
  const v = value.trim();
  if (v.length > 100) throw new ApiFailure('bad_request', 'The device id is too long.');
  return v;
}

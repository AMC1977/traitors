import type { GameState, HostOrigin, OriginRecord, SessionOrigins } from '@/lib/types';

/** At most this many host records are kept per session (the newest win). */
export const MAX_HOST_ORIGINS = 10;

/** A session's origins, with empty defaults for sessions made before they were recorded. */
export function originsOf(state: GameState): SessionOrigins {
  return { creator: state.origins?.creator ?? null, hosts: state.origins?.hosts ?? [] };
}

/** One line for lists: "203.0.113.7 · London, GB · Mac · Chrome". */
export function originLine(o: OriginRecord): string {
  const place = [o.city, o.country].filter(Boolean).join(', ');
  return [o.ip, place, o.device].filter(Boolean).join(' · ');
}

/** Records where the session was created from. Returns a new state. */
export function withCreatorOrigin(state: GameState, origin: OriginRecord): GameState {
  return { ...state, origins: { ...originsOf(state), creator: origin } };
}

/**
 * Records where a house party host joined from. A repeat from the same address and
 * device by the same player only moves its time on. Returns a new state.
 */
export function withHostOrigin(state: GameState, origin: OriginRecord, playerId: string): GameState {
  const cur = originsOf(state);
  const name = state.players.find((p) => p.id === playerId)?.name ?? '';
  const entry: HostOrigin = { ...origin, playerName: name };
  const rest = cur.hosts.filter((h) => !(h.ip === entry.ip && h.device === entry.device && h.playerName === entry.playerName));
  return { ...state, origins: { creator: cur.creator, hosts: [...rest, entry].slice(-MAX_HOST_ORIGINS) } };
}

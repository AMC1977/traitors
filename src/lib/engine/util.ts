import type { Actor, EngineResult, ErrorCode, GameState, Ms, Player, Team } from '@/lib/types';
import { CONNECTED_MS } from './defaults';

export function clone<T>(v: T): T {
  return structuredClone(v);
}

export function fail(error: ErrorCode, message: string): EngineResult {
  return { ok: false, error, message };
}

export function ok(state: GameState): EngineResult {
  return { ok: true, state };
}

/** Thrown inside mutation helpers; converted to an EngineResult by the dispatchers. */
export class EngineError extends Error {
  code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export function bail(code: ErrorCode, message: string): never {
  throw new EngineError(code, message);
}

export function addLog(
  s: GameState,
  at: Ms,
  action: string,
  actor: Actor,
  detail: Record<string, string | number | boolean | null> = {},
): void {
  s.logSeq += 1;
  s.log.push({
    seq: s.logSeq,
    at,
    status: s.status,
    phase: s.phase ? s.phase.phase : null,
    action,
    actor,
    detail,
  });
  if (s.log.length > LOG_KEEP) s.log.splice(0, s.log.length - LOG_KEEP);
}

/** Most recent log entries kept in state; `logSeq` is the running count. */
export const LOG_KEEP = 150;

export function bump(s: GameState, now: Ms): void {
  s.rev += 1;
  s.updatedAt = Math.max(s.updatedAt, now);
}

export function playerById(s: GameState, id: string): Player | undefined {
  return s.players.find((p) => p.id === id);
}

export function teamById(s: GameState, id: string): Team | undefined {
  return s.teams.find((t) => t.id === id);
}

export function teamMembers(s: GameState, teamId: string): Player[] {
  return s.players.filter((p) => p.teamId === teamId);
}

/** A house-party session (SPEC 9). */
export function isHouse(s: Pick<GameState, 'settings'>): boolean {
  return s.settings.mode === 'house';
}

/** Teams with briefingMode 'eyes_down': roles are drawn at START, not at publish (MODIFICATIONS 4). */
export function rolesAtStart(s: Pick<GameState, 'settings'>): boolean {
  return !isHouse(s) && s.settings.briefingMode === 'eyes_down';
}

/** Traitors learn the answers in an EYES_DOWN step before each round (house, or teams with eyes down). */
export function usesEyesDown(s: Pick<GameState, 'settings'>): boolean {
  return isHouse(s) || rolesAtStart(s);
}

/** Living members a team needs to hold a vote: 3 in teams, 5 at a house table. */
export function voteFloor(s: Pick<GameState, 'settings'>): number {
  return isHouse(s) ? 5 : 3;
}

/** Skip reason for a team below the vote floor. */
export function floorReason(s: Pick<GameState, 'settings'>): 'two_left' | 'too_few' {
  return isHouse(s) ? 'too_few' : 'two_left';
}

export function livingMembers(s: GameState, teamId: string): Player[] {
  return s.players.filter((p) => p.teamId === teamId && p.status === 'active');
}

export function activePlayers(s: GameState): Player[] {
  return s.players.filter((p) => p.status === 'active');
}

export function nonRemoved(s: GameState): Player[] {
  return s.players.filter((p) => p.status !== 'removed');
}

export function isConnected(p: Player, now: Ms): boolean {
  return p.lastSeenAt != null && now - p.lastSeenAt < CONNECTED_MS;
}

export function normName(name: string): string {
  return name.trim().toLowerCase();
}

export function validName(name: unknown): name is string {
  if (typeof name !== 'string') return false;
  const t = name.trim();
  return t.length >= 1 && t.length <= 24;
}

/** Natural-English list: "a", "a and b", "a, b and c". */
export function listText(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
}

/**
 * Jury pick limit: public traitor count minus traitors already revealed, minus the juror
 * themself if they are a traitor not yet revealed (MODIFICATIONS 11). Never below 1 while picks
 * are open, so a juror always has someone to name (MODIFICATIONS 3). Each successor named (the room
 * is told, never who) adds one.
 */
export function maxPicks(s: GameState, jurorId: string | null = null): number {
  const revealed = s.players.filter((p) => p.role === 'traitor' && p.roleRevealedAt != null).length;
  const successors = s.tables.reduce((k, rec) => k + rec.teams.filter((tt) => tt.successor?.playerId != null).length, 0);
  let n = (s.publicTraitorCount ?? 0) + successors - revealed;
  const me = jurorId ? s.players.find((p) => p.id === jurorId) : undefined;
  if (me && me.role === 'traitor' && me.roleRevealedAt == null) n -= 1;
  return Math.max(1, n);
}

import type { GameState, Ms, PendingInput, SessionSummary, Store } from '@/lib/types';
import { summarize } from '@/lib/engine';

/** A player token row, including presence kept outside the state blob. */
export interface PlayerTokenInfo {
  sessionId: string;
  playerId: string;
  /** Mirror of the player's `activeDeviceId` (kept in sync on every state write). */
  deviceId: string | null;
  /** Presence, written at most every 15 s without touching the state. */
  lastSeenAt: Ms | null;
}

export interface TokenRow {
  token: string;
  playerId: string;
  deviceId?: string | null;
}

/** Cheap per-session columns, readable without loading the state. */
export interface SessionMeta {
  /** Storage version (for the in-memory state cache). */
  version: number;
  rev: number;
  /** Bumped atomically by every submitted player input (viewers' cursor = rev + inputsRev). */
  inputsRev: number;
  /** Next time a tick could change anything; null = nothing until an action; 0 = always reload. */
  wakeAt: Ms | null;
  screenSeenAt: Ms | null;
}

export interface PresenceRow {
  playerId: string;
  deviceId: string | null;
  lastSeenAt: Ms | null;
}

/** The frozen `Store` plus the cheap-poll and presence operations the server uses. */
export interface ServerStore extends Store {
  findPlayerByToken(token: string): Promise<PlayerTokenInfo | null>;
  /**
   * Replaces the session's token rows with exactly these; keeps each surviving
   * row's lastSeenAt. With `stateVersion` (the state version the rows come from),
   * concurrent syncs converge: a row is only overwritten by a sync from the same
   * or a newer version, and only rows from older versions are deleted.
   */
  syncPlayerTokens(sessionId: string, tokens: TokenRow[], stateVersion?: number): Promise<void>;
  getSessionMeta(sessionId: string): Promise<SessionMeta | null>;
  /** Single-row presence write; never touches the state or rev. */
  touchPlayerPresence(token: string, now: Ms): Promise<void>;
  touchScreenPresence(sessionId: string, now: Ms): Promise<void>;
  listPlayerPresence(sessionId: string): Promise<PresenceRow[]>;
  /** Any rehearsal session with status ended (reads summaries only). */
  hasEndedRehearsal(): Promise<boolean>;
  /** Pending (not yet folded) player inputs of a session. */
  listInputs(sessionId: string): Promise<PendingInput[]>;
  /**
   * Atomically upserts an input into its slot (playerId, kind, key), replacing a
   * stored one only if the new one has a higher seq, or an equal seq and a later
   * `at`, then bumps the session's inputsRev. Returns the new inputsRev.
   */
  submitInput(sessionId: string, input: PendingInput): Promise<number>;
  /** Deletes exactly these inputs (matching slot, seq and at); a newer input in the same slot is kept. */
  deleteInputs(sessionId: string, inputs: PendingInput[]): Promise<void>;
}

export const PRESENCE_WRITE_MS = 15_000;

function hasBots(state: GameState): boolean {
  return state.players.some((p) => p.isBot);
}

/**
 * When `tick` could next change this state on its own. Early exits are applied by
 * the action that triggers them (the server ticks after every mutation), so only
 * deadlines count. Bot sessions in play act inside windows, so they always reload (0).
 */
export function computeWakeAt(state: GameState): Ms | null {
  if (state.status !== 'lobby' && state.status !== 'in_game') return null;
  const ph = state.phase;
  if (!ph || ph.phase === 'LOBBY' || ph.phase === 'ENDED') return null;
  if (hasBots(state)) return 0;
  if (ph.pausedAt != null || ph.waitingForHost) return null;
  return ph.endsAt ?? null;
}

export function summaryOf(state: GameState): SessionSummary {
  return summarize(state);
}

/** Whether every engine-side presence write should still go into the state (bots read it). */
export function presenceInState(state: GameState): boolean {
  return hasBots(state);
}

/** The upsert rule for a slot: does `incoming` replace `stored`? */
export function inputWins(incoming: PendingInput, stored: PendingInput | undefined): boolean {
  if (!stored) return true;
  return incoming.seq > stored.seq || (incoming.seq === stored.seq && incoming.at > stored.at);
}

export function slotKey(i: Pick<PendingInput, 'playerId' | 'kind' | 'key'>): string {
  return `${i.playerId}\u0000${i.kind}\u0000${i.key}`;
}

import type { GameState, Ms, PendingInput, QuestionSet, SessionSummary, Store } from '@/lib/types';
import type { SchemaReport } from './schemaCheck';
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
  /**
   * CAS on the version and, when given, also on inputs_rev: the write fails (null)
   * if any input was submitted after the writer read the inputs, so the writer
   * reloads and folds it. Inputs and state writes are thereby totally ordered.
   */
  casSession(sessionId: string, expectedVersion: number, newState: GameState, expectedInputsRev?: number): Promise<number | null>;
  /** Single-row presence write; never touches the state or rev. */
  touchPlayerPresence(token: string, now: Ms): Promise<void>;
  touchScreenPresence(sessionId: string, now: Ms): Promise<void>;
  listPlayerPresence(sessionId: string): Promise<PresenceRow[]>;
  /** Any rehearsal session with status ended (reads summaries only). */
  hasEndedRehearsal(): Promise<boolean>;
  /** Pending (not yet folded) player inputs of a session. */
  listInputs(sessionId: string): Promise<PendingInput[]>;
  /**
   * Atomically APPENDS an input (engine contract: the stored set only grows until a
   * fold is committed; applyInputs decides which input of a slot wins) and bumps the
   * session's inputsRev, in one statement.
   *
   * Ordering: the stored `at` is the true arrival time, moved later only as far as
   * needed to come after the newest stored input (+1 ms), and never past `latestAt`
   * (the input's own window deadline - 1; pass input.at to never move it). So an input
   * saved later folds after inputs saved before it (it cannot cancel one already
   * confirmed) without ever leaving the window it arrived in.
   * Returns the new inputsRev and the stored at.
   */
  submitInput(sessionId: string, input: PendingInput, latestAt?: number): Promise<{ inputsRev: number; at: number }>;
  /** Deletes exactly these inputs (by inputId); any other input, including a newer tap in the same slot, is kept. */
  deleteInputs(sessionId: string, inputs: PendingInput[]): Promise<void>;
  /** House sealed sets (id 'sealed_<CODE>', with `sealed` metadata). Never part of listQuestionSets. */
  getSealedSet(code: string): Promise<QuestionSet | null>;
  /** Throws a StoreConfigError when the storage has not been migrated for sealed sets. */
  saveSealedSet(set: QuestionSet): Promise<void>;
  /** Blind-draw history: question id -> last used. {} when unavailable (never throws for a missing table). */
  getQuestionUsage(): Promise<Record<string, Ms>>;
  recordQuestionUsage(ids: string[], at: Ms): Promise<void>;
  /** Read-only check that every table, column and function the code needs exists. */
  checkSchema(): Promise<SchemaReport>;
}

/** Storage is missing a table or column this feature needs (run the SQL in supabase/schema.sql). */
export class StoreConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StoreConfigError';
  }
}

export const SEALED_ID_PREFIX = 'sealed_';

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

/** Identity of one stored input: slot plus seq, arrival time and device. */
export function inputId(i: Pick<PendingInput, 'playerId' | 'kind' | 'key' | 'seq' | 'at'> & { deviceId?: string | null }): string {
  return `${i.playerId}\u0000${i.kind}\u0000${storedInputKey(i)}`;
}

/**
 * The `key` column value for one stored input: `<slot key>|<seq>|<at>|<deviceId>`.
 * Making the key unique per input turns the slot-keyed table into an append-only log
 * without a schema change; slot keys never contain '|'.
 */
export function storedInputKey(i: Pick<PendingInput, 'key' | 'seq' | 'at'> & { deviceId?: string | null }): string {
  return `${i.key}|${i.seq}|${i.at}|${i.deviceId ?? ''}`;
}

/** Inverse of storedInputKey: the slot key and device id (rows from before the change have a bare slot key). */
export function parseStoredInputKey(stored: string): { key: string; deviceId: string | null } {
  const parts = stored.split('|');
  if (parts.length < 4) return { key: stored, deviceId: null };
  const deviceId = parts.slice(3).join('|');
  return { key: parts[0], deviceId: deviceId || null };
}

/** The stored time for an input: arrival, moved after `maxAt` if allowed, never past `latestAt`. */
export function orderedAt(arrival: number, maxAt: number, latestAt: number | undefined): number {
  const cap = Math.max(arrival, latestAt ?? arrival);
  return Math.min(Math.max(arrival, maxAt + 1), cap);
}

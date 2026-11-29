import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { GameState, Ms, Question, QuestionSet, SessionSummary, StoredSession } from '@/lib/types';
import { DuplicateKeyError } from './errors';
import {
  computeWakeAt,
  summaryOf,
  type PlayerTokenInfo,
  type PresenceRow,
  type ServerStore,
  type SessionMeta,
  type TokenRow,
} from './types';

interface SessionRow {
  id: string;
  version: number;
  state: GameState;
}

interface QuestionSetRow {
  id: string;
  name: string;
  questions: Question[];
  updated_at: string;
}

function fail(what: string, error: { message: string; code?: string } | null): never {
  throw new Error(`Supabase ${what} failed: ${error?.message ?? 'unknown error'}`);
}

function num(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Columns kept in sync with the state on every write, for cheap reads. */
function derivedColumns(state: GameState) {
  return { rev: state.rev, wake_at: computeWakeAt(state), summary: summaryOf(state) };
}

/**
 * Supabase (Postgres) store. Server only: uses the service role / secret key.
 * Hot paths (polls, presence) read and write single small columns; the state
 * jsonb is read only when a poll has to build a view.
 */
export class SupabaseStore implements ServerStore {
  private db: SupabaseClient;

  constructor(url: string, serverKey: string) {
    this.db = createClient(url, serverKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }

  async getSession(sessionId: string): Promise<StoredSession | null> {
    const { data, error } = await this.db
      .from('sessions')
      .select('id, version, state')
      .eq('id', sessionId)
      .maybeSingle<SessionRow>();
    if (error) fail('getSession', error);
    if (!data) return null;
    const state = data.state;
    state.version = data.version;
    return { state, version: data.version };
  }

  async getSessionMeta(sessionId: string): Promise<SessionMeta | null> {
    const { data, error } = await this.db
      .from('sessions')
      .select('rev, wake_at, screen_seen_at')
      .eq('id', sessionId)
      .maybeSingle<{ rev: number | null; wake_at: number | string | null; screen_seen_at: number | string | null }>();
    if (error) fail('getSessionMeta', error);
    if (!data) return null;
    // Rows written before the migration have no rev: report -1 so polls always load the full state.
    return { rev: data.rev ?? -1, wakeAt: data.rev == null ? 0 : num(data.wake_at), screenSeenAt: num(data.screen_seen_at) };
  }

  async casSession(sessionId: string, expectedVersion: number, newState: GameState): Promise<number | null> {
    const version = expectedVersion + 1;
    const state: GameState = { ...newState, version };
    const { data, error } = await this.db
      .from('sessions')
      .update({ state, version, updated_at: new Date().toISOString(), ...derivedColumns(state) })
      .eq('id', sessionId)
      .eq('version', expectedVersion)
      .select('version');
    if (error) fail('casSession', error);
    if (!data || data.length === 0) return null;
    return version;
  }

  async createSession(state: GameState): Promise<void> {
    const st: GameState = { ...state, version: 1 };
    const { error } = await this.db.from('sessions').insert({
      id: st.id,
      join_code: st.joinCode,
      screen_token: st.screenToken,
      version: 1,
      state: st,
      ...derivedColumns(st),
    });
    if (error) {
      if (error.code === '23505') throw new DuplicateKeyError(error.message);
      fail('createSession', error);
    }
  }

  async deleteSession(sessionId: string): Promise<void> {
    const t = await this.db.from('player_tokens').delete().eq('session_id', sessionId);
    if (t.error) fail('deleteSession(tokens)', t.error);
    const s = await this.db.from('sessions').delete().eq('id', sessionId);
    if (s.error) fail('deleteSession', s.error);
  }

  async listSessions(): Promise<SessionSummary[]> {
    const { data, error } = await this.db.from('sessions').select('id, summary');
    if (error) fail('listSessions', error);
    const rows = (data ?? []) as { id: string; summary: SessionSummary | null }[];
    const out: SessionSummary[] = [];
    for (const row of rows) {
      if (row.summary) {
        out.push(row.summary);
      } else {
        // Pre-migration row: load once and backfill the summary column.
        const s = await this.getSession(row.id);
        if (!s) continue;
        const summary = summaryOf(s.state);
        out.push(summary);
        await this.db.from('sessions').update({ summary }).eq('id', row.id).is('summary', null);
      }
    }
    return out;
  }

  async hasEndedRehearsal(): Promise<boolean> {
    const { data, error } = await this.db
      .from('sessions')
      .select('id')
      .eq('summary->>isRehearsal', 'true')
      .eq('summary->>status', 'ended')
      .limit(1);
    if (error) fail('hasEndedRehearsal', error);
    return (data ?? []).length > 0;
  }

  async findSessionIdByJoinCode(joinCode: string): Promise<string | null> {
    const { data, error } = await this.db
      .from('sessions')
      .select('id')
      .eq('join_code', joinCode)
      .maybeSingle<{ id: string }>();
    if (error) fail('findSessionIdByJoinCode', error);
    return data?.id ?? null;
  }

  async findSessionIdByScreenToken(screenToken: string): Promise<string | null> {
    const { data, error } = await this.db
      .from('sessions')
      .select('id')
      .eq('screen_token', screenToken)
      .maybeSingle<{ id: string }>();
    if (error) fail('findSessionIdByScreenToken', error);
    return data?.id ?? null;
  }

  async touchScreenPresence(sessionId: string, now: Ms): Promise<void> {
    const { error } = await this.db.from('sessions').update({ screen_seen_at: now }).eq('id', sessionId);
    if (error) fail('touchScreenPresence', error);
  }

  async findPlayerByToken(token: string): Promise<PlayerTokenInfo | null> {
    const { data, error } = await this.db
      .from('player_tokens')
      .select('session_id, player_id, device_id, last_seen_at')
      .eq('token', token)
      .maybeSingle<{ session_id: string; player_id: string; device_id: string | null; last_seen_at: number | string | null }>();
    if (error) fail('findPlayerByToken', error);
    return data
      ? { sessionId: data.session_id, playerId: data.player_id, deviceId: data.device_id ?? null, lastSeenAt: num(data.last_seen_at) }
      : null;
  }

  async syncPlayerTokens(sessionId: string, tokens: TokenRow[]): Promise<void> {
    if (tokens.length > 0) {
      // last_seen_at is not in the payload, so upsert leaves it as it is.
      const rows = tokens.map((t) => ({ token: t.token, session_id: sessionId, player_id: t.playerId, device_id: t.deviceId ?? null }));
      const up = await this.db.from('player_tokens').upsert(rows, { onConflict: 'token' });
      if (up.error) fail('syncPlayerTokens(upsert)', up.error);
    }
    const { data, error } = await this.db.from('player_tokens').select('token').eq('session_id', sessionId);
    if (error) fail('syncPlayerTokens(select)', error);
    const keep = new Set(tokens.map((t) => t.token));
    const stale = ((data ?? []) as { token: string }[]).map((r) => r.token).filter((t) => !keep.has(t));
    if (stale.length > 0) {
      const del = await this.db.from('player_tokens').delete().in('token', stale);
      if (del.error) fail('syncPlayerTokens(delete)', del.error);
    }
  }

  async touchPlayerPresence(token: string, now: Ms): Promise<void> {
    const { error } = await this.db.from('player_tokens').update({ last_seen_at: now }).eq('token', token);
    if (error) fail('touchPlayerPresence', error);
  }

  async listPlayerPresence(sessionId: string): Promise<PresenceRow[]> {
    const { data, error } = await this.db
      .from('player_tokens')
      .select('player_id, device_id, last_seen_at')
      .eq('session_id', sessionId);
    if (error) fail('listPlayerPresence', error);
    return ((data ?? []) as { player_id: string; device_id: string | null; last_seen_at: number | string | null }[]).map((r) => ({
      playerId: r.player_id,
      deviceId: r.device_id ?? null,
      lastSeenAt: num(r.last_seen_at),
    }));
  }

  async listQuestionSets(): Promise<QuestionSet[]> {
    const { data, error } = await this.db.from('question_sets').select('id, name, questions, updated_at');
    if (error) fail('listQuestionSets', error);
    return ((data ?? []) as QuestionSetRow[]).map(toSet);
  }

  async getQuestionSet(id: string): Promise<QuestionSet | null> {
    const { data, error } = await this.db
      .from('question_sets')
      .select('id, name, questions, updated_at')
      .eq('id', id)
      .maybeSingle<QuestionSetRow>();
    if (error) fail('getQuestionSet', error);
    return data ? toSet(data) : null;
  }

  async saveQuestionSet(set: QuestionSet): Promise<void> {
    const { error } = await this.db.from('question_sets').upsert(
      {
        id: set.id,
        name: set.name,
        questions: set.questions,
        updated_at: new Date(set.updatedAt || Date.now()).toISOString(),
      },
      { onConflict: 'id' },
    );
    if (error) fail('saveQuestionSet', error);
  }

  async deleteQuestionSet(id: string): Promise<void> {
    const { error } = await this.db.from('question_sets').delete().eq('id', id);
    if (error) fail('deleteQuestionSet', error);
  }
}

function toSet(row: QuestionSetRow): QuestionSet {
  return {
    id: row.id,
    name: row.name,
    questions: Array.isArray(row.questions) ? row.questions : [],
    updatedAt: Date.parse(row.updated_at) || 0,
    readOnly: false,
  };
}

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { GameState, Question, QuestionSet, SessionSummary, Store, StoredSession } from '@/lib/types';
import { summarize } from '@/lib/engine';
import { DuplicateKeyError } from './errors';

interface SessionRow {
  id: string;
  version: number;
  state: GameState;
  updated_at?: string;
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

/** Supabase (Postgres) store. Server only: uses the service role / secret key. */
export class SupabaseStore implements Store {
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

  async casSession(sessionId: string, expectedVersion: number, newState: GameState): Promise<number | null> {
    const version = expectedVersion + 1;
    const state: GameState = { ...newState, version };
    const { data, error } = await this.db
      .from('sessions')
      .update({ state, version, updated_at: new Date().toISOString() })
      .eq('id', sessionId)
      .eq('version', expectedVersion)
      .select('version');
    if (error) fail('casSession', error);
    if (!data || data.length === 0) return null;
    return version;
  }

  async createSession(state: GameState): Promise<void> {
    const { error } = await this.db.from('sessions').insert({
      id: state.id,
      join_code: state.joinCode,
      screen_token: state.screenToken,
      version: 1,
      state: { ...state, version: 1 },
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
    const { data, error } = await this.db.from('sessions').select('id, version, state, updated_at');
    if (error) fail('listSessions', error);
    return ((data ?? []) as SessionRow[]).map((row) => {
      const state = row.state;
      state.version = row.version;
      return summarize(state);
    });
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

  async findPlayerByToken(token: string): Promise<{ sessionId: string; playerId: string } | null> {
    const { data, error } = await this.db
      .from('player_tokens')
      .select('session_id, player_id')
      .eq('token', token)
      .maybeSingle<{ session_id: string; player_id: string }>();
    if (error) fail('findPlayerByToken', error);
    return data ? { sessionId: data.session_id, playerId: data.player_id } : null;
  }

  async syncPlayerTokens(sessionId: string, tokens: { token: string; playerId: string }[]): Promise<void> {
    if (tokens.length > 0) {
      const rows = tokens.map((t) => ({ token: t.token, session_id: sessionId, player_id: t.playerId }));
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

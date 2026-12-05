import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { GameState, Ms, PendingInput, PendingInputKind, PlayerAction, Question, QuestionSet, SealedMeta, SessionSummary, StoredSession } from '@/lib/types';
import { DuplicateKeyError } from './errors';
import { EXPECTED_COLUMNS, EXPECTED_FUNCTIONS, SCHEMA_CHECK_FUNCTION, type SchemaReport } from './schemaCheck';
import {
  computeWakeAt,
  SEALED_ID_PREFIX,
  StoreConfigError,
  parseStoredInputKey,
  storedInputKey,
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
  meta?: { sealed?: SealedMeta | null } | null;
}

/** Postgres/PostgREST "relation or column does not exist": the owner has not run the new SQL yet. */
function isMissingSchema(error: PgError): boolean {
  const code = error?.code ?? '';
  return code === '42P01' || code === '42703' || code === 'PGRST204' || code === 'PGRST205' || /does not exist|schema cache/i.test(error?.message ?? '');
}

function fail(what: string, error: { message: string; code?: string } | null): never {
  throw new Error(`Supabase ${what} failed: ${error?.message ?? 'unknown error'}`);
}

type PgError = { message: string; code?: string } | null;

/** Network failures, timeouts and 5xx responses are worth one retry; SQL errors are not. */
export function isTransient(error: PgError, status?: number): boolean {
  if (!error) return false;
  if (status !== undefined && (status === 0 || status >= 500)) return true;
  const code = error.code ?? '';
  if (!code) return true; // fetch failed / aborted: no Postgres code
  return code.startsWith('08') || code === '57P01' || code === '40001' || code === '40P01' || code === 'PGRST000' || code === 'PGRST001' || code === 'PGRST002';
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Runs a read; retries once (after ~100 ms) on a transient error. */
export async function readOnce<R extends { error: PgError; status?: number }>(run: () => PromiseLike<R>): Promise<R> {
  let r: R;
  try {
    r = await run();
  } catch (e) {
    r = { error: { message: e instanceof Error ? e.message : String(e) }, status: 0 } as unknown as R;
  }
  if (!isTransient(r.error, r.status)) return r;
  await sleep(80 + Math.floor(Math.random() * 60));
  try {
    return await run();
  } catch (e) {
    return { error: { message: e instanceof Error ? e.message : String(e) }, status: 0 } as unknown as R;
  }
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
    const { data, error } = await readOnce(() =>
      this.db.from('sessions').select('id, version, state').eq('id', sessionId).maybeSingle<SessionRow>(),
    );
    if (error) fail('getSession', error);
    if (!data) return null;
    const state = data.state;
    state.version = data.version;
    return { state, version: data.version };
  }

  async getSessionMeta(sessionId: string): Promise<SessionMeta | null> {
    const { data, error } = await readOnce(() =>
      this.db
        .from('sessions')
        .select('version, rev, inputs_rev, wake_at, screen_seen_at')
        .eq('id', sessionId)
        .maybeSingle<{
          version: number;
          rev: number | null;
          inputs_rev: number | null;
          wake_at: number | string | null;
          screen_seen_at: number | string | null;
        }>(),
    );
    if (error) fail('getSessionMeta', error);
    if (!data) return null;
    // Rows written before the migration have no rev: report -1 so polls always load the full state.
    return { version: data.version, rev: data.rev ?? -1, inputsRev: data.inputs_rev ?? 0, wakeAt: data.rev == null ? 0 : num(data.wake_at), screenSeenAt: num(data.screen_seen_at) };
  }

  async casSession(sessionId: string, expectedVersion: number, newState: GameState, expectedInputsRev?: number): Promise<number | null> {
    const version = expectedVersion + 1;
    const state: GameState = { ...newState, version };
    const cols = derivedColumns(state);
    let res: { data: unknown[] | null; error: PgError; status?: number };
    try {
      let q = this.db
        .from('sessions')
        .update({ state, version, updated_at: new Date().toISOString(), ...cols })
        .eq('id', sessionId)
        .eq('version', expectedVersion);
      // submit_player_input bumps inputs_rev under the same row lock, so this orders
      // every input either before this write (it fails; the writer refolds) or after it.
      if (expectedInputsRev !== undefined) q = q.eq('inputs_rev', expectedInputsRev);
      res = await q.select('version');
    } catch (e) {
      res = { data: null, error: { message: e instanceof Error ? e.message : String(e) }, status: 0 };
    }
    if (!res.error) return res.data && res.data.length > 0 ? version : null;
    if (!isTransient(res.error, res.status)) fail('casSession', res.error);
    // The update may have committed before the response was lost. Never report a
    // committed write as a failure: check whether the row now holds exactly our write.
    const check = await readOnce(() =>
      this.db
        .from('sessions')
        .select('version, rev, summary')
        .eq('id', sessionId)
        .maybeSingle<{ version: number; rev: number | null; summary: unknown }>(),
    );
    if (check.error) fail('casSession(verify)', check.error);
    const row = check.data;
    if (row && row.version === version && row.rev === cols.rev && JSON.stringify(row.summary) === JSON.stringify(cols.summary)) {
      return version;
    }
    // Not committed (or someone else won): a conflict, so the caller redoes the step.
    return null;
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
    const { data, error } = await readOnce(() => this.db.from('sessions').select('id, summary'));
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
    const { data, error } = await readOnce(() =>
      this.db.from('sessions').select('id').eq('summary->>isRehearsal', 'true').eq('summary->>status', 'ended').limit(1),
    );
    if (error) fail('hasEndedRehearsal', error);
    return (data ?? []).length > 0;
  }

  async findSessionIdByJoinCode(joinCode: string): Promise<string | null> {
    const { data, error } = await readOnce(() =>
      this.db.from('sessions').select('id').eq('join_code', joinCode).maybeSingle<{ id: string }>(),
    );
    if (error) fail('findSessionIdByJoinCode', error);
    return data?.id ?? null;
  }

  async findSessionIdByScreenToken(screenToken: string): Promise<string | null> {
    const { data, error } = await readOnce(() =>
      this.db.from('sessions').select('id').eq('screen_token', screenToken).maybeSingle<{ id: string }>(),
    );
    if (error) fail('findSessionIdByScreenToken', error);
    return data?.id ?? null;
  }

  async touchScreenPresence(sessionId: string, now: Ms): Promise<void> {
    const { error } = await this.db.from('sessions').update({ screen_seen_at: now }).eq('id', sessionId);
    if (error) fail('touchScreenPresence', error);
  }

  async findPlayerByToken(token: string): Promise<PlayerTokenInfo | null> {
    const { data, error } = await readOnce(() =>
      this.db
        .from('player_tokens')
        .select('session_id, player_id, device_id, last_seen_at')
        .eq('token', token)
        .maybeSingle<{ session_id: string; player_id: string; device_id: string | null; last_seen_at: number | string | null }>(),
    );
    if (error) fail('findPlayerByToken', error);
    return data
      ? { sessionId: data.session_id, playerId: data.player_id, deviceId: data.device_id ?? null, lastSeenAt: num(data.last_seen_at) }
      : null;
  }

  private rpcMissing = false;

  async syncPlayerTokens(sessionId: string, tokens: TokenRow[], stateVersion?: number): Promise<void> {
    const rows = tokens.map((t) => ({ token: t.token, player_id: t.playerId, device_id: t.deviceId ?? null }));
    if (stateVersion !== undefined && !this.rpcMissing) {
      // One atomic, version-guarded statement (supabase/schema.sql: sync_player_tokens):
      // concurrent syncs converge on the newest state version.
      const { error } = await this.db.rpc('sync_player_tokens', { p_session_id: sessionId, p_version: stateVersion, p_rows: rows });
      if (!error) return;
      if (error.code === 'PGRST202' || /could not find the function/i.test(error.message)) {
        this.rpcMissing = true;
        console.warn('[store] sync_player_tokens() not installed; run supabase/schema.sql. Falling back.');
      } else {
        fail('syncPlayerTokens(rpc)', error);
      }
    }
    // Fallback (function not installed): upsert the full set, then delete the
    // session's rows not in it. last_seen_at is not in the payload, so it is kept.
    if (rows.length > 0) {
      const up = await this.db
        .from('player_tokens')
        .upsert(rows.map((r) => ({ ...r, session_id: sessionId })), { onConflict: 'token' });
      if (up.error) fail('syncPlayerTokens(upsert)', up.error);
    }
    let del = this.db.from('player_tokens').delete().eq('session_id', sessionId);
    if (rows.length > 0) del = del.not('token', 'in', `(${rows.map((r) => `"${r.token.replace(/"/g, '')}"`).join(',')})`);
    const d = await del;
    if (d.error) fail('syncPlayerTokens(delete)', d.error);
  }

  async touchPlayerPresence(token: string, now: Ms): Promise<void> {
    const { error } = await this.db.from('player_tokens').update({ last_seen_at: now }).eq('token', token);
    if (error) fail('touchPlayerPresence', error);
  }

  async listPlayerPresence(sessionId: string): Promise<PresenceRow[]> {
    const { data, error } = await readOnce(() =>
      this.db.from('player_tokens').select('player_id, device_id, last_seen_at').eq('session_id', sessionId),
    );
    if (error) fail('listPlayerPresence', error);
    return ((data ?? []) as { player_id: string; device_id: string | null; last_seen_at: number | string | null }[]).map((r) => ({
      playerId: r.player_id,
      deviceId: r.device_id ?? null,
      lastSeenAt: num(r.last_seen_at),
    }));
  }

  async listInputs(sessionId: string): Promise<PendingInput[]> {
    const { data, error } = await readOnce(() =>
      this.db.from('player_inputs').select('player_id, kind, key, value, at, seq').eq('session_id', sessionId),
    );
    if (error) fail('listInputs', error);
    return (
      (data ?? []) as { player_id: string; kind: PendingInputKind; key: string; value: PlayerAction; at: number | string; seq: number }[]
    ).map((r) => {
      const { key, deviceId } = parseStoredInputKey(r.key);
      return { playerId: r.player_id, kind: r.kind, key, value: r.value, at: Number(r.at), seq: r.seq, deviceId };
    });
  }

  private orderedSubmitMissing = false;
  private legacyOrderedMissing = false;

  /**
   * The ordered submit functions are missing, or were installed without the column they use
   * (sessions.inputs_max_at): fall back to a simpler function rather than refuse every tap.
   */
  static notInstalled(error: { code?: string; message: string }): boolean {
    return (
      error.code === 'PGRST202' ||
      error.code === '42703' ||
      /could not find the function/i.test(error.message) ||
      /column .* does not exist/i.test(error.message)
    );
  }

  async submitInput(sessionId: string, input: PendingInput, latestAt?: number): Promise<{ inputsRev: number; at: number }> {
    // One statement: ordered-but-capped at, append, inputs_rev bump (supabase/schema.sql).
    // The key is unique per input (slot|seq|at|device) so the table is append-only.
    if (!this.orderedSubmitMissing) {
      const { data, error } = await this.db.rpc('submit_player_input_capped', {
        p_session_id: sessionId,
        p_player_id: input.playerId,
        p_kind: input.kind,
        p_slot_key: input.key,
        p_suffix: `|${input.seq}|`,
        p_device: input.deviceId ?? '',
        p_value: input.value,
        p_at: input.at,
        p_latest_at: Math.max(input.at, latestAt ?? input.at),
        p_seq: input.seq,
      });
      if (!error) {
        const row = (Array.isArray(data) ? data[0] : data) as { inputs_rev: number | null; stored_at: number | string } | null;
        const inputsRev = num(row?.inputs_rev);
        if (inputsRev === null || !row) throw new Error('Supabase submitInput failed: session not found');
        return { inputsRev, at: Number(row.stored_at) };
      }
      if (SupabaseStore.notInstalled(error)) {
        this.orderedSubmitMissing = true;
        console.warn(`[store] submit_player_input_capped() unusable (${error.message}); run supabase/schema.sql. Falling back.`);
      } else {
        fail('submitInput', error);
      }
    }
    // Fallback 1: the previous ordered function (never loses a confirmed input, but can
    // move an input past its deadline, so an on-time tap is sometimes refused).
    if (!this.legacyOrderedMissing) {
      const { data, error } = await this.db.rpc('submit_player_input_ordered', {
        p_session_id: sessionId,
        p_player_id: input.playerId,
        p_kind: input.kind,
        p_slot_key: input.key,
        p_suffix: `|${input.seq}|`,
        p_device: input.deviceId ?? '',
        p_value: input.value,
        p_at: input.at,
        p_seq: input.seq,
      });
      if (!error) {
        const row = (Array.isArray(data) ? data[0] : data) as { inputs_rev: number | null; stored_at: number | string } | null;
        const inputsRev = num(row?.inputs_rev);
        if (inputsRev === null || !row) throw new Error('Supabase submitInput failed: session not found');
        return { inputsRev, at: Number(row.stored_at) };
      }
      if (SupabaseStore.notInstalled(error)) {
        this.legacyOrderedMissing = true;
        console.warn('[store] submit_player_input_ordered() not installed either; inputs are not save-ordered. Run supabase/schema.sql.');
      } else {
        fail('submitInput', error);
      }
    }
    // Last resort: true arrival time (a slow first answer can then cancel a confirmed change).
    const { data, error } = await this.db.rpc('submit_player_input', {
      p_session_id: sessionId,
      p_player_id: input.playerId,
      p_kind: input.kind,
      p_key: storedInputKey(input),
      p_value: input.value,
      p_at: input.at,
      p_seq: input.seq,
    });
    if (error) fail('submitInput', error);
    const n = num(data);
    if (n === null) throw new Error('Supabase submitInput failed: session not found');
    return { inputsRev: n, at: input.at };
  }

  async deleteInputs(sessionId: string, inputs: PendingInput[]): Promise<void> {
    if (inputs.length === 0) return;
    const rows = inputs.map((i) => ({ player_id: i.playerId, kind: i.kind, key: storedInputKey(i), seq: i.seq, at: i.at }));
    const { error } = await this.db.rpc('delete_player_inputs', { p_session_id: sessionId, p_rows: rows });
    if (error) fail('deleteInputs', error);
  }

  /**
   * Columns: a select of every expected column that returns no rows (no side effects, works on
   * any database). Functions: the read-only traitors_schema_check() helper from schema.sql.
   */
  async checkSchema(): Promise<SchemaReport> {
    const missing: string[] = [];
    let note: string | null = null;
    for (const [table, cols] of Object.entries(EXPECTED_COLUMNS)) {
      const probe = (c: string[]) => this.db.from(table).select(c.join(',')).limit(0);
      const { error } = await probe(cols);
      if (!error) continue;
      if (error.code === '42P01' || error.code === 'PGRST205' || /relation .* does not exist|could not find the table/i.test(error.message)) {
        missing.push(`table ${table}`);
        continue;
      }
      if (!isMissingSchema(error)) {
        note = `Could not check ${table}: ${error.message}`;
        continue;
      }
      // Some column is missing: find which, one at a time.
      for (const c of cols) {
        const one = await probe([c]);
        if (one.error && isMissingSchema(one.error)) missing.push(`${table}.${c}`);
      }
    }
    const { data, error } = await this.db.rpc(SCHEMA_CHECK_FUNCTION, { p_functions: EXPECTED_FUNCTIONS });
    if (error) {
      if (SupabaseStore.notInstalled(error)) missing.push(`function ${SCHEMA_CHECK_FUNCTION}`);
      else note = note ?? `Could not check the database functions: ${error.message}`;
    } else {
      for (const f of (Array.isArray(data) ? data : []) as string[]) missing.push(`function ${f}`);
    }
    return { ok: missing.length === 0 && note == null, missing, note };
  }

  async listQuestionSets(): Promise<QuestionSet[]> {
    const { data, error } = await readOnce(() => this.db.from('question_sets').select('id, name, questions, updated_at'));
    if (error) fail('listQuestionSets', error);
    return ((data ?? []) as QuestionSetRow[]).filter((r) => !r.id.startsWith(SEALED_ID_PREFIX)).map(toSet);
  }

  async getSealedSet(code: string): Promise<QuestionSet | null> {
    const id = SEALED_ID_PREFIX + code.toUpperCase();
    const { data, error } = await readOnce(() =>
      this.db.from('question_sets').select('id, name, questions, updated_at, meta').eq('id', id).maybeSingle<QuestionSetRow>(),
    );
    if (error && isMissingSchema(error)) throw new StoreConfigError('Sealed sets need the latest database update (supabase/schema.sql).');
    if (error) fail('getSealedSet', error);
    if (!data || !data.meta?.sealed) return null;
    return { ...toSet(data), readOnly: true, sealed: data.meta.sealed };
  }

  async saveSealedSet(set: QuestionSet): Promise<void> {
    if (!set.id.startsWith(SEALED_ID_PREFIX) || !set.sealed) throw new Error('Invalid sealed set');
    const { error } = await this.db.from('question_sets').upsert(
      {
        id: set.id,
        name: set.name,
        questions: set.questions,
        updated_at: new Date(set.updatedAt || Date.now()).toISOString(),
        meta: { sealed: set.sealed },
      },
      { onConflict: 'id' },
    );
    if (error && isMissingSchema(error)) throw new StoreConfigError('Sealed sets need the latest database update (supabase/schema.sql).');
    if (error) fail('saveSealedSet', error);
  }

  async getQuestionUsage(): Promise<Record<string, Ms>> {
    const { data, error } = await readOnce(() => this.db.from('question_usage').select('question_id, last_used_at'));
    if (error) {
      if (isMissingSchema(error)) return {};
      fail('getQuestionUsage', error);
    }
    const out: Record<string, Ms> = {};
    for (const r of (data ?? []) as { question_id: string; last_used_at: number | string }[]) out[r.question_id] = Number(r.last_used_at);
    return out;
  }

  async recordQuestionUsage(ids: string[], at: Ms): Promise<void> {
    if (ids.length === 0) return;
    const { error } = await this.db
      .from('question_usage')
      .upsert(ids.map((id) => ({ question_id: id, last_used_at: at })), { onConflict: 'question_id' });
    if (error && !isMissingSchema(error)) fail('recordQuestionUsage', error);
  }

  async getQuestionSet(id: string): Promise<QuestionSet | null> {
    if (id.startsWith(SEALED_ID_PREFIX)) return null;
    const { data, error } = await readOnce(() =>
      this.db.from('question_sets').select('id, name, questions, updated_at').eq('id', id).maybeSingle<QuestionSetRow>(),
    );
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

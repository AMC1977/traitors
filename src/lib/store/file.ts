import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { GameState, Ms, PendingInput, QuestionSet, SessionSummary, StoredSession } from '@/lib/types';
import { DuplicateKeyError } from './errors';
import type { SchemaReport } from './schemaCheck';
import {
  computeWakeAt,
  SEALED_ID_PREFIX,
  inputId,
  orderedAt,
  summaryOf,
  type PlayerTokenInfo,
  type PresenceRow,
  type ServerStore,
  type SessionMeta,
  type TokenRow,
} from './types';

interface TokenEntry {
  sessionId: string;
  playerId: string;
  deviceId?: string | null;
  lastSeenAt?: Ms | null;
  /** State version the row was synced from. */
  stateVersion?: number;
}
type TokenMap = Record<string, TokenEntry>;

/** Session file: mirrors the Supabase row (state plus cheap columns). */
interface SessionFile {
  version: number;
  state: GameState;
  rev?: number;
  wakeAt?: Ms | null;
  summary?: SessionSummary;
  screenSeenAt?: Ms | null;
}

/** Small sidecar written for fast polls, so they never parse the state. */
interface MetaFile {
  version?: number;
  rev: number;
  inputsRev?: number;
  /** High-water mark of stored input `at` (commit order). */
  inputsMaxAt?: number;
  wakeAt: Ms | null;
  screenSeenAt: Ms | null;
  summary: SessionSummary;
}

/** Ids become file names, so only allow a safe character set. */
function safeId(id: string): boolean {
  return /^[A-Za-z0-9_-]{1,128}$/.test(id);
}

/** In-process promise mutex keyed by name. */
class KeyedMutex {
  private tails = new Map<string, Promise<void>>();

  async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((r) => (release = r));
    const tail = prev.then(() => mine);
    this.tails.set(key, tail);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }
}

const SESSIONS_LOCK = '__sessions_index__';
const TOKENS_LOCK = '__tokens__';

/**
 * File-backed store for local development and tests. Mirrors the Supabase layout:
 * <dir>/sessions/<id>.json ({version, state, rev, wakeAt, summary, screenSeenAt}),
 * <dir>/sessions/<id>.meta.json (cheap columns), <dir>/question-sets/<id>.json,
 * <dir>/player-tokens.json ({token: {sessionId, playerId, deviceId, lastSeenAt}}).
 * Writes are atomic (tmp + rename).
 */
export class FileStore implements ServerStore {
  private mutex = new KeyedMutex();

  constructor(private readonly dir: string) {}

  private sessionsDir(): string {
    return path.join(this.dir, 'sessions');
  }
  private sessionPath(id: string): string {
    return path.join(this.sessionsDir(), `${id}.json`);
  }
  private metaPath(id: string): string {
    return path.join(this.sessionsDir(), `${id}.meta.json`);
  }
  private inputsPath(id: string): string {
    return path.join(this.dir, 'inputs', `${id}.json`);
  }
  private setsDir(): string {
    return path.join(this.dir, 'question-sets');
  }
  private setPath(id: string): string {
    return path.join(this.setsDir(), `${id}.json`);
  }
  private tokensPath(): string {
    return path.join(this.dir, 'player-tokens.json');
  }

  private async readJson<T>(file: string): Promise<T | null> {
    try {
      const text = await fs.readFile(file, 'utf8');
      return JSON.parse(text) as T;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }

  private async writeJson(file: string, data: unknown): Promise<void> {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data), 'utf8');
    await fs.rename(tmp, file);
  }

  private async sessionIds(): Promise<string[]> {
    try {
      const names = await fs.readdir(this.sessionsDir());
      return names.filter((n) => n.endsWith('.json') && !n.endsWith('.meta.json')).map((n) => n.slice(0, -5));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw e;
    }
  }

  /** Meta for a session, from the sidecar (or rebuilt from the session file for old data). */
  private async readMeta(id: string): Promise<MetaFile | null> {
    const m = await this.readJson<MetaFile>(this.metaPath(id));
    if (m) return m;
    const f = await this.readJson<SessionFile>(this.sessionPath(id));
    if (!f) return null;
    return {
      version: f.version,
      rev: f.rev ?? f.state.rev,
      wakeAt: f.wakeAt !== undefined ? f.wakeAt : computeWakeAt(f.state),
      screenSeenAt: f.screenSeenAt ?? null,
      summary: f.summary ?? summaryOf(f.state),
    };
  }

  private async writeSession(id: string, version: number, state: GameState, screenSeenAt: Ms | null, inputsRev = 0, inputsMaxAt = 0): Promise<void> {
    const st: GameState = { ...state, version };
    const meta: MetaFile = { version, rev: st.rev, inputsRev, inputsMaxAt, wakeAt: computeWakeAt(st), screenSeenAt, summary: summaryOf(st) };
    const file: SessionFile = { version, state: st, rev: meta.rev, wakeAt: meta.wakeAt, summary: meta.summary, screenSeenAt };
    await this.writeJson(this.sessionPath(id), file);
    await this.writeJson(this.metaPath(id), meta);
  }

  async getSession(sessionId: string): Promise<StoredSession | null> {
    if (!safeId(sessionId)) return null;
    const s = await this.readJson<SessionFile>(this.sessionPath(sessionId));
    if (!s) return null;
    s.state.version = s.version;
    return { state: s.state, version: s.version };
  }

  async getSessionMeta(sessionId: string): Promise<SessionMeta | null> {
    if (!safeId(sessionId)) return null;
    const m = await this.readMeta(sessionId);
    if (!m) return null;
    let version = m.version;
    if (version === undefined) version = (await this.readJson<SessionFile>(this.sessionPath(sessionId)))?.version ?? 0;
    return { version, rev: m.rev, inputsRev: m.inputsRev ?? 0, wakeAt: m.wakeAt, screenSeenAt: m.screenSeenAt };
  }

  async casSession(sessionId: string, expectedVersion: number, newState: GameState, expectedInputsRev?: number): Promise<number | null> {
    if (!safeId(sessionId)) return null;
    // Same lock as submitInput's inputs_rev bump, so inputs and writes are totally ordered.
    return this.mutex.run(sessionId, async () => {
      const cur = await this.readJson<SessionFile>(this.sessionPath(sessionId));
      if (!cur || cur.version !== expectedVersion) return null;
      const version = expectedVersion + 1;
      const meta = await this.readMeta(sessionId);
      if (expectedInputsRev !== undefined && (meta?.inputsRev ?? 0) !== expectedInputsRev) return null;
      await this.writeSession(sessionId, version, newState, meta?.screenSeenAt ?? null, meta?.inputsRev ?? 0, meta?.inputsMaxAt ?? 0);
      return version;
    });
  }

  async createSession(state: GameState): Promise<void> {
    if (!safeId(state.id)) throw new Error('Invalid session id');
    await this.mutex.run(SESSIONS_LOCK, async () => {
      for (const id of await this.sessionIds()) {
        const m = await this.readMeta(id);
        if (id === state.id || m?.summary.joinCode === state.joinCode) {
          throw new DuplicateKeyError('Session id or join code already exists');
        }
        const f = await this.readJson<SessionFile>(this.sessionPath(id));
        if (f && f.state.screenToken === state.screenToken) throw new DuplicateKeyError('Screen token already exists');
      }
      await this.writeSession(state.id, 1, state, null);
    });
  }

  async deleteSession(sessionId: string): Promise<void> {
    if (!safeId(sessionId)) return;
    await this.mutex.run(sessionId, async () => {
      await fs.rm(this.sessionPath(sessionId), { force: true });
      await fs.rm(this.metaPath(sessionId), { force: true });
    });
    await this.mutex.run(`inputs:${sessionId}`, () => fs.rm(this.inputsPath(sessionId), { force: true }));
    await this.syncPlayerTokens(sessionId, []);
  }

  async listSessions(): Promise<SessionSummary[]> {
    const out: SessionSummary[] = [];
    for (const id of await this.sessionIds()) {
      const m = await this.readMeta(id);
      if (m) out.push(m.summary);
    }
    return out;
  }

  async hasEndedRehearsal(): Promise<boolean> {
    return (await this.listSessions()).some((s) => s.isRehearsal && s.status === 'ended');
  }

  async findSessionIdByJoinCode(joinCode: string): Promise<string | null> {
    for (const id of await this.sessionIds()) {
      if ((await this.readMeta(id))?.summary.joinCode === joinCode) return id;
    }
    return null;
  }

  async findSessionIdByScreenToken(screenToken: string): Promise<string | null> {
    for (const id of await this.sessionIds()) {
      const f = await this.readJson<SessionFile>(this.sessionPath(id));
      if (f && f.state.screenToken === screenToken) return id;
    }
    return null;
  }

  async touchScreenPresence(sessionId: string, now: Ms): Promise<void> {
    if (!safeId(sessionId)) return;
    await this.mutex.run(sessionId, async () => {
      const m = await this.readMeta(sessionId);
      if (!m) return;
      // Only the sidecar changes: the state file is never rewritten for presence.
      await this.writeJson(this.metaPath(sessionId), { ...m, screenSeenAt: now });
    });
  }

  async listInputs(sessionId: string): Promise<PendingInput[]> {
    if (!safeId(sessionId)) return [];
    const map = (await this.readJson<Record<string, PendingInput>>(this.inputsPath(sessionId))) ?? {};
    return Object.values(map);
  }

  async submitInput(sessionId: string, input: PendingInput, latestAt?: number): Promise<{ inputsRev: number; at: number }> {
    if (!safeId(sessionId)) throw new Error('Invalid session id');
    // Lock order: inputs, then session (CAS takes only the session lock). Holding both
    // makes "assign at, append, bump inputsRev" one atomic step, like the SQL function.
    return this.mutex.run(`inputs:${sessionId}`, () =>
      this.mutex.run(sessionId, async () => {
        const m = await this.readMeta(sessionId);
        if (!m) throw new Error('Session not found');
        const at = orderedAt(input.at, m.inputsMaxAt ?? 0, latestAt);
        const stored: PendingInput = { ...input, at };
        const map = (await this.readJson<Record<string, PendingInput>>(this.inputsPath(sessionId))) ?? {};
        map[inputId(stored)] = stored;
        await this.writeJson(this.inputsPath(sessionId), map);
        const inputsRev = (m.inputsRev ?? 0) + 1;
        await this.writeJson(this.metaPath(sessionId), { ...m, inputsRev, inputsMaxAt: Math.max(m.inputsMaxAt ?? 0, at) });
        return { inputsRev, at };
      }),
    );
  }

  async deleteInputs(sessionId: string, inputs: PendingInput[]): Promise<void> {
    if (!safeId(sessionId) || inputs.length === 0) return;
    await this.mutex.run(`inputs:${sessionId}`, async () => {
      const map = (await this.readJson<Record<string, PendingInput>>(this.inputsPath(sessionId))) ?? {};
      let changed = false;
      for (const i of inputs) {
        const k = inputId(i);
        if (k in map) {
          delete map[k];
          changed = true;
        }
      }
      if (changed) await this.writeJson(this.inputsPath(sessionId), map);
    });
  }

  private async tokens(): Promise<TokenMap> {
    return (await this.readJson<TokenMap>(this.tokensPath())) ?? {};
  }

  async findPlayerByToken(token: string): Promise<PlayerTokenInfo | null> {
    const map = await this.tokens();
    const hit = Object.prototype.hasOwnProperty.call(map, token) ? map[token] : undefined;
    return hit
      ? { sessionId: hit.sessionId, playerId: hit.playerId, deviceId: hit.deviceId ?? null, lastSeenAt: hit.lastSeenAt ?? null }
      : null;
  }

  async syncPlayerTokens(sessionId: string, tokens: TokenRow[], stateVersion?: number): Promise<void> {
    await this.mutex.run(TOKENS_LOCK, async () => {
      const map = await this.tokens();
      const incoming = new Map(tokens.map((t) => [t.token, t]));
      const v = stateVersion ?? 0;
      const next: TokenMap = {};
      for (const [k, e] of Object.entries(map)) {
        if (e.sessionId !== sessionId) {
          next[k] = e;
        } else if (!incoming.has(k)) {
          // Not in this set: delete only rows from an older state version (an unversioned sync deletes all).
          if (stateVersion !== undefined && (e.stateVersion ?? 0) >= stateVersion) next[k] = e;
        }
      }
      for (const t of tokens) {
        const prev = map[t.token];
        if (prev && prev.sessionId === sessionId && (prev.stateVersion ?? 0) > v) {
          next[t.token] = prev; // a newer sync already wrote this row
          continue;
        }
        const keepSeen = prev && prev.sessionId === sessionId && prev.playerId === t.playerId ? prev.lastSeenAt ?? null : null;
        next[t.token] = { sessionId, playerId: t.playerId, deviceId: t.deviceId ?? null, lastSeenAt: keepSeen, stateVersion: v };
      }
      await this.writeJson(this.tokensPath(), next);
    });
  }

  async touchPlayerPresence(token: string, now: Ms): Promise<void> {
    await this.mutex.run(TOKENS_LOCK, async () => {
      const map = await this.tokens();
      if (!Object.prototype.hasOwnProperty.call(map, token)) return;
      map[token] = { ...map[token], lastSeenAt: now };
      await this.writeJson(this.tokensPath(), map);
    });
  }

  async listPlayerPresence(sessionId: string): Promise<PresenceRow[]> {
    const map = await this.tokens();
    return Object.values(map)
      .filter((v) => v.sessionId === sessionId)
      .map((v) => ({ playerId: v.playerId, deviceId: v.deviceId ?? null, lastSeenAt: v.lastSeenAt ?? null }));
  }

  async getSealedSet(code: string): Promise<QuestionSet | null> {
    const id = SEALED_ID_PREFIX + code.toUpperCase();
    if (!safeId(id)) return null;
    const s = await this.readJson<QuestionSet>(this.setPath(id));
    return s && s.sealed ? { ...s, readOnly: true } : null;
  }

  async saveSealedSet(set: QuestionSet): Promise<void> {
    if (!safeId(set.id) || !set.id.startsWith(SEALED_ID_PREFIX) || !set.sealed) throw new Error('Invalid sealed set');
    await this.mutex.run(`set:${set.id}`, () => this.writeJson(this.setPath(set.id), { ...set, readOnly: false }));
  }

  private usagePath(): string {
    return path.join(this.dir, 'question-usage.json');
  }

  async getQuestionUsage(): Promise<Record<string, Ms>> {
    return (await this.readJson<Record<string, Ms>>(this.usagePath())) ?? {};
  }

  async recordQuestionUsage(ids: string[], at: Ms): Promise<void> {
    if (ids.length === 0) return;
    await this.mutex.run('question-usage', async () => {
      const cur = (await this.readJson<Record<string, Ms>>(this.usagePath())) ?? {};
      for (const id of ids) cur[id] = Math.max(cur[id] ?? 0, at);
      await this.writeJson(this.usagePath(), cur);
    });
  }

  /** The file store has no schema to fall behind. */
  async checkSchema(): Promise<SchemaReport> {
    return { ok: true, missing: [], note: null };
  }

  async listQuestionSets(): Promise<QuestionSet[]> {
    let names: string[] = [];
    try {
      names = (await fs.readdir(this.setsDir())).filter((n) => n.endsWith('.json'));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    const out: QuestionSet[] = [];
    for (const n of names) {
      const s = await this.readJson<QuestionSet>(path.join(this.setsDir(), n));
      if (s && !s.sealed && !s.id.startsWith(SEALED_ID_PREFIX)) out.push({ ...s, readOnly: false });
    }
    return out;
  }

  async getQuestionSet(id: string): Promise<QuestionSet | null> {
    if (!safeId(id)) return null;
    const s = await this.readJson<QuestionSet>(this.setPath(id));
    if (s?.sealed || id.startsWith(SEALED_ID_PREFIX)) return null;
    return s ? { ...s, readOnly: false } : null;
  }

  async saveQuestionSet(set: QuestionSet): Promise<void> {
    if (!safeId(set.id)) throw new Error('Invalid question set id');
    await this.mutex.run(`set:${set.id}`, () => this.writeJson(this.setPath(set.id), set));
  }

  async deleteQuestionSet(id: string): Promise<void> {
    if (!safeId(id)) return;
    await this.mutex.run(`set:${id}`, () => fs.rm(this.setPath(id), { force: true }));
  }
}

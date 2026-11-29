import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { GameState, QuestionSet, SessionSummary, Store, StoredSession } from '@/lib/types';
import { summarize } from '@/lib/engine';
import { DuplicateKeyError } from './errors';

type TokenMap = Record<string, { sessionId: string; playerId: string }>;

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
 * File-backed store for local development and tests.
 * Layout: <dir>/sessions/<id>.json ({version, state}), <dir>/question-sets/<id>.json,
 * <dir>/player-tokens.json. Writes are atomic (tmp + rename).
 */
export class FileStore implements Store {
  private mutex = new KeyedMutex();

  constructor(private readonly dir: string) {}

  private sessionsDir(): string {
    return path.join(this.dir, 'sessions');
  }
  private sessionPath(id: string): string {
    return path.join(this.sessionsDir(), `${id}.json`);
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

  private async listJsonFiles(dir: string): Promise<string[]> {
    try {
      const names = await fs.readdir(dir);
      return names.filter((n) => n.endsWith('.json')).map((n) => path.join(dir, n));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw e;
    }
  }

  private async readAllSessions(): Promise<StoredSession[]> {
    const files = await this.listJsonFiles(this.sessionsDir());
    const out: StoredSession[] = [];
    for (const f of files) {
      const s = await this.readJson<StoredSession>(f);
      if (s) {
        s.state.version = s.version;
        out.push(s);
      }
    }
    return out;
  }

  async getSession(sessionId: string): Promise<StoredSession | null> {
    if (!safeId(sessionId)) return null;
    const s = await this.readJson<StoredSession>(this.sessionPath(sessionId));
    if (!s) return null;
    s.state.version = s.version;
    return s;
  }

  async casSession(sessionId: string, expectedVersion: number, newState: GameState): Promise<number | null> {
    if (!safeId(sessionId)) return null;
    return this.mutex.run(sessionId, async () => {
      const cur = await this.readJson<StoredSession>(this.sessionPath(sessionId));
      if (!cur || cur.version !== expectedVersion) return null;
      const version = expectedVersion + 1;
      const state: GameState = { ...newState, version };
      await this.writeJson(this.sessionPath(sessionId), { version, state });
      return version;
    });
  }

  async createSession(state: GameState): Promise<void> {
    if (!safeId(state.id)) throw new Error('Invalid session id');
    await this.mutex.run(SESSIONS_LOCK, async () => {
      const all = await this.readAllSessions();
      for (const s of all) {
        if (s.state.id === state.id || s.state.joinCode === state.joinCode || s.state.screenToken === state.screenToken) {
          throw new DuplicateKeyError('Session id, join code or screen token already exists');
        }
      }
      await this.writeJson(this.sessionPath(state.id), { version: 1, state: { ...state, version: 1 } });
    });
  }

  async deleteSession(sessionId: string): Promise<void> {
    if (!safeId(sessionId)) return;
    await this.mutex.run(sessionId, async () => {
      await fs.rm(this.sessionPath(sessionId), { force: true });
    });
    await this.syncPlayerTokens(sessionId, []);
  }

  async listSessions(): Promise<SessionSummary[]> {
    const all = await this.readAllSessions();
    return all.map((s) => summarize(s.state));
  }

  async findSessionIdByJoinCode(joinCode: string): Promise<string | null> {
    const all = await this.readAllSessions();
    return all.find((s) => s.state.joinCode === joinCode)?.state.id ?? null;
  }

  async findSessionIdByScreenToken(screenToken: string): Promise<string | null> {
    const all = await this.readAllSessions();
    return all.find((s) => s.state.screenToken === screenToken)?.state.id ?? null;
  }

  async findPlayerByToken(token: string): Promise<{ sessionId: string; playerId: string } | null> {
    const map = (await this.readJson<TokenMap>(this.tokensPath())) ?? {};
    const hit = Object.prototype.hasOwnProperty.call(map, token) ? map[token] : undefined;
    return hit ? { sessionId: hit.sessionId, playerId: hit.playerId } : null;
  }

  async syncPlayerTokens(sessionId: string, tokens: { token: string; playerId: string }[]): Promise<void> {
    await this.mutex.run(TOKENS_LOCK, async () => {
      const map = (await this.readJson<TokenMap>(this.tokensPath())) ?? {};
      const next: TokenMap = {};
      for (const [k, v] of Object.entries(map)) if (v.sessionId !== sessionId) next[k] = v;
      for (const t of tokens) next[t.token] = { sessionId, playerId: t.playerId };
      await this.writeJson(this.tokensPath(), next);
    });
  }

  async listQuestionSets(): Promise<QuestionSet[]> {
    const files = await this.listJsonFiles(this.setsDir());
    const out: QuestionSet[] = [];
    for (const f of files) {
      const s = await this.readJson<QuestionSet>(f);
      if (s) out.push({ ...s, readOnly: false });
    }
    return out;
  }

  async getQuestionSet(id: string): Promise<QuestionSet | null> {
    if (!safeId(id)) return null;
    const s = await this.readJson<QuestionSet>(this.setPath(id));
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

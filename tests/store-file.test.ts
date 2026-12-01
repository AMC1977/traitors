import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { GameState, QuestionSet, StoredSession } from '@/lib/types';
import { FileStore } from '@/lib/store/file';
import { ConfigError, computeWakeAt, getStore, isDuplicateKeyError, resolveStoreConfig, type ServerStore } from '@/lib/store';
import { ApiFailure } from '@/lib/server/http';
import { runSession } from '@/lib/server/session';
import { isTransient, readOnce } from '@/lib/store/supabase';
import { vi } from 'vitest';

const roots: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(path.join(tmpdir(), 'traitors-store-'));
  roots.push(d);
  return d;
}
afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});

/** Minimal session document (status setup, so tick leaves it alone). */
function fakeState(id: string, joinCode: string, screenToken: string, tokens: [string, string][] = []): GameState {
  return {
    schemaVersion: 1,
    id,
    name: `Session ${id}`,
    version: 0,
    rev: 1,
    createdAt: 1,
    updatedAt: 1,
    joinCode,
    screenToken,
    isRehearsal: false,
    status: 'setup',
    settings: {} as GameState['settings'],
    rulesTemplate: null,
    players: tokens.map(([playerId, token]) => ({
      id: playerId,
      name: playerId,
      teamId: 't_1',
      role: null,
      status: 'active',
      token,
      briefingOpenedAt: null,
      joinedAt: null,
      lastSeenAt: null,
      activeDeviceId: null,
      roleConfirmedAt: null,
      roleRevealedAt: null,
      banishedAtTable: null,
      banishedAt: null,
      removedAt: null,
      addedLate: false,
      replacementTraitor: false,
      isBot: false,
    })),
    teams: [],
    questionPool: [],
    slots: Array(11).fill(null),
    playQuestions: null,
    publish: null,
    publicTraitorCount: null,
    phase: null,
    lobbyOpenedAt: null,
    startedAt: null,
    q1OpenedAt: null,
    endedAt: null,
    answers: [],
    votes: [],
    finalDecisions: [],
    juryPicks: [],
    questionResults: [],
    tables: [],
    finalResults: null,
    joinRequests: [],
    screenLastSeenAt: null,
    undo: null,
    coachDismissed: [],
    log: [],
    logSeq: 0,
    botSeed: 1,
  };
}

describe('FileStore sessions and CAS', () => {
  let store: FileStore;
  beforeEach(() => {
    store = new FileStore(tempDir());
  });

  it('creates with version 1 and reports it on read', async () => {
    await store.createSession(fakeState('s_a', 'ABCDE', 'scr_a'));
    const got = await store.getSession('s_a');
    expect(got?.version).toBe(1);
    expect(got?.state.version).toBe(1);
    expect(await store.getSession('s_missing')).toBeNull();
  });

  it('cas succeeds on the expected version and rejects a stale one', async () => {
    await store.createSession(fakeState('s_a', 'ABCDE', 'scr_a'));
    const s1 = (await store.getSession('s_a'))!;
    const v2 = await store.casSession('s_a', s1.version, { ...s1.state, name: 'first' });
    expect(v2).toBe(2);
    // A writer still holding version 1 loses.
    expect(await store.casSession('s_a', 1, { ...s1.state, name: 'stale' })).toBeNull();
    const s2 = (await store.getSession('s_a'))!;
    expect(s2.state.name).toBe('first');
    expect(s2.version).toBe(2);
    expect(s2.state.version).toBe(2);
    // Unknown session: conflict (null), not a throw.
    expect(await store.casSession('s_nope', 1, s1.state)).toBeNull();
  });

  it('exactly one of many concurrent writers with the same expected version wins', async () => {
    await store.createSession(fakeState('s_a', 'ABCDE', 'scr_a'));
    const base = (await store.getSession('s_a'))!;
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => store.casSession('s_a', base.version, { ...base.state, name: `w${i}` })),
    );
    expect(results.filter((r) => r === 2)).toHaveLength(1);
    expect(results.filter((r) => r === null)).toHaveLength(9);
    const winner = results.findIndex((r) => r === 2);
    expect((await store.getSession('s_a'))!.state.name).toBe(`w${winner}`);
  });

  it('leaves no temp files behind', async () => {
    const dir = tempDir();
    const s = new FileStore(dir);
    await s.createSession(fakeState('s_a', 'ABCDE', 'scr_a'));
    await s.casSession('s_a', 1, fakeState('s_a', 'ABCDE', 'scr_a'));
    expect(readdirSync(path.join(dir, 'sessions')).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('rejects duplicate id, join code or screen token with DuplicateKeyError', async () => {
    await store.createSession(fakeState('s_a', 'ABCDE', 'scr_a'));
    for (const dup of [fakeState('s_a', 'ZZZZZ', 'scr_z'), fakeState('s_b', 'ABCDE', 'scr_b'), fakeState('s_c', 'QQQQQ', 'scr_a')]) {
      const err = await store.createSession(dup).catch((e: unknown) => e);
      expect(isDuplicateKeyError(err)).toBe(true);
      expect((err as Error).name).toBe('DuplicateKeyError');
    }
  });

  it('finds sessions by join code and screen token', async () => {
    await store.createSession(fakeState('s_a', 'ABCDE', 'scr_a'));
    await store.createSession(fakeState('s_b', 'FGHJK', 'scr_b'));
    expect(await store.findSessionIdByJoinCode('FGHJK')).toBe('s_b');
    expect(await store.findSessionIdByScreenToken('scr_a')).toBe('s_a');
    expect(await store.findSessionIdByJoinCode('NOPE1')).toBeNull();
    expect(await store.findSessionIdByScreenToken('nope')).toBeNull();
  });

  it('rejects path-like ids', async () => {
    expect(await store.getSession('../etc/passwd')).toBeNull();
    expect(await store.casSession('../x', 1, fakeState('x', 'A', 'B'))).toBeNull();
  });
});

describe('FileStore player tokens', () => {
  it('syncs, looks up, replaces per session and deletes with the session', async () => {
    const store = new FileStore(tempDir());
    await store.createSession(fakeState('s_a', 'ABCDE', 'scr_a'));
    await store.createSession(fakeState('s_b', 'FGHJK', 'scr_b'));
    await store.syncPlayerTokens('s_a', [
      { token: 'tokA1', playerId: 'p_1' },
      { token: 'tokA2', playerId: 'p_2' },
    ]);
    await store.syncPlayerTokens('s_b', [{ token: 'tokB1', playerId: 'p_9' }]);

    expect(await store.findPlayerByToken('tokA2')).toMatchObject({ sessionId: 's_a', playerId: 'p_2' });
    expect(await store.findPlayerByToken('tokB1')).toMatchObject({ sessionId: 's_b', playerId: 'p_9' });
    expect(await store.findPlayerByToken('unknown')).toBeNull();
    expect(await store.findPlayerByToken('constructor')).toBeNull();

    // Replace s_a's rows with exactly one; s_b untouched.
    await store.syncPlayerTokens('s_a', [{ token: 'tokA2', playerId: 'p_2' }]);
    expect(await store.findPlayerByToken('tokA1')).toBeNull();
    expect(await store.findPlayerByToken('tokA2')).toMatchObject({ sessionId: 's_a', playerId: 'p_2' });
    expect(await store.findPlayerByToken('tokB1')).not.toBeNull();

    await store.deleteSession('s_a');
    expect(await store.getSession('s_a')).toBeNull();
    expect(await store.findPlayerByToken('tokA2')).toBeNull();
    expect(await store.findPlayerByToken('tokB1')).not.toBeNull();
  });

  it('concurrent syncs for different sessions do not lose each other', async () => {
    const store = new FileStore(tempDir());
    await Promise.all(
      Array.from({ length: 8 }, (_, i) => store.syncPlayerTokens(`s_${i}`, [{ token: `t${i}`, playerId: `p_${i}` }])),
    );
    for (let i = 0; i < 8; i++) expect(await store.findPlayerByToken(`t${i}`)).toMatchObject({ sessionId: `s_${i}`, playerId: `p_${i}` });
  });
});

describe('FileStore question sets', () => {
  it('saves, lists, gets and deletes', async () => {
    const store = new FileStore(tempDir());
    const set: QuestionSet = { id: 'qs_one', name: 'One', questions: [], updatedAt: 5, readOnly: false };
    await store.saveQuestionSet(set);
    expect(await store.getQuestionSet('qs_one')).toEqual(set);
    expect((await store.listQuestionSets()).map((s) => s.id)).toEqual(['qs_one']);
    await store.saveQuestionSet({ ...set, name: 'Renamed' });
    expect((await store.getQuestionSet('qs_one'))?.name).toBe('Renamed');
    await store.deleteQuestionSet('qs_one');
    expect(await store.getQuestionSet('qs_one')).toBeNull();
    expect(await store.listQuestionSets()).toEqual([]);
  });
});

describe('store selection', () => {
  it('uses Supabase only with a URL and a server key', () => {
    expect(resolveStoreConfig({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' } as unknown as NodeJS.ProcessEnv).kind).toBe('supabase');
    expect(resolveStoreConfig({ NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SECRET_KEY: 'k' } as unknown as NodeJS.ProcessEnv)).toMatchObject({ kind: 'supabase', key: 'k' });
    expect(
      resolveStoreConfig({ SUPABASE_URL: 'u', SUPABASE_SERVICE_ROLE_KEY: 'role', SUPABASE_SECRET_KEY: 'secret' } as unknown as NodeJS.ProcessEnv).key,
    ).toBe('role');
    expect(resolveStoreConfig({ SUPABASE_URL: 'u', NODE_ENV: 'test' } as unknown as NodeJS.ProcessEnv)).toEqual({ kind: 'file', dir: '.data' });
    expect(resolveStoreConfig({ TRAITORS_DATA_DIR: '/tmp/x', NODE_ENV: 'test' } as unknown as NodeJS.ProcessEnv)).toEqual({ kind: 'file', dir: '/tmp/x' });
  });

  it('fails with a clear ConfigError in production without Supabase', () => {
    expect(() => resolveStoreConfig({ NODE_ENV: 'production' } as unknown as NodeJS.ProcessEnv)).toThrow(ConfigError);
    expect(() => resolveStoreConfig({ NODE_ENV: 'production', VERCEL: '1', TRAITORS_DATA_DIR: '/tmp' } as unknown as NodeJS.ProcessEnv)).toThrow(
      /SUPABASE_URL/,
    );
  });

  it('memoises per configuration', () => {
    const prev = process.env.TRAITORS_DATA_DIR;
    process.env.TRAITORS_DATA_DIR = tempDir();
    const a = getStore();
    expect(getStore()).toBe(a);
    process.env.TRAITORS_DATA_DIR = tempDir();
    expect(getStore()).not.toBe(a);
    process.env.TRAITORS_DATA_DIR = prev;
  });
});

describe('runSession CAS retry loop', () => {
  /** Wraps a store so the first `failures` CAS calls report a conflict. */
  function flaky(inner: ServerStore, failures: number): ServerStore & { casCalls: number } {
    let left = failures;
    const wrapped = Object.create(inner) as ServerStore & { casCalls: number };
    wrapped.casCalls = 0;
    wrapped.casSession = async (id, v, s) => {
      wrapped.casCalls++;
      if (left > 0) {
        left--;
        return null;
      }
      return inner.casSession(id, v, s);
    };
    wrapped.getSession = (id: string): Promise<StoredSession | null> => inner.getSession(id);
    return wrapped;
  }

  it('retries a conflicting write and then succeeds', async () => {
    const inner = new FileStore(tempDir());
    await inner.createSession(fakeState('s_a', 'ABCDE', 'scr_a'));
    const store = flaky(inner, 2);
    let steps = 0;
    const r = await runSession(
      's_a',
      (s) => {
        steps++;
        return { ok: true, state: { ...s, name: 'renamed', rev: s.rev + 1 }, extra: steps };
      },
      store,
    );
    expect(steps).toBe(3); // whole step redone after each conflict
    expect(store.casCalls).toBe(3);
    expect(r.state.version).toBe(2);
    expect((await inner.getSession('s_a'))!.state.name).toBe('renamed');
  });

  it('gives up with conflict after 10 attempts', async () => {
    const inner = new FileStore(tempDir());
    await inner.createSession(fakeState('s_a', 'ABCDE', 'scr_a'));
    const store = flaky(inner, 99);
    const err = await runSession('s_a', (s) => ({ ok: true, state: { ...s, name: 'x' }, extra: null }), store).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiFailure);
    expect((err as ApiFailure).code).toBe('conflict');
    expect(store.casCalls).toBe(10);
  });

  it('does not write when the step returns the same state, and syncs tokens when they change', async () => {
    const inner = new FileStore(tempDir());
    await inner.createSession(fakeState('s_a', 'ABCDE', 'scr_a'));
    const store = flaky(inner, 0);
    await runSession('s_a', (s) => ({ ok: true, state: s, extra: null }), store);
    expect(store.casCalls).toBe(0);
    const withTokens = fakeState('s_a', 'ABCDE', 'scr_a', [['p_1', 'tok_1']]);
    await runSession('s_a', () => ({ ok: true, state: withTokens, extra: null }), store);
    expect(await inner.findPlayerByToken('tok_1')).toMatchObject({ sessionId: 's_a', playerId: 'p_1', deviceId: null });
  });

  it('maps a missing session to not_found and an engine error to its code', async () => {
    const inner = new FileStore(tempDir());
    await inner.createSession(fakeState('s_a', 'ABCDE', 'scr_a'));
    const nf = await runSession('s_zz', (s) => ({ ok: true, state: s, extra: null }), inner).catch((e: unknown) => e);
    expect((nf as ApiFailure).code).toBe('not_found');
    const ws = await runSession('s_a', () => ({ ok: false, error: 'wrong_status', message: 'no' }), inner).catch((e: unknown) => e);
    expect((ws as ApiFailure).code).toBe('wrong_status');
  });
});

describe('FileStore cheap columns and presence', () => {
  it('keeps rev, wakeAt and summary in sync on every write', async () => {
    const store = new FileStore(tempDir());
    const st = fakeState('s_a', 'ABCDE', 'scr_a');
    await store.createSession(st);
    expect(await store.getSessionMeta('s_a')).toEqual({ version: 1, rev: 1, inputsRev: 0, wakeAt: null, screenSeenAt: null });
    const timed: GameState = {
      ...st,
      rev: 7,
      status: 'in_game',
      phase: {
        phase: 'QUESTION_DISCUSS', seq: 3, enteredAt: 100, startedAt: 100, durationMs: 40_000, endsAt: 40_100,
        pausedAt: null, waitingForHost: false, questionIndex: 0, table: null, nextUp: null, tableBeats: null, finaleBeats: null, beatIndex: null,
      },
    };
    await store.casSession('s_a', 1, timed);
    expect(await store.getSessionMeta('s_a')).toEqual({ version: 2, rev: 7, inputsRev: 0, wakeAt: 40_100, screenSeenAt: null });
    expect((await store.listSessions())[0]).toMatchObject({ id: 's_a', status: 'in_game', phase: 'QUESTION_DISCUSS' });
    // Paused or waiting: nothing changes until an action.
    expect(computeWakeAt({ ...timed, phase: { ...timed.phase!, pausedAt: 200 } })).toBeNull();
    expect(computeWakeAt({ ...timed, phase: { ...timed.phase!, waitingForHost: true } })).toBeNull();
    // Bot sessions always reload.
    const bots = fakeState('s_b', 'B', 'B', [['p_1', 't']]);
    bots.players[0].isBot = true;
    expect(computeWakeAt({ ...timed, players: bots.players })).toBe(0);
  });

  it('writes presence without touching the state, and keeps it across token syncs', async () => {
    const store = new FileStore(tempDir());
    await store.createSession(fakeState('s_a', 'ABCDE', 'scr_a'));
    await store.syncPlayerTokens('s_a', [{ token: 'tok', playerId: 'p_1', deviceId: 'dev' }]);
    await store.touchPlayerPresence('tok', 5000);
    await store.touchScreenPresence('s_a', 6000);
    expect(await store.findPlayerByToken('tok')).toEqual({ sessionId: 's_a', playerId: 'p_1', deviceId: 'dev', lastSeenAt: 5000 });
    expect((await store.getSessionMeta('s_a'))!.screenSeenAt).toBe(6000);
    expect((await store.getSession('s_a'))!.version).toBe(1);
    await store.syncPlayerTokens('s_a', [{ token: 'tok', playerId: 'p_1', deviceId: 'dev2' }]);
    expect(await store.listPlayerPresence('s_a')).toEqual([{ playerId: 'p_1', deviceId: 'dev2', lastSeenAt: 5000 }]);
    // A CAS keeps the screen presence column.
    await store.casSession('s_a', 1, fakeState('s_a', 'ABCDE', 'scr_a'));
    expect((await store.getSessionMeta('s_a'))!.screenSeenAt).toBe(6000);
  });
});

describe('token sync convergence and best-effort sync', () => {
  it('a stale sync cannot delete a newer token or write back an older device', async () => {
    const store = new FileStore(tempDir());
    await store.syncPlayerTokens('s_a', [{ token: 'a', playerId: 'p_1', deviceId: 'dev-old' }], 3);
    // Newer state (v5): device changed, new player added.
    await store.syncPlayerTokens('s_a', [
      { token: 'a', playerId: 'p_1', deviceId: 'dev-new' },
      { token: 'b', playerId: 'p_2', deviceId: null },
    ], 5);
    // A slow sync from v4 lands last.
    await store.syncPlayerTokens('s_a', [{ token: 'a', playerId: 'p_1', deviceId: 'dev-old' }], 4);
    expect((await store.findPlayerByToken('a'))!.deviceId).toBe('dev-new');
    expect(await store.findPlayerByToken('b')).not.toBeNull();
    // A newer state that removed p_2 does delete it.
    await store.syncPlayerTokens('s_a', [{ token: 'a', playerId: 'p_1', deviceId: 'dev-new' }], 6);
    expect(await store.findPlayerByToken('b')).toBeNull();
  });

  it('a failed token sync after a committed write is not reported as a failure', async () => {
    const inner = new FileStore(tempDir());
    await inner.createSession(fakeState('s_a', 'ABCDE', 'scr_a'));
    vi.spyOn(inner, 'syncPlayerTokens').mockRejectedValueOnce(new Error('network blip'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await runSession('s_a', () => ({ ok: true, state: fakeState('s_a', 'ABCDE', 'scr_a', [['p_1', 'tok']]), extra: 1 }), inner);
    expect(r.state.version).toBe(2);
    expect((await inner.getSession('s_a'))!.version).toBe(2);
    vi.restoreAllMocks();
  });
});

describe('Supabase read retry helpers', () => {
  it('classifies transient errors', () => {
    expect(isTransient(null)).toBe(false);
    expect(isTransient({ message: 'TypeError: fetch failed' })).toBe(true);
    expect(isTransient({ message: 'x', code: '23505' }, 409)).toBe(false);
    expect(isTransient({ message: 'x', code: 'PGRST116' }, 406)).toBe(false);
    expect(isTransient({ message: 'x', code: '08006' }, 400)).toBe(true);
    expect(isTransient({ message: 'bad gateway', code: 'X' }, 502)).toBe(true);
  });

  it('retries a read once on a transient error, not on a SQL error', async () => {
    let n = 0;
    const flakyRead = () => Promise.resolve(n++ === 0 ? { error: { message: 'fetch failed' }, data: null } : { error: null, data: 42 });
    expect((await readOnce(flakyRead)).data).toBe(42);
    expect(n).toBe(2);
    let m = 0;
    const sqlErr = () => Promise.resolve((m++, { error: { message: 'bad', code: '42P01' }, status: 404, data: null }));
    expect((await readOnce(sqlErr)).error?.code).toBe('42P01');
    expect(m).toBe(1);
    let k = 0;
    const throws = () => (k++ === 0 ? Promise.reject(new Error('socket hang up')) : Promise.resolve({ error: null, data: 'ok' }));
    expect((await readOnce(throws)).data).toBe('ok');
  });
});

describe('FileStore player inputs', () => {
  const inp = (seq: number, at: number, option: 0 | 1 | 2 | 3, playerId = 'p_1') => ({
    playerId,
    kind: 'answer' as const,
    key: 'q0',
    value: { type: 'answer' as const, questionIndex: 0, option, seq },
    at,
    seq,
  });

  it('appends every input (the engine picks the winner per slot) and bumps inputsRev atomically', async () => {
    const store = new FileStore(tempDir());
    await store.createSession(fakeState('s_a', 'ABCDE', 'scr_a'));
    const CAP = 10_000; // window deadline - 1
    expect(await store.submitInput('s_a', inp(2, 100, 1), CAP)).toEqual({ inputsRev: 1, at: 100 });
    expect(await store.submitInput('s_a', inp(1, 200, 2), CAP)).toEqual({ inputsRev: 2, at: 200 });
    // Arrived earlier than one already saved: stored just after it (save order).
    expect(await store.submitInput('s_a', inp(2, 150, 3), CAP)).toEqual({ inputsRev: 3, at: 201 });
    expect((await store.submitInput('s_a', inp(2, 150, 3), CAP)).at).toBe(202);
    const all = await store.listInputs('s_a');
    expect(all.map((i) => i.at).sort()).toEqual([100, 200, 201, 202]);
    expect((await store.getSessionMeta('s_a'))!.inputsRev).toBe(4);
    // A CAS keeps inputsRev.
    await store.casSession('s_a', 1, fakeState('s_a', 'ABCDE', 'scr_a'));
    expect((await store.getSessionMeta('s_a'))!.inputsRev).toBe(4);
  });

  it('keeps the device id, and a CAS guarded on inputsRev fails after any new input', async () => {
    const store = new FileStore(tempDir());
    await store.createSession(fakeState('s_a', 'ABCDE', 'scr_a'));
    await store.submitInput('s_a', { ...inp(1, 10, 1), deviceId: 'dev-1' });
    expect((await store.listInputs('s_a'))[0].deviceId).toBe('dev-1');
    const meta = (await store.getSessionMeta('s_a'))!;
    await store.submitInput('s_a', inp(2, 20, 2));
    expect(await store.casSession('s_a', meta.version, fakeState('s_a', 'ABCDE', 'scr_a'), meta.inputsRev)).toBeNull();
    const meta2 = (await store.getSessionMeta('s_a'))!;
    expect(await store.casSession('s_a', meta2.version, fakeState('s_a', 'ABCDE', 'scr_a'), meta2.inputsRev)).toBe(meta2.version + 1);
  });

  it('concurrent submits are all kept', async () => {
    const store = new FileStore(tempDir());
    await store.createSession(fakeState('s_a', 'ABCDE', 'scr_a'));
    const order = [5, 2, 9, 1, 7, 3, 8, 4, 6];
    const res = await Promise.all(order.map((seq) => store.submitInput('s_a', inp(seq, 1000 - seq, (seq % 4) as 0 | 1 | 2 | 3), 5000)));
    expect((await store.listInputs('s_a')).length).toBe(order.length);
    // Stored times are strictly increasing in commit (inputsRev) order.
    const byCommit = res.slice().sort((a, b) => a.inputsRev - b.inputsRev).map((r) => r.at);
    for (let i = 1; i < byCommit.length; i++) expect(byCommit[i]).toBeGreaterThan(byCommit[i - 1]);
    expect((await store.getSessionMeta('s_a'))!.inputsRev).toBe(order.length);
  });

  it('deletes only exact inputs, so a newer tap in the same slot survives', async () => {
    const store = new FileStore(tempDir());
    await store.createSession(fakeState('s_a', 'ABCDE', 'scr_a'));
    const old = inp(1, 100, 1);
    await store.submitInput('s_a', old);
    await store.submitInput('s_a', inp(2, 120, 2)); // newer tap lands after the fold read `old`
    await store.deleteInputs('s_a', [old]);
    expect(await store.listInputs('s_a')).toHaveLength(1);
    expect((await store.listInputs('s_a'))[0]).toMatchObject({ seq: 2 });
    await store.deleteInputs('s_a', [(await store.listInputs('s_a'))[0]]);
    expect(await store.listInputs('s_a')).toEqual([]);
  });
});

describe('stored input keys', () => {
  it('round-trips slot key and device id', async () => {
    const { storedInputKey, parseStoredInputKey } = await import('@/lib/store/types');
    const k = storedInputKey({ key: 't1:main', seq: 3, at: 1234, deviceId: 'a|b' });
    expect(parseStoredInputKey(k)).toEqual({ key: 't1:main', deviceId: 'a|b' });
    expect(parseStoredInputKey(storedInputKey({ key: 'q0', seq: 0, at: 1 }))).toEqual({ key: 'q0', deviceId: null });
    expect(parseStoredInputKey('q0')).toEqual({ key: 'q0', deviceId: null }); // pre-change row
  });
});

describe('ordered input times stay inside their window', () => {
  const inp = (seq: number, at: number) => ({
    playerId: 'p_1', kind: 'answer' as const, key: 'q0',
    value: { type: 'answer' as const, questionIndex: 0, option: 1 as const, seq }, at, seq,
  });
  it('moves an input after the newest saved one, but never past its cap', async () => {
    const { orderedAt } = await import('@/lib/store/types');
    expect(orderedAt(100, 50, 199)).toBe(100); // already after
    expect(orderedAt(100, 150, 199)).toBe(151); // moved after the newest
    expect(orderedAt(100, 500, 199)).toBe(199); // capped at its window deadline - 1
    expect(orderedAt(100, 500, undefined)).toBe(100); // never moved
    expect(orderedAt(100, 500, 100)).toBe(100);
    const store = new FileStore(tempDir());
    await store.createSession(fakeState('s_a', 'ABCDE', 'scr_a'));
    await store.submitInput('s_a', { ...inp(1, 5000), kind: 'jury', key: 'jury' } as never, 5000); // saved first, later time
    const r = await store.submitInput('s_a', inp(1, 1000), 1999);
    expect(r.at).toBe(1999);
    expect((await store.getSessionMeta('s_a'))!.inputsRev).toBe(2);
  });
});

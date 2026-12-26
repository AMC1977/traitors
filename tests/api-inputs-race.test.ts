import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { HostAction, HostView, PlayerView, ScreenView } from '@/lib/types';

import * as login from '@/app/api/host/login/route';
import * as me from '@/app/api/host/me/route';
import * as sessions from '@/app/api/host/sessions/route';
import * as sessionById from '@/app/api/host/sessions/[id]/route';
import * as hostActionRoute from '@/app/api/host/sessions/[id]/action/route';
import * as csvRoute from '@/app/api/host/sessions/[id]/results.csv/route';
import * as qsets from '@/app/api/host/question-sets/route';
import * as qsetById from '@/app/api/host/question-sets/[id]/route';
import * as playView from '@/app/api/play/view/route';
import * as playClaim from '@/app/api/play/claim/route';
import * as playAction from '@/app/api/play/action/route';
import * as join from '@/app/api/join/[code]/route';
import * as joinStatus from '@/app/api/join/[code]/request/[requestId]/route';
import * as screenRoute from '@/app/api/screen/[screenToken]/route';
import * as rules from '@/app/api/rules/route';
import * as rulesByCode from '@/app/api/rules/[code]/route';
import { getStore } from '@/lib/store';
import { loginLimitConfig, resetLoginLimits } from '@/lib/server/loginLimit';
import { resetJoinLimits } from '@/lib/server/joinLimit';
import { clientIp } from '@/lib/server/rateLimit';
import { latestStoredAt } from '@/lib/server/inputCheck';
import type { GameState, PendingInput } from '@/lib/types';
import { FileStore } from '@/lib/store/file';

const BASE = 'http://localhost';
const PASS = 'correct-horse';
let dataDir = '';
const saved = { dir: process.env.TRAITORS_DATA_DIR, pass: process.env.HOST_PASSCODE };

beforeAll(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'traitors-api-'));
  process.env.TRAITORS_DATA_DIR = dataDir;
  process.env.HOST_PASSCODE = PASS;
  loginLimitConfig.delayMs = 0;
});
afterAll(() => {
  process.env.TRAITORS_DATA_DIR = saved.dir;
  process.env.HOST_PASSCODE = saved.pass;
  rmSync(dataDir, { recursive: true, force: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetLoginLimits();
  resetJoinLimits();
});

function params<T>(p: T): { params: Promise<T> } {
  return { params: Promise.resolve(p) };
}

function req(url: string, init?: { method?: string; body?: unknown; headers?: Record<string, string> }): Request {
  const headers: Record<string, string> = { ...(init?.headers ?? {}) };
  if (init?.body !== undefined) headers['content-type'] = 'application/json';
  return new Request(BASE + url, {
    method: init?.method ?? (init?.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
}

async function body<T = unknown>(res: Response): Promise<{ status: number; text: string; json: T }> {
  const text = await res.text();
  return { status: res.status, text, json: JSON.parse(text) as T };
}

async function loginCookie(): Promise<string> {
  const res = await login.POST(req('/api/host/login', { body: { passcode: PASS } }));
  expect(res.status).toBe(200);
  const sc = res.headers.get('set-cookie')!;
  expect(sc).toMatch(/HttpOnly/i);
  return sc.split(';')[0];
}

async function hostAct(cookie: string, id: string, action: HostAction): Promise<HostView> {
  const res = await hostActionRoute.POST(
    req(`/api/host/sessions/${id}/action`, { body: { action }, headers: { cookie } }),
    params({ id }),
  );
  const b = await body<{ ok: true; view: HostView } | { error: string; message: string }>(res);
  if (res.status !== 200) throw new Error(`${action.type} failed: ${b.text}`);
  return (b.json as { view: HostView }).view;
}

async function hostGet(cookie: string, id: string): Promise<HostView> {
  const res = await sessionById.GET(req(`/api/host/sessions/${id}`, { headers: { cookie } }), params({ id }));
  expect(res.status).toBe(200);
  return (await body<HostView>(res)).json;
}

function tokenOf(view: HostView, playerId: string): string {
  const p = view.players.find((x) => x.id === playerId)!;
  return p.personalPath!.replace('/play/', '');
}

async function playerGet(token: string, opts?: { since?: number; device?: string }) {
  const q = opts?.since !== undefined ? `?since=${opts.since}` : '';
  const headers: Record<string, string> = { 'x-player-token': token };
  if (opts?.device) headers['x-device-id'] = opts.device;
  return body<PlayerView & { unchanged?: true; movedToAnotherDevice?: true }>(await playView.GET(req(`/api/play/view${q}`, { headers })));
}

const NAMES = ['Alice', 'Bob', 'Cara', 'Dev', 'Ema', 'Finn', 'Gus', 'Hana'];

/** A published 8-player session built from the starter bank. */
async function publishedSession(cookie: string) {
  const res = await sessions.POST(req('/api/host/sessions', { body: { name: 'Office party', questionSetId: 'starter' }, headers: { cookie } }));
  const created = await body<{ sessionId: string }>(res);
  expect(created.status, created.text).toBe(200);
  const id = created.json.sessionId;
  await hostAct(cookie, id, { type: 'set_roster', names: NAMES });
  await hostAct(cookie, id, { type: 'auto_fill_slots' });
  const view = await hostAct(cookie, id, { type: 'publish' });
  expect(view.session.status).toBe('published');
  const traitors = view.players.filter((p) => p.role === 'traitor');
  const faithful = view.players.filter((p) => p.role === 'faithful');
  expect(traitors.length).toBeGreaterThanOrEqual(2);
  return { id, view, traitors, faithful };
}


/** An 8-player game at question 1's answer window, on a fake clock. */
async function atAnswerWindow() {
  const cookie = await loginCookie();
  const { id, faithful, traitors, view } = await publishedSession(cookie);
  await hostAct(cookie, id, { type: 'open_lobby' });
  vi.useFakeTimers({ toFake: ['Date'] });
  let now = Date.now();
  vi.setSystemTime(now);
  await hostAct(cookie, id, { type: 'start', force: true });
  let host = await hostGet(cookie, id);
  for (let i = 0; i < 400 && host.phase?.phase !== 'QUESTION_ANSWER'; i++) {
    now += 1000;
    vi.setSystemTime(now);
    host = await hostGet(cookie, id);
  }
  expect(host.phase?.phase).toBe('QUESTION_ANSWER');
  const players = [...faithful, ...traitors].map((p) => ({ id: p.id, tok: tokenOf(view, p.id) }));
  return { cookie, id, players, host, endsAt: host.phase!.endsAt!, setNow: (t: number) => vi.setSystemTime(t) };
}

const answer = (tok: string, option: 0 | 1 | 2 | 3, seq?: number, device?: string) =>
  playAction.POST(
    req('/api/play/action', {
      body: { action: { type: 'answer', questionIndex: 0, option, ...(seq !== undefined ? { seq } : {}) } },
      headers: { 'x-player-token': tok, ...(device ? { 'x-device-id': device } : {}) },
    }),
  );

async function countedAnswer(g: Awaited<ReturnType<typeof atAnswerWindow>>, playerId: string) {
  g.setNow(g.endsAt + 10_000);
  const host = await hostGet(g.cookie, g.id);
  return host.answers.find((a) => a.playerId === playerId && a.questionIndex === 0)?.option;
}

describe('a 200 always means counted, even when the host acts while a tap is being saved', () => {
  // Retest repros: the host action runs entirely while the tap's save is held back.
  for (const [label, action, at] of [
    ['deadline passed, host presses pause 400 ms later', { type: 'pause' }, 'after'],
    ['host presses next (close answers) 300 ms after the tap', { type: 'next' }, 'before'],
  ] as const) {
    it(`${label}: never 200-and-dropped`, async () => {
      const g = await atAnswerWindow();
      const store = getStore();
      const tapAt = at === 'after' ? g.endsAt - 100 : g.endsAt - 5000;
      g.setNow(tapAt);
      const realSubmit = store.submitInput.bind(store);
      vi.spyOn(store, 'submitInput').mockImplementationOnce(async (sid, input, latestAt) => {
        g.setNow(at === 'after' ? g.endsAt + 400 : tapAt + 300);
        await hostAct(g.cookie, g.id, action as HostAction);
        g.setNow(at === 'after' ? g.endsAt + 600 : tapAt + 500);
        return realSubmit(sid, input, latestAt);
      });
      const res = await answer(g.players[2].tok, 2);
      vi.restoreAllMocks();
      const counted = await countedAnswer(g, g.players[2].id);
      // The host's action was fully applied before this tap was saved, so the tap cannot
      // count; the server must say so instead of acknowledging it.
      if (res.status === 200) expect(counted).toBe(2);
      else expect(counted).toBeUndefined();
      expect(res.status).toBe(409);
      expect((await body<{ error: string }>(res)).json.error).toBe('too_late');
    }, 60_000);
  }

  it('a tap saved before the host acts counts (pause 400 ms after the deadline)', async () => {
    const g = await atAnswerWindow();
    g.setNow(g.endsAt - 100);
    expect((await answer(g.players[2].tok, 2)).status).toBe(200);
    g.setNow(g.endsAt + 400);
    await hostAct(g.cookie, g.id, { type: 'pause' });
    expect(await countedAnswer(g, g.players[2].id)).toBe(2);
  }, 60_000);

  it('a slow save still in flight when the host clicks is waited for and counts', async () => {
    const g = await atAnswerWindow();
    const store = getStore();
    g.setNow(g.endsAt - 100);
    const realSubmit = store.submitInput.bind(store);
    vi.spyOn(store, 'submitInput').mockImplementationOnce(async (sid, input, latestAt) => {
      await new Promise((r) => setTimeout(r, 400)); // real time: the save is slow
      return realSubmit(sid, input, latestAt);
    });
    const tap = answer(g.players[3].tok, 1);
    await new Promise((r) => setTimeout(r, 50));
    g.setNow(g.endsAt + 300); // the host clicks Pause just after the deadline
    const host = hostAct(g.cookie, g.id, { type: 'pause' });
    const [res] = await Promise.all([tap, host]);
    vi.restoreAllMocks();
    expect(res.status).toBe(200);
    expect(await countedAnswer(g, g.players[3].id)).toBe(1);
  }, 60_000);

  it('a slow first answer that ends the window cannot cancel a faster, confirmed change', async () => {
    const g = await atAnswerWindow();
    const [A, P, ...rest] = g.players;
    g.setNow(g.endsAt - 3000);
    for (const p of [A, ...rest]) expect((await answer(p.tok, 0, 1)).status).toBe(200);
    // P (the last to answer) taps first, but its save is slow; meanwhile A changes answer.
    const store = getStore();
    const realSubmit = store.submitInput.bind(store);
    let changeStatus = 0;
    g.setNow(g.endsAt - 2000);
    vi.spyOn(store, 'submitInput').mockImplementationOnce(async (sid, input, latestAt) => {
      g.setNow(g.endsAt - 1990);
      changeStatus = (await answer(A.tok, 3, 2)).status; // validated while P is not yet saved
      return realSubmit(sid, input, latestAt);
    });
    const pRes = await answer(P.tok, 2, 1);
    vi.restoreAllMocks();
    expect(pRes.status).toBe(200);
    expect(changeStatus).toBe(200);
    expect(await countedAnswer(g, A.id)).toBe(3); // the confirmed change was not lost
    expect(await countedAnswer(g, P.id)).toBe(2);
  }, 60_000);
});

describe('poll cursor', () => {
  it('is monotonic for every viewer, and an equal cursor always means the same view', async () => {
    const g = await atAnswerWindow();
    const strip = (v: Record<string, unknown>) => JSON.stringify({ ...v, serverNow: 0 });
    const seenByCursor = new Map<number, string>();
    const last = new Map<string, { rev: number; json: string }>();
    let rng = 7;
    const rand = () => ((rng = (rng * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    let t = g.endsAt - 4000;
    const until = g.endsAt + 25_000; // across the reveal and into the next question
    let checked = 0;
    while (t < until) {
      t += 150 + Math.floor(rand() * 200);
      g.setNow(t);
      if (rand() < 0.35) {
        const p = g.players[Math.floor(rand() * g.players.length)];
        await answer(p.tok, Math.floor(rand() * 4) as 0, Math.floor(rand() * 5));
      }
      if (rand() < 0.2) await hostGet(g.cookie, g.id); // persists folds and deadlines
      for (const p of g.players.slice(0, 4)) {
        const prev = last.get(p.id);
        const r = await playerGet(p.tok, prev ? { since: prev.rev } : undefined);
        if (r.json.unchanged) {
          expect(r.json.rev).toBe(prev!.rev);
          const full = await playerGet(p.tok); // what a fresh load shows right now
          expect(full.json.rev).toBe(prev!.rev);
          expect(strip(full.json as unknown as Record<string, unknown>)).toBe(prev!.json);
        } else {
          const json = strip(r.json as unknown as Record<string, unknown>);
          if (prev) expect(r.json.rev).toBeGreaterThanOrEqual(prev.rev);
          const key = r.json.rev * 100 + g.players.indexOf(p);
          const before = seenByCursor.get(key);
          if (before !== undefined) expect(json).toBe(before);
          seenByCursor.set(key, json);
          last.set(p.id, { rev: r.json.rev, json });
        }
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);
  }, 120_000);
});

describe('limits', () => {
  it('on Vercel, a client-supplied x-forwarded-for is ignored', () => {
    const prev = process.env.VERCEL;
    try {
      process.env.VERCEL = '1';
      expect(clientIp(new Request(BASE, { headers: { 'x-forwarded-for': '6.6.6.6' } }))).toBe('unknown');
      expect(clientIp(new Request(BASE, { headers: { 'x-real-ip': '1.1.1.1', 'x-forwarded-for': '6.6.6.6' } }))).toBe('1.1.1.1');
      expect(clientIp(new Request(BASE, { headers: { 'x-vercel-forwarded-for': '2.2.2.2' } }))).toBe('2.2.2.2');
      delete process.env.VERCEL;
      expect(clientIp(new Request(BASE, { headers: { 'x-forwarded-for': '6.6.6.6, 3.3.3.3' } }))).toBe('3.3.3.3');
    } finally {
      if (prev === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prev;
    }
  });

  it('a device already active in the session is not held back by the per-session join cap', async () => {
    const cookie = await loginCookie();
    const { view, faithful } = await publishedSession(cookie);
    const code = view.session.joinCode;
    const tok = tokenOf(view, faithful[0].id);
    expect((await playClaim.POST(req('/api/play/claim', { body: { deviceId: 'known-dev' }, headers: { 'x-player-token': tok } }))).status).toBe(200);
    const post = (ip: string, deviceId: string) =>
      join.POST(req(`/api/join/${code}`, { body: { playerId: faithful[1].id, deviceId }, headers: { 'x-real-ip': ip } }), params({ code }));
    for (let i = 0; i < 60; i++) expect((await post(`9.9.${Math.floor(i / 10)}.${i}`, `d${i}`)).status).toBe(200);
    expect((await post('8.8.8.8', 'stranger')).status).toBe(429);
    expect((await post('8.8.8.9', 'known-dev')).status).toBe(200);
  });

  it('a late duplicate of an older tap is acknowledged as ignored, not an error', async () => {
    const g = await atAnswerWindow();
    expect((await answer(g.players[0].tok, 2, 5, 'dev-x')).status).toBe(200);
    const res = await body<{ ok: boolean; ignored?: boolean; view: PlayerView }>(await answer(g.players[0].tok, 1, 4, 'dev-x'));
    expect(res.status).toBe(200);
    expect(res.json.ignored).toBe(true);
    expect(await countedAnswer(g, g.players[0].id)).toBe(2);
  }, 60_000);
});

describe('retest 2 regressions', () => {
  it('an on-time answer is not pushed past the deadline by an input with a later time saved first', async () => {
    const g = await atAnswerWindow();
    const store = getStore();
    g.setNow(g.endsAt - 50);
    const realSubmit = store.submitInput.bind(store);
    vi.spyOn(store, 'submitInput').mockImplementationOnce(async (sid, input, latestAt) => {
      // Meanwhile an input allowed after the deadline (a jury pick) is saved first.
      await realSubmit(sid, {
        playerId: g.players[7].id, kind: 'jury', key: 'jury',
        value: { type: 'jury_picks', suspectIds: [] }, at: g.endsAt + 300, seq: 0, deviceId: null,
      });
      return realSubmit(sid, input, latestAt);
    });
    const res = await answer(g.players[4].tok, 3);
    vi.restoreAllMocks();
    expect(res.status).toBe(200);
    expect(await countedAnswer(g, g.players[4].id)).toBe(3);
  }, 60_000);

  it('resending the same vote while the window is open is counted (200), not "too late"', async () => {
    const g = await atAnswerWindow();
    let host = await hostGet(g.cookie, g.id);
    let t = Date.now();
    for (let i = 0; i < 1500 && host.phase?.phase !== 'TABLE_VOTE'; i++) {
      t += 1000;
      g.setNow(t);
      host = await hostGet(g.cookie, g.id);
    }
    expect(host.phase?.phase).toBe('TABLE_VOTE');
    const voter = g.players.find((p) => host.tables[0]?.teams.some((tt) => tt.voting && host.players.find((x) => x.id === p.id)?.teamId === tt.teamId))!;
    const teamOf = (id: string) => host.players.find((x) => x.id === id)?.teamId;
    const mate = g.players.find((p) => p.id !== voter.id && teamOf(p.id) === teamOf(voter.id))!;
    const vote = () =>
      playAction.POST(
        req('/api/play/action', {
          body: { action: { type: 'vote', table: 1, stage: 'main', target: mate.id } },
          headers: { 'x-player-token': voter.tok },
        }),
      );
    expect((await vote()).status).toBe(200);
    g.setNow(t + 200);
    const again = await vote();
    expect([200]).toContain(again.status);
  }, 120_000);
});

describe('how far the store may move an input for ordering', () => {
  const live = (over: Partial<GameState['phase'] & object>, answers: GameState['answers'] = []) =>
    ({
      phase: { phase: 'QUESTION_ANSWER', endsAt: 10_000, pausedAt: null, ...over },
      players: [{ id: 'p_1', roleConfirmedAt: null }],
      answers, votes: [], finalDecisions: [], juryPicks: [], splitSteal: null, tiebreak: null,
    }) as unknown as GameState;
  const input = (kind: PendingInput['kind'] = 'answer'): PendingInput => ({
    playerId: 'p_1', kind, key: kind === 'answer' ? 'q0' : 'jury',
    value: kind === 'answer' ? { type: 'answer', questionIndex: 0, option: 1 } : { type: 'jury_picks', suspectIds: [] },
    at: 5000, seq: 1, deviceId: null,
  });
  it('a first answer may move up to just before its deadline', () => {
    expect(latestStoredAt(live({}), input())).toBe(9_999);
  });
  it('an answer change, or a jury pick, never moves', () => {
    const filled = live({}, [{ playerId: 'p_1', questionIndex: 0, option: 0, at: 4000, correct: false }]);
    expect(latestStoredAt(filled, input())).toBe(5000);
    expect(latestStoredAt(live({}), input('jury'))).toBe(5000);
  });
  it('while paused, only a short ordering slack', () => {
    expect(latestStoredAt(live({ pausedAt: 4000 }), input())).toBe(6000);
  });
});

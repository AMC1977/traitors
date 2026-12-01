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
import { deviceLabel, resetJoinLimits } from '@/lib/server/joinLimit';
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

describe('host auth', () => {
  it('requires the host cookie on host routes', async () => {
    const res = await sessions.GET(req('/api/host/sessions'));
    expect(res.status).toBe(401);
    expect((await body<{ error: string }>(res)).json.error).toBe('unauthorized');
    expect(res.headers.get('cache-control')).toMatch(/no-store/);

    const forged = await sessions.GET(req('/api/host/sessions', { headers: { cookie: `traitors_host=${Date.now() + 1e9}.AAAA` } }));
    expect(forged.status).toBe(401);
    const act = await hostActionRoute.POST(req('/api/host/sessions/s_x/action', { body: { action: { type: 'next' } } }), params({ id: 's_x' }));
    expect(act.status).toBe(401);
    const csv = await csvRoute.GET(req('/api/host/sessions/s_x/results.csv'), params({ id: 's_x' }));
    expect(csv.status).toBe(401);
    const qs = await qsets.GET(req('/api/host/question-sets'));
    expect(qs.status).toBe(401);
  });

  it('rejects a wrong passcode and accepts the right one', async () => {
    const bad = await login.POST(req('/api/host/login', { body: { passcode: 'nope' } }));
    expect(bad.status).toBe(401);
    expect(bad.headers.get('set-cookie')).toBeNull();
    const empty = await login.POST(req('/api/host/login', { body: {} }));
    expect(empty.status).toBe(401);

    const cookie = await loginCookie();
    expect((await body<{ authed: boolean }>(await me.GET(req('/api/host/me', { headers: { cookie } })))).json.authed).toBe(true);
    expect((await body<{ authed: boolean }>(await me.GET(req('/api/host/me')))).json.authed).toBe(false);
    const list = await sessions.GET(req('/api/host/sessions', { headers: { cookie } }));
    expect(list.status).toBe(200);
  });

  it('a cookie signed under another passcode is rejected', async () => {
    const cookie = await loginCookie();
    process.env.HOST_PASSCODE = 'changed';
    try {
      expect((await sessions.GET(req('/api/host/sessions', { headers: { cookie } }))).status).toBe(401);
    } finally {
      process.env.HOST_PASSCODE = PASS;
    }
  });
});

describe('player visibility through the API', () => {
  it('faithful never get answers or roles; traitor briefing has 11 answers only before the lobby', async () => {
    const cookie = await loginCookie();
    const { id, traitors, faithful, view } = await publishedSession(cookie);
    const traitorTokens = traitors.map((t) => tokenOf(view, t.id));
    const faithfulTokens = faithful.map((f) => tokenOf(view, f.id));

    // Published: faithful briefing.
    for (const tok of faithfulTokens) {
      const r = await playerGet(tok);
      expect(r.status).toBe(200);
      expect(r.json.screen.type).toBe('briefing');
      expect(r.text).not.toMatch(/correctIndex/);
      expect(r.text).not.toMatch(/"role":"traitor"/);
      expect(r.text.match(/"role":/g)?.length ?? 0).toBeLessThanOrEqual(1);
      for (const t of traitors) expect(r.text).not.toContain(t.id + '","role"');
    }

    // Published: traitor briefing carries the 11 answers.
    const tb = await playerGet(traitorTokens[0]);
    expect(tb.json.screen.type).toBe('briefing');
    if (tb.json.screen.type !== 'briefing') throw new Error('unreachable');
    expect(tb.json.screen.role).toBe('traitor');
    expect(tb.json.screen.traitorBriefing?.questions).toHaveLength(11);
    expect(tb.text.match(/"correctIndex"/g)).toHaveLength(11);

    // Open the lobby: briefing answers gone for everyone.
    await hostAct(cookie, id, { type: 'open_lobby' });
    for (const tok of [...traitorTokens, ...faithfulTokens]) {
      const r = await playerGet(tok);
      expect(r.json.screen.type).toBe('lobby');
      expect(r.text).not.toMatch(/correctIndex/);
      expect(r.text).not.toMatch(/traitorBriefing/);
    }

    // Run into question 1 with a controlled clock.
    vi.useFakeTimers({ toFake: ['Date'] });
    let now = Date.now();
    vi.setSystemTime(now);
    await hostAct(cookie, id, { type: 'start', force: true });

    const seen = new Set<string>();
    const screenToken = (await hostGet(cookie, id)).session.screenPath.replace('/screen/', '');
    for (let s = 0; s < 400; s++) {
      now += 1000;
      vi.setSystemTime(now);
      const host = await hostGet(cookie, id);
      const phase = host.phase?.phase ?? null;
      if (!phase) break;
      const scr = await body<ScreenView>(await screenRoute.GET(req(`/api/screen/${screenToken}`), params({ screenToken })));
      for (const tok of faithfulTokens) {
        const r = await playerGet(tok);
        expect(r.status).toBe(200);
        expect(r.text).not.toMatch(/"role":"traitor"/);
        expect(r.text).not.toMatch(/aidCorrectIndex/);
        if (phase === 'QUESTION_DISCUSS' || phase === 'QUESTION_ANSWER') {
          expect(r.text, phase).not.toMatch(/correctIndex/);
        }
      }
      if (phase === 'QUESTION_DISCUSS' || phase === 'QUESTION_ANSWER') {
        expect(scr.text).not.toMatch(/correctIndex/);
      }
      if (phase === 'QUESTION_REVEAL') {
        const r = await playerGet(faithfulTokens[0]);
        expect(r.text).toMatch(/correctIndex/);
        expect(scr.text).toMatch(/correctIndex/);
      }
      seen.add(phase);
      if (phase === 'QUESTION_REVEAL') break;
    }
    expect([...seen]).toEqual(expect.arrayContaining(['BRIEFING', 'ROLES', 'NEXT_UP', 'QUESTION_DISCUSS', 'QUESTION_ANSWER', 'QUESTION_REVEAL']));
  }, 60_000);
});

describe('polling protocol and devices', () => {
  it('answers unchanged for ?since=rev and a full view after a change', async () => {
    const cookie = await loginCookie();
    const { id, faithful, view } = await publishedSession(cookie);
    const tok = tokenOf(view, faithful[0].id);

    const full = await playerGet(tok);
    expect(full.json.kind).toBe('player');
    const rev = full.json.rev;
    expect(typeof rev).toBe('number');
    expect(typeof full.json.serverNow).toBe('number');

    const same = await playerGet(tok, { since: rev });
    expect(same.json).toEqual({ unchanged: true, rev, serverNow: expect.any(Number) });

    const stale = await playerGet(tok, { since: rev - 1 });
    expect(stale.json.kind).toBe('player');

    await hostAct(cookie, id, { type: 'rename_session', name: 'Renamed party' });
    const after = await playerGet(tok, { since: rev });
    expect(after.json.kind).toBe('player');
    expect(after.json.rev).toBeGreaterThan(rev);
    expect(after.json.sessionName).toBe('Renamed party');

    // Screen route follows the same protocol.
    const screenToken = (await hostGet(cookie, id)).session.screenPath.replace('/screen/', '');
    const s1 = await body<ScreenView>(await screenRoute.GET(req(`/api/screen/${screenToken}`), params({ screenToken })));
    expect(s1.json.kind).toBe('screen');
    const s2 = await body<{ unchanged?: boolean }>(
      await screenRoute.GET(req(`/api/screen/${screenToken}?since=${s1.json.rev}`), params({ screenToken })),
    );
    expect(s2.json.unchanged).toBe(true);
    const missing = await screenRoute.GET(req('/api/screen/nope'), params({ screenToken: 'nope' }));
    expect(missing.status).toBe(404);
  });

  it('rejects unknown tokens and reports a moved device', async () => {
    const cookie = await loginCookie();
    const { faithful, view } = await publishedSession(cookie);
    const tok = tokenOf(view, faithful[0].id);

    expect((await playerGet('not-a-token')).status).toBe(401);
    expect((await playView.GET(req('/api/play/view'))).status).toBe(401);

    const claim = await playClaim.POST(req('/api/play/claim', { body: { deviceId: 'dev-A' }, headers: { 'x-player-token': tok } }));
    expect(claim.status).toBe(200);
    expect((await body<{ ok: boolean; view: PlayerView }>(claim)).json.view.kind).toBe('player');

    expect((await playerGet(tok, { device: 'dev-A' })).json.kind).toBe('player');
    const moved = await playerGet(tok, { device: 'dev-B' });
    expect(moved.json).toEqual({ movedToAnotherDevice: true, serverNow: expect.any(Number) });
    // Moved check comes before the since check.
    const movedSince = await playerGet(tok, { device: 'dev-B', since: 0 });
    expect(movedSince.json.movedToAnotherDevice).toBe(true);

    const act = await playAction.POST(
      req('/api/play/action', { body: { action: { type: 'confirm_role' } }, headers: { 'x-player-token': tok, 'x-device-id': 'dev-B' } }),
    );
    expect(act.status).toBe(409);
    expect((await body<{ error: string }>(act)).json.error).toBe('moved');
  });
});

describe('join flow, rules and question sets', () => {
  it('join info, request, wrong secret, approval', async () => {
    const cookie = await loginCookie();
    const { id, view, faithful } = await publishedSession(cookie);
    const code = view.session.joinCode;

    const info = await body<{ sessionName: string; open: boolean; players: { id: string }[] }>(
      await join.GET(req(`/api/join/${code.toLowerCase()}`), params({ code: code.toLowerCase() })),
    );
    expect(info.status).toBe(200);
    expect(info.json.open).toBe(true);
    expect(info.json.players).toHaveLength(8);
    expect(info.text).not.toMatch(/role|token/i);

    expect((await join.GET(req('/api/join/ZZZZZ'), params({ code: 'ZZZZZ' }))).status).toBe(404);

    const created = await body<{ requestId: string; requestSecret: string }>(
      await join.POST(req(`/api/join/${code}`, { body: { playerId: faithful[0].id, deviceId: 'dev-J' } }), params({ code })),
    );
    expect(created.status, created.text).toBe(200);
    const { requestId, requestSecret } = created.json;

    const wrong = await joinStatus.GET(req(`/api/join/${code}/request/${requestId}?secret=nope`), params({ code, requestId }));
    expect(wrong.status).toBe(404);
    const pending = await body<{ status: string; playerToken?: string }>(
      await joinStatus.GET(req(`/api/join/${code}/request/${requestId}?secret=${requestSecret}`), params({ code, requestId })),
    );
    expect(pending.json).toEqual({ status: 'pending' });

    await hostAct(cookie, id, { type: 'approve_rejoin', requestId });
    const approved = await body<{ status: string; playerToken?: string }>(
      await joinStatus.GET(req(`/api/join/${code}/request/${requestId}?secret=${requestSecret}`), params({ code, requestId })),
    );
    expect(approved.json.status).toBe('approved');
    expect(approved.json.playerToken).toBe(tokenOf(view, faithful[0].id));
  });

  it('serves rules, CSV and question sets', async () => {
    const cookie = await loginCookie();
    const { id, view } = await publishedSession(cookie);

    const generic = await body<{ sessionName: null; numbers: { traitors: number } }>(await rules.GET(req('/api/rules')));
    expect(generic.json.sessionName).toBeNull();
    expect(generic.json.numbers.traitors).toBe(0);
    const code = view.session.joinCode;
    const byCode = await body<{ sessionName: string }>(await rulesByCode.GET(req(`/api/rules/${code}`), params({ code })));
    expect(byCode.json.sessionName).toBe('Office party');

    const csv = await csvRoute.GET(req(`/api/host/sessions/${id}/results.csv`, { headers: { cookie } }), params({ id }));
    expect(csv.status).toBe(200);
    expect(csv.headers.get('content-type')).toMatch(/text\/csv/);
    expect(csv.headers.get('content-disposition')).toContain(`traitors-${code}-results.csv`);

    const list = await body<{ sets: { id: string; count: number }[] }>(await qsets.GET(req('/api/host/question-sets', { headers: { cookie } })));
    expect(list.json.sets[0].id).toBe('starter');
    const putStarter = await qsetById.PUT(
      req('/api/host/question-sets/starter', { method: 'PUT', body: { name: 'x' }, headers: { cookie } }),
      params({ id: 'starter' }),
    );
    expect(putStarter.status).toBe(403);

    const made = await body<{ id: string; errors: unknown[] }>(
      await qsets.POST(req('/api/host/question-sets', { body: { name: 'Mine', fromSetId: 'starter' }, headers: { cookie } })),
    );
    expect(made.status, made.text).toBe(200);
    const got = await body<{ set: { questions: unknown[]; readOnly: boolean } }>(
      await qsetById.GET(req(`/api/host/question-sets/${made.json.id}`, { headers: { cookie } }), params({ id: made.json.id })),
    );
    expect(got.json.set.readOnly).toBe(false);
    expect(got.json.set.questions.length).toBeGreaterThanOrEqual(48);
    const del = await qsetById.DELETE(
      req(`/api/host/question-sets/${made.json.id}`, { method: 'DELETE', headers: { cookie } }),
      params({ id: made.json.id }),
    );
    expect(del.status).toBe(200);
  });

  it('creates a rehearsal and deletes a session with its tokens', async () => {
    const cookie = await loginCookie();
    const res = await body<{ sessionId: string }>(
      await sessions.POST(req('/api/host/sessions', { body: { name: 'x', rehearsal: { players: 8 } }, headers: { cookie } })),
    );
    expect(res.status, res.text).toBe(200);
    const view = await hostGet(cookie, res.json.sessionId);
    expect(view.session.isRehearsal).toBe(true);
    expect(view.session.status).toBe('lobby');
    const tok = tokenOf(view, view.players[0].id);
    expect((await playerGet(tok)).status).toBe(200);

    const del = await sessionById.DELETE(
      req(`/api/host/sessions/${res.json.sessionId}`, { method: 'DELETE', headers: { cookie } }),
      params({ id: res.json.sessionId }),
    );
    expect(del.status).toBe(200);
    expect((await playerGet(tok)).status).toBe(401);
  });
});

describe('login rate limiting', () => {
  it('delays a wrong passcode and locks an IP out after 30 failures a minute', async () => {
    loginLimitConfig.delayMs = 120;
    const t0 = Date.now();
    const slow = await login.POST(req('/api/host/login', { body: { passcode: 'x' }, headers: { 'x-forwarded-for': '1.1.1.1' } }));
    expect(slow.status).toBe(401);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(100);
    loginLimitConfig.delayMs = 0;

    const ip = { 'x-forwarded-for': '9.9.9.9, 10.0.0.1' };
    for (let i = 0; i < 29; i++) {
      expect((await login.POST(req('/api/host/login', { body: { passcode: `bad${i}` }, headers: ip }))).status).toBe(401);
    }
    // 29 failures: the host can still get in.
    expect((await login.POST(req('/api/host/login', { body: { passcode: PASS }, headers: ip }))).status).toBe(200);
    await login.POST(req('/api/host/login', { body: { passcode: 'bad-last' }, headers: ip }));
    const locked = await login.POST(req('/api/host/login', { body: { passcode: PASS }, headers: ip }));
    expect(locked.status).toBe(401);
    expect(locked.headers.get('set-cookie')).toBeNull();
    expect((await body<{ message: string }>(locked)).json.message).toMatch(/Too many/);
    const other = await login.POST(req('/api/host/login', { body: { passcode: PASS }, headers: { 'x-forwarded-for': '8.8.8.8' } }));
    expect(other.status).toBe(200);
  });
});

describe('cheap polling, presence and deadline retries', () => {
  it('fast path answers unchanged without reading the state', async () => {
    const cookie = await loginCookie();
    const { id, faithful, view } = await publishedSession(cookie);
    const tok = tokenOf(view, faithful[0].id);
    const first = await playerGet(tok);
    const rev = first.json.rev;
    const screenToken = view.session.screenPath.replace('/screen/', '');
    const scr = await body<ScreenView>(await screenRoute.GET(req(`/api/screen/${screenToken}`), params({ screenToken })));

    const store = getStore();
    const getSession = vi.spyOn(store, 'getSession');
    const cas = vi.spyOn(store, 'casSession');
    for (let i = 0; i < 3; i++) {
      expect((await playerGet(tok, { since: rev })).json).toEqual({ unchanged: true, rev, serverNow: expect.any(Number) });
    }
    const s2 = await body<{ unchanged?: boolean }>(
      await screenRoute.GET(req(`/api/screen/${screenToken}?since=${scr.json.rev}`), params({ screenToken })),
    );
    expect(s2.json.unchanged).toBe(true);
    expect(getSession).not.toHaveBeenCalled();
    expect(cas).not.toHaveBeenCalled();

    // A change makes the next poll build a full view (from this instance's cache).
    await hostAct(cookie, id, { type: 'rename_session', name: 'Changed' });
    const after = await playerGet(tok, { since: rev });
    expect(after.json.kind).toBe('player');
    expect(after.json.sessionName).toBe('Changed');
  });

  it('presence writes go to the token row, never bump rev or rewrite the state', async () => {
    const cookie = await loginCookie();
    const { id, faithful, view } = await publishedSession(cookie);
    await hostAct(cookie, id, { type: 'open_lobby' });
    const tok = tokenOf(view, faithful[0].id);

    vi.useFakeTimers({ toFake: ['Date'] });
    let now = Date.now();
    vi.setSystemTime(now);
    const first = await playerGet(tok);
    const rev = first.json.rev;
    const version = (await getStore().getSession(id))!.version;

    const store = getStore();
    const cas = vi.spyOn(store, 'casSession');
    const touch = vi.spyOn(store, 'touchPlayerPresence');
    now += 16_000;
    vi.setSystemTime(now);
    const again = await playerGet(tok);
    expect(again.json.rev).toBe(rev);
    expect(touch).toHaveBeenCalledTimes(1);
    // Within 15 s: no presence write at all.
    now += 2_000;
    vi.setSystemTime(now);
    await playerGet(tok, { since: rev });
    expect(touch).toHaveBeenCalledTimes(1);
    expect(cas).not.toHaveBeenCalled();
    expect((await getStore().getSession(id))!.version).toBe(version);

    // The host view still sees the presence.
    const host = await hostGet(cookie, id);
    const hp = host.players.find((p) => p.id === faithful[0].id)!;
    expect(hp.lastSeenAt).toBe(now - 2_000);
    expect(hp.connected).toBe(true);
  });

  it('an answer that arrived before the deadline survives a CAS retry after it', async () => {
    const cookie = await loginCookie();
    const { id, faithful, view } = await publishedSession(cookie);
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
    const endsAt = host.phase!.endsAt!;
    vi.setSystemTime(endsAt - 50);

    const store = getStore();
    const realCas = store.casSession.bind(store);
    let conflicts = 0;
    vi.spyOn(store, 'casSession').mockImplementation(async (sid, v, st) => {
      if (conflicts === 0) {
        conflicts++;
        vi.setSystemTime(endsAt + 500); // the retry happens after the deadline
        return null;
      }
      return realCas(sid, v, st);
    });

    const tok = tokenOf(view, faithful[0].id);
    const res = await playAction.POST(
      req('/api/play/action', { body: { action: { type: 'answer', questionIndex: 0, option: 1 } }, headers: { 'x-player-token': tok } }),
    );
    const b = await body<{ ok: boolean; view: PlayerView }>(res);
    expect(b.status, b.text).toBe(200);
    expect(conflicts).toBe(1);
    vi.restoreAllMocks();

    host = await hostGet(cookie, id);
    expect(host.answers.some((a) => a.playerId === faithful[0].id && a.questionIndex === 0 && a.option === 1)).toBe(true);
    expect(host.phase?.phase).toBe('QUESTION_REVEAL');
  }, 60_000);
});

describe('device takeover with a stale token row', () => {
  async function setup() {
    const cookie = await loginCookie();
    const { id, faithful, view } = await publishedSession(cookie);
    await hostAct(cookie, id, { type: 'open_lobby' });
    const tok = tokenOf(view, faithful[0].id);
    const claim = (device: string) =>
      playClaim.POST(req('/api/play/claim', { body: { deviceId: device }, headers: { 'x-player-token': tok } }));
    return { id, tok, claim, playerId: faithful[0].id };
  }

  it('heals after a token sync failed following a successful claim', async () => {
    const { tok, claim, id } = await setup();
    expect((await claim('dev-A')).status).toBe(200);
    const store = getStore();
    vi.spyOn(store, 'syncPlayerTokens').mockRejectedValueOnce(new Error('network blip'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // The claim committed, so it is reported as a success even though the row sync failed.
    expect((await claim('dev-B')).status).toBe(200);
    vi.restoreAllMocks();
    expect((await getStore().findPlayerByToken(tok))!.deviceId).toBe('dev-A');
    expect((await getStore().getSession(id))!.state.players.find((p) => p.token === tok)!.activeDeviceId).toBe('dev-B');

    const rev = (await getStore().getSessionMeta(id))!.rev;
    const b = await playerGet(tok, { device: 'dev-B', since: rev - 1 });
    expect(b.json.kind).toBe('player');
    expect((await getStore().findPlayerByToken(tok))!.deviceId).toBe('dev-B');
    expect((await playerGet(tok, { device: 'dev-A' })).json.movedToAnotherDevice).toBe(true);
    // Re-claiming always re-syncs, even when nothing in the state changes.
    await getStore().syncPlayerTokens(id, [{ token: tok, playerId: (await getStore().findPlayerByToken(tok))!.playerId, deviceId: 'stale' }]);
    expect((await claim('dev-B')).status).toBe(200);
    expect((await getStore().findPlayerByToken(tok))!.deviceId).toBe('dev-B');
  });

  it('out-of-order syncs from two quick takeovers do not lock out the real device', async () => {
    const { tok, claim, id, playerId } = await setup();
    expect((await claim('dev-A')).status).toBe(200);
    expect((await claim('dev-B')).status).toBe(200);
    // A's slower sync lands last and overwrites the row.
    await getStore().syncPlayerTokens(id, [{ token: tok, playerId, deviceId: 'dev-A' }]);

    const rev = (await getStore().getSessionMeta(id))!.rev;
    const b = await playerGet(tok, { device: 'dev-B', since: rev });
    expect(b.json.movedToAnotherDevice).toBeUndefined();
    expect((await getStore().findPlayerByToken(tok))!.deviceId).toBe('dev-B');
    expect((await playerGet(tok, { device: 'dev-A', since: rev })).json.movedToAnotherDevice).toBe(true);

    // Common case after healing: the real device is answered from the fast path.
    const getSession = vi.spyOn(getStore(), 'getSession');
    expect((await playerGet(tok, { device: 'dev-B', since: rev })).json.unchanged).toBe(true);
    expect(getSession).not.toHaveBeenCalled();
  });
});

describe('phase 1 hardening', () => {
  it('serves full views from the instance cache and dedupes concurrent loads after another instance writes', async () => {
    const cookie = await loginCookie();
    const { id, faithful, view } = await publishedSession(cookie);
    await hostAct(cookie, id, { type: 'open_lobby' });
    const tok = tokenOf(view, faithful[0].id);
    const store = getStore();
    const getSession = vi.spyOn(store, 'getSession');
    // Cached after this instance's own write: a full view needs no state read.
    expect((await playerGet(tok)).json.kind).toBe('player');
    expect(getSession).not.toHaveBeenCalled();

    // Another instance (separate store object, same storage) writes a new version.
    const other = new FileStore(process.env.TRAITORS_DATA_DIR!);
    const cur = (await other.getSession(id))!;
    await other.casSession(id, cur.version, { ...cur.state, name: 'From elsewhere', rev: cur.state.rev + 1 });
    const views = await Promise.all(Array.from({ length: 5 }, () => playerGet(tok)));
    for (const v of views) expect(v.json.sessionName).toBe('From elsewhere');
    expect(getSession).toHaveBeenCalledTimes(1);
  });

  it('host GET supports ?since= without reading the state', async () => {
    const cookie = await loginCookie();
    const { id } = await publishedSession(cookie);
    const full = await hostGet(cookie, id);
    const getSession = vi.spyOn(getStore(), 'getSession');
    const res = await sessionById.GET(req(`/api/host/sessions/${id}?since=${full.rev}`, { headers: { cookie } }), params({ id }));
    expect((await body<{ unchanged?: boolean }>(res)).json.unchanged).toBe(true);
    expect(getSession).not.toHaveBeenCalled();
    const stale = await sessionById.GET(req(`/api/host/sessions/${id}?since=${full.rev - 1}`, { headers: { cookie } }), params({ id }));
    expect((await body<HostView>(stale)).json.kind).toBe('host');
  });

  it('a repeated `next` carrying an old expectSeq is harmless', async () => {
    const cookie = await loginCookie();
    const { id } = await publishedSession(cookie);
    await hostAct(cookie, id, { type: 'open_lobby' });
    await hostAct(cookie, id, { type: 'start', force: true });
    const before = await hostGet(cookie, id);
    expect(before.phase?.phase).toBe('BRIEFING');
    const seq = before.phase!.seq;
    const send = async () =>
      body<{ ok: boolean; stale?: boolean; view: HostView }>(
        await hostActionRoute.POST(
          req(`/api/host/sessions/${id}/action`, { body: { action: { type: 'next' }, expectSeq: seq }, headers: { cookie } }),
          params({ id }),
        ),
      );
    const first = await send();
    expect(first.json.view.phase?.phase).toBe('ROLES');
    expect(first.json.stale).toBeUndefined();
    const second = await send();
    expect(second.status).toBe(200);
    expect(second.json.stale).toBe(true);
    expect(second.json.view.phase?.phase).toBe('ROLES');
  });

  it('caps body size and long host strings', async () => {
    const cookie = await loginCookie();
    const { id } = await publishedSession(cookie);
    const big = await hostActionRoute.POST(
      req(`/api/host/sessions/${id}/action`, { body: { action: { type: 'rename_session', name: 'x'.repeat(70_000) } }, headers: { cookie } }),
      params({ id }),
    );
    expect(big.status).toBe(413);
    expect((await body<{ error: string; message: string }>(big)).json.message).toMatch(/too large/);
    const longItem = await hostActionRoute.POST(
      req(`/api/host/sessions/${id}/action`, {
        body: { action: { type: 'set_rules_template', template: { sections: [{ title: 'T', items: ['y'.repeat(1001)] }] } } },
        headers: { cookie },
      }),
      params({ id }),
    );
    expect(longItem.status).toBe(422);
  });

  it('login lockout keys on the platform IP, not a spoofed first hop, and spares the host cookie', async () => {
    for (let i = 0; i < 30; i++) {
      await login.POST(req('/api/host/login', { body: { passcode: 'bad' }, headers: { 'x-forwarded-for': `6.6.6.${i}, 7.7.7.7` } }));
    }
    const spoof = await login.POST(req('/api/host/login', { body: { passcode: PASS }, headers: { 'x-forwarded-for': '1.2.3.4, 7.7.7.7' } }));
    expect(spoof.status).toBe(401);
    // x-real-ip wins over forwarded-for.
    const real = await login.POST(req('/api/host/login', { body: { passcode: PASS }, headers: { 'x-real-ip': '5.5.5.5', 'x-forwarded-for': '7.7.7.7' } }));
    expect(real.status).toBe(200);
    // Same locked IP, but already holding a valid host cookie: never locked out.
    const cookie = real.headers.get('set-cookie')!.split(';')[0];
    const withCookie = await login.POST(req('/api/host/login', { body: { passcode: PASS }, headers: { 'x-forwarded-for': '7.7.7.7', cookie } }));
    expect(withCookie.status).toBe(200);
  });

  it('rate-limits join requests per IP and per session', async () => {
    const cookie = await loginCookie();
    const { view, faithful } = await publishedSession(cookie);
    const code = view.session.joinCode;
    const post = (ip: string) =>
      join.POST(req(`/api/join/${code}`, { body: { playerId: faithful[0].id, deviceId: `d-${ip}` }, headers: { 'x-real-ip': ip } }), params({ code }));
    for (let i = 0; i < 10; i++) expect((await post('4.4.4.4')).status).toBe(200);
    const over = await post('4.4.4.4');
    expect(over.status).toBe(429);
    for (let i = 0; i < 50; i++) expect((await post(`3.3.${Math.floor(i / 10)}.${i}`)).status).toBe(200);
    expect((await post('2.2.2.2')).status).toBe(429); // 61st for this session
  });

  it('labels devices without keeping the raw user agent', () => {
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1')).toBe('iPhone · Safari');
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36')).toBe('Android · Chrome');
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 Edg/120.0')).toBe('Windows · Edge');
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_1) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15')).toBe('Mac · Safari');
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0 Mobile/15E148 Safari/604.1')).toBe('iPhone · Chrome');
    expect(deviceLabel(null)).toBe('Unknown device');
  });
});

describe('player inputs without compare-and-swap', () => {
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

  const answer = (tok: string, option: 0 | 1 | 2 | 3, seq?: number) =>
    playAction.POST(
      req('/api/play/action', { body: { action: { type: 'answer', questionIndex: 0, option, ...(seq !== undefined ? { seq } : {}) } }, headers: { 'x-player-token': tok } }),
    );

  it('an answer is stored as an input (no session CAS), shows live, and is folded and deleted after the grace period', async () => {
    const g = await atAnswerWindow();
    const store = getStore();
    const cas = vi.spyOn(store, 'casSession');
    const res = await answer(g.players[0].tok, 2);
    const b = await body<{ ok: boolean; view: PlayerView }>(res);
    expect(b.status, b.text).toBe(200);
    expect(b.json.view.screen.type === 'question' && b.json.view.screen.myAnswer).toBe(2);
    expect(cas).not.toHaveBeenCalled();
    expect(await store.listInputs(g.id)).toHaveLength(1);
    vi.restoreAllMocks();

    // Live everywhere at once: the console sees it.
    const host = await hostGet(g.cookie, g.id);
    expect(host.answers.find((a) => a.playerId === g.players[0].id)?.option).toBe(2);
    // Stored state folds it only after the grace period; then the input is deleted.
    g.setNow(Date.now() + 2500);
    await hostGet(g.cookie, g.id);
    const stored = (await store.getSession(g.id))!.state;
    expect(stored.answers.find((a) => a.playerId === g.players[0].id)?.option).toBe(2);
    expect(await store.listInputs(g.id)).toEqual([]);
  }, 60_000);

  it('the latest tap (highest seq) wins even when it arrives first', async () => {
    const g = await atAnswerWindow();
    expect((await answer(g.players[1].tok, 3, 2)).status).toBe(200);
    expect((await answer(g.players[1].tok, 1, 1)).status).toBe(200); // older tap, delivered late
    g.setNow(Date.now() + 50); // stored times are commit-ordered (+1 ms each)
    const host = await hostGet(g.cookie, g.id);
    expect(host.answers.find((a) => a.playerId === g.players[1].id)?.option).toBe(3);
    expect((await answer(g.players[1].tok, 0, 3)).status).toBe(200);
    g.setNow(Date.now() + 50);
    expect((await hostGet(g.cookie, g.id)).answers.find((a) => a.playerId === g.players[1].id)?.option).toBe(0);
  }, 60_000);

  it('everyone answering ends the window at once', async () => {
    const g = await atAnswerWindow();
    for (const p of g.players) expect((await answer(p.tok, 1)).status).toBe(200);
    g.setNow(Date.now() + 50);
    const host = await hostGet(g.cookie, g.id);
    expect(host.phase?.phase).toBe('QUESTION_REVEAL');
    expect(Date.now()).toBeLessThan(g.endsAt);
  }, 60_000);

  it('an answer validated before the deadline but committed after a later poll still counts', async () => {
    const g = await atAnswerWindow();
    const store = getStore();
    g.setNow(g.endsAt - 100);
    const realSubmit = store.submitInput.bind(store);
    vi.spyOn(store, 'submitInput').mockImplementationOnce(async (sid, input, latestAt) => {
      // While this submit is in flight, the deadline passes and the console polls.
      g.setNow(g.endsAt + 500);
      const h = await hostGet(g.cookie, g.id);
      expect(h.phase?.phase).toBe('QUESTION_REVEAL'); // live view moves on
      return realSubmit(sid, input, latestAt);
    });
    const res = await answer(g.players[2].tok, 2);
    expect(res.status).toBe(200);
    vi.restoreAllMocks();
    g.setNow(g.endsAt + 3000);
    const host = await hostGet(g.cookie, g.id);
    expect(host.answers.find((a) => a.playerId === g.players[2].id && a.questionIndex === 0)?.option).toBe(2);
    const stored = (await store.getSession(g.id))!.state;
    expect(stored.answers.find((a) => a.playerId === g.players[2].id)?.option).toBe(2);
    expect(stored.questionResults.length).toBeGreaterThan(0);
  }, 60_000);

  it('crash safety: a fold whose input delete fails keeps the input, and refolding counts it once', async () => {
    const g = await atAnswerWindow();
    const store = getStore();
    expect((await answer(g.players[3].tok, 1)).status).toBe(200);
    vi.spyOn(store, 'deleteInputs').mockRejectedValueOnce(new Error('crash before delete'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    g.setNow(Date.now() + 2500);
    await hostGet(g.cookie, g.id); // folds + CAS, delete fails
    expect(await store.listInputs(g.id)).toHaveLength(1);
    vi.restoreAllMocks();
    // A failed CAS after folding also keeps the input.
    expect((await answer(g.players[4].tok, 3)).status).toBe(200);
    vi.spyOn(store, 'casSession').mockResolvedValue(null);
    g.setNow(Date.now() + 2500);
    await hostGet(g.cookie, g.id);
    expect((await store.listInputs(g.id)).some((i) => i.playerId === g.players[4].id)).toBe(true);
    vi.restoreAllMocks();
    g.setNow(Date.now() + 100);
    await hostGet(g.cookie, g.id);
    const stored = (await store.getSession(g.id))!.state;
    expect(stored.answers.filter((a) => a.playerId === g.players[3].id)).toHaveLength(1);
    expect(stored.answers.find((a) => a.playerId === g.players[4].id)?.option).toBe(3);
  }, 60_000);

  it('the fast path includes inputs_rev in the cursor', async () => {
    const g = await atAnswerWindow();
    const viewer = g.players[5].tok;
    const first = await playerGet(viewer);
    const rev = first.json.rev;
    const getSession = vi.spyOn(getStore(), 'getSession');
    expect((await playerGet(viewer, { since: rev })).json.unchanged).toBe(true);
    expect(getSession).not.toHaveBeenCalled();
    expect((await answer(g.players[6].tok, 0)).status).toBe(200);
    const after = await playerGet(viewer, { since: rev });
    expect(after.json.kind).toBe('player');
    expect(after.json.rev).toBeGreaterThan(rev);
    expect((await playerGet(viewer, { since: after.json.rev })).json.unchanged).toBe(true);
  }, 60_000);
});

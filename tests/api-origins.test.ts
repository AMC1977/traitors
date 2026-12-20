import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { HostAction, HostView, HouseEnterResponse, SessionsListResponse } from '@/lib/types';

import * as login from '@/app/api/host/login/route';
import * as sessions from '@/app/api/host/sessions/route';
import * as duplicate from '@/app/api/host/sessions/[id]/duplicate/route';
import * as hostActionRoute from '@/app/api/host/sessions/[id]/action/route';
import * as csvRoute from '@/app/api/host/sessions/[id]/results.csv/route';
import * as enter from '@/app/api/join/[code]/enter/route';
import * as playView from '@/app/api/play/view/route';
import * as screenRoute from '@/app/api/screen/[screenToken]/route';
import { MAX_HOST_ORIGINS, withHostOrigin } from '@/lib/engine';
import { getStore } from '@/lib/store';
import { loginLimitConfig, resetLoginLimits } from '@/lib/server/loginLimit';
import { resetJoinLimits } from '@/lib/server/joinLimit';
import { requestOrigin } from '@/lib/server/origin';

const BASE = 'http://localhost';
const PASS = 'correct-horse';
const CONSOLE_IP = '203.0.113.7';
const PHONE_IP = '198.51.100.23';
const MAC_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
let dataDir = '';
const saved = { dir: process.env.TRAITORS_DATA_DIR, pass: process.env.HOST_PASSCODE, vercel: process.env.VERCEL };

beforeAll(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'traitors-origins-'));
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
  resetLoginLimits();
  resetJoinLimits();
  if (saved.vercel === undefined) delete process.env.VERCEL;
  else process.env.VERCEL = saved.vercel;
});

const params = <T,>(p: T) => ({ params: Promise.resolve(p) });
function req(url: string, init?: { method?: string; body?: unknown; headers?: Record<string, string> }): Request {
  const headers: Record<string, string> = { ...(init?.headers ?? {}) };
  if (init?.body !== undefined) headers['content-type'] = 'application/json';
  return new Request(BASE + url, {
    method: init?.method ?? (init?.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
}
async function body<T>(res: Response): Promise<{ status: number; json: T; text: string }> {
  const text = await res.text();
  return { status: res.status, text, json: JSON.parse(text) as T };
}
async function cookie(): Promise<string> {
  const res = await login.POST(req('/api/host/login', { body: { passcode: PASS } }));
  return res.headers.get('set-cookie')!.split(';')[0];
}
const consoleHeaders = (c: string) => ({ cookie: c, 'x-real-ip': CONSOLE_IP, 'user-agent': MAC_UA });
async function hostAct(c: string, id: string, action: HostAction) {
  return body<{ view: HostView }>(
    await hostActionRoute.POST(req(`/api/host/sessions/${id}/action`, { body: { action }, headers: { cookie: c } }), params({ id })),
  );
}
async function enterAs(code: string, name: string, deviceId: string, ip: string, hostPin?: string) {
  return body<HouseEnterResponse & { error?: string }>(
    await enter.POST(
      req(`/api/join/${code}/enter`, { body: { name, deviceId, ...(hostPin ? { hostPin } : {}) }, headers: { 'x-real-ip': ip, 'user-agent': IPHONE_UA } }),
      params({ code }),
    ),
  );
}

describe('where a session is hosted from', () => {
  it('records the console that created a session and shows it in the console and the sessions list', async () => {
    const c = await cookie();
    const created = await body<{ sessionId: string }>(
      await sessions.POST(req('/api/host/sessions', { body: { name: 'Office party' }, headers: consoleHeaders(c) })),
    );
    expect(created.status).toBe(200);
    const view = (await hostAct(c, created.json.sessionId, { type: 'rename_session', name: 'Office party' })).json.view;
    expect(view.origins.creator).toMatchObject({ ip: CONSOLE_IP, device: 'Mac · Chrome', city: null, country: null });
    expect(view.origins.creator!.at).toBeGreaterThan(0);
    expect(view.origins.hosts).toEqual([]);

    const list = await body<SessionsListResponse>(await sessions.GET(req('/api/host/sessions', { headers: { cookie: c } })));
    const row = list.json.sessions.find((x) => x.id === created.json.sessionId)!;
    expect(row.createdFrom).toBe(`${CONSOLE_IP} · Mac · Chrome`);
  });

  it('gives a duplicate its own creator, not the original one', async () => {
    const c = await cookie();
    const first = await body<{ sessionId: string }>(await sessions.POST(req('/api/host/sessions', { body: { name: 'First' }, headers: consoleHeaders(c) })));
    const copy = await body<{ sessionId: string }>(
      await duplicate.POST(
        req(`/api/host/sessions/${first.json.sessionId}/duplicate`, { body: {}, headers: { cookie: c, 'x-real-ip': '192.0.2.99', 'user-agent': MAC_UA } }),
        params({ id: first.json.sessionId }),
      ),
    );
    expect(copy.status).toBe(200);
    const state = (await getStore().getSession(copy.json.sessionId))!.state;
    expect(state.origins?.creator?.ip).toBe('192.0.2.99');
  });

  it('records where a house party host joined from, and never sends any of it to a phone, the big screen or the CSV', async () => {
    const c = await cookie();
    const created = await body<{ sessionId: string }>(
      await sessions.POST(req('/api/host/sessions', { body: { name: "Sam's house party", mode: 'house' }, headers: consoleHeaders(c) })),
    );
    const id = created.json.sessionId;
    const opened = (await hostAct(c, id, { type: 'open_lobby' })).json.view;
    const code = opened.session.joinCode;

    const host = await enterAs(code, 'Sam', 'dev-sam', PHONE_IP, opened.hostPin!);
    expect(host.status).toBe(200);
    const guest = await enterAs(code, 'Ann', 'dev-ann', '198.51.100.77');
    expect(guest.status).toBe(200);

    const view = (await hostAct(c, id, { type: 'rename_session', name: "Sam's house party" })).json.view;
    expect(view.origins.creator?.ip).toBe(CONSOLE_IP);
    // Only the host's join is kept: a guest's address is not.
    expect(view.origins.hosts).toHaveLength(1);
    expect(view.origins.hosts[0]).toMatchObject({ playerName: 'Sam', ip: PHONE_IP, device: 'iPhone · Safari' });

    // The host rejoining from the same phone does not add a second line.
    expect((await enterAs(code, 'Sam', 'dev-sam', PHONE_IP, opened.hostPin!)).status).toBe(200);
    const again = (await hostAct(c, id, { type: 'rename_session', name: "Sam's house party" })).json.view;
    expect(again.origins.hosts).toHaveLength(1);

    const secrets = [CONSOLE_IP, PHONE_IP, 'origins', 'createdFrom'];
    const hostToken = (host.json as { token: string }).token;
    const guestToken = (guest.json as { token: string }).token;
    for (const [token, device] of [[hostToken, 'dev-sam'], [guestToken, 'dev-ann']] as const) {
      const phone = await playView.GET(req('/api/play/view', { headers: { 'x-player-token': token, 'x-device-id': device } }));
      expect(phone.status).toBe(200);
      const text = await phone.text();
      for (const x of secrets) expect(text).not.toContain(x);
    }
    const screenToken = opened.session.screenPath.split('/').pop()!;
    const screen = await screenRoute.GET(req(`/api/screen/${screenToken}`), params({ screenToken }));
    expect(screen.status).toBe(200);
    const screenText = await screen.text();
    for (const x of secrets) expect(screenText).not.toContain(x);

    const csv = await csvRoute.GET(req(`/api/host/sessions/${id}/results.csv`, { headers: { cookie: c } }), params({ id }));
    const csvText = await csv.text();
    for (const x of [CONSOLE_IP, PHONE_IP]) expect(csvText).not.toContain(x);
  });

  it('takes the rough location only from the platform, never from a client header', () => {
    const headers = { 'x-real-ip': PHONE_IP, 'user-agent': IPHONE_UA, 'x-vercel-ip-city': 'S%C3%A3o%20Paulo', 'x-vercel-ip-country': 'BR', 'x-vercel-ip-country-region': 'SP' };
    delete process.env.VERCEL;
    expect(requestOrigin(req('/x', { headers }), 5)).toEqual({ at: 5, ip: PHONE_IP, device: 'iPhone · Safari', city: null, region: null, country: null });
    process.env.VERCEL = '1';
    expect(requestOrigin(req('/x', { headers }), 5)).toMatchObject({ city: 'São Paulo', region: 'SP', country: 'BR' });
  });

  it('keeps only the newest host records', async () => {
    const c = await cookie();
    const created = await body<{ sessionId: string }>(
      await sessions.POST(req('/api/host/sessions', { body: { name: 'Long party', mode: 'house' }, headers: consoleHeaders(c) })),
    );
    let state = (await getStore().getSession(created.json.sessionId))!.state;
    for (let i = 0; i < MAX_HOST_ORIGINS + 5; i++) {
      state = withHostOrigin(state, { at: i, ip: `10.0.0.${i}`, device: 'iPhone · Safari', city: null, region: null, country: null }, 'p_none');
    }
    expect(state.origins!.hosts).toHaveLength(MAX_HOST_ORIGINS);
    expect(state.origins!.hosts[0].ip).toBe('10.0.0.5');
    expect(state.origins!.creator?.ip).toBe(CONSOLE_IP);
  });
});

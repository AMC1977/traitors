import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { GameState, HostAction, HostView, PlayerView, ScreenView } from '@/lib/types';
import * as login from '@/app/api/host/login/route';
import * as sessions from '@/app/api/host/sessions/route';
import * as sessionById from '@/app/api/host/sessions/[id]/route';
import * as hostActionRoute from '@/app/api/host/sessions/[id]/action/route';
import * as consoleReplay from '@/app/api/host/sessions/[id]/replay/route';
import * as phoneReplay from '@/app/api/play/replay/route';
import * as playHost from '@/app/api/play/host/route';
import * as playView from '@/app/api/play/view/route';
import * as claim from '@/app/api/play/claim/route';
import * as enter from '@/app/api/join/[code]/enter/route';
import * as screen from '@/app/api/screen/[screenToken]/route';
import { applyHostAction } from '@/lib/engine';
import { makeCtx } from '@/lib/server/session';
import { getStore } from '@/lib/store';
import { resetJoinLimits } from '@/lib/server/joinLimit';
import { resetLoginLimits } from '@/lib/server/loginLimit';

const saved = { dir: process.env.TRAITORS_DATA_DIR, pass: process.env.HOST_PASSCODE };
let dir = '';
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'traitors-replay-'));
  process.env.TRAITORS_DATA_DIR = dir;
  process.env.HOST_PASSCODE = 'correct-horse';
});
afterAll(() => {
  process.env.TRAITORS_DATA_DIR = saved.dir;
  process.env.HOST_PASSCODE = saved.pass;
  rmSync(dir, { recursive: true, force: true });
});
afterEach(() => {
  resetLoginLimits();
  resetJoinLimits();
});

const params = <T,>(p: T) => ({ params: Promise.resolve(p) });
const req = (url: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${url}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...headers, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const read = async <T,>(r: Response) => ({ status: r.status, json: (await r.json()) as T });
const phone = (token: string, device: string) => ({ 'x-player-token': token, 'x-device-id': device });

/** A house party played to the end over HTTP. */
async function finishedParty() {
  const c = (await login.POST(req('/l', { passcode: 'correct-horse' }))).headers.get('set-cookie')!.split(';')[0];
  const { json } = await read<{ sessionId: string }>(await sessions.POST(req('/s', { name: "Sam's house party", mode: 'house' }, { cookie: c })));
  const id = json.sessionId;
  const act = async (sid: string, action: HostAction) =>
    read<{ view: HostView }>(await hostActionRoute.POST(req('/a', { action }, { cookie: c }), params({ id: sid })));
  const { view } = (await act(id, { type: 'open_lobby' })).json;
  const code = view.session.joinCode;
  const tokens: Record<string, string> = {};
  for (const n of ['Sam', 'Ann', 'Ben', 'Cat', 'Dan', 'Eve', 'Fay']) {
    const r = await read<{ token: string }>(await enter.POST(req('/e', { name: n, deviceId: `d-${n}`, ...(n === 'Sam' ? { hostPin: view.hostPin } : {}) }), params({ code })));
    tokens[n] = r.json.token;
  }
  await act(id, { type: 'start' });
  // Straight to the end with the engine (stepping over HTTP waits for late taps each time).
  const store = getStore();
  const row = (await store.getSession(id))!;
  let g = row.state;
  let now = Date.now();
  for (let i = 0; i < 400 && g.status !== 'ended'; i++) {
    const r = applyHostAction(g, { type: 'next' }, makeCtx((now += 1), 'host'));
    if (!r.ok) throw new Error(r.message);
    g = r.state;
  }
  const meta = (await store.getSessionMeta(id))!;
  expect(await store.casSession(id, row.version, g, meta.inputsRev)).not.toBeNull();
  const state = (await getStore().getSession(id))!.state;
  expect(state.status).toBe('ended');
  return { c, id, tokens, state };
}
const replayPhone = async (token: string, device: string) => read<{ path?: string; error?: string }>(await phoneReplay.POST(req('/r', {}, phone(token, device))));
const replayConsole = async (c: string, id: string) => read<{ sessionId?: string; error?: string }>(await consoleReplay.POST(req('/r', {}, c ? { cookie: c } : {}), params({ id })));
const view = async (token: string, device: string) => (await read<PlayerView>(await playView.GET(req('/api/play/view', undefined, phone(token, device))))).json;

describe('replay over HTTP', () => {
  it('house: the host replays from their phone, everyone follows, and the new game starts with fresh questions', async () => {
    const { c, id, tokens, state } = await finishedParty();
    expect((await replayPhone(tokens.Ann, 'd-Ann')).status).toBe(403);
    expect((await replayPhone(tokens.Sam, 'someone-else')).status).toBe(403);
    expect((await replayConsole('', id)).status).toBe(401);

    const sam = await replayPhone(tokens.Sam, 'd-Sam');
    expect(sam.status).toBe(200);
    // A second tap, and the console, lead to the same new game.
    expect((await replayPhone(tokens.Sam, 'd-Sam')).json.path).toBe(sam.json.path);
    const newId = (await replayConsole(c, id)).json.sessionId!;
    expect(newId).not.toBe(id);
    expect(await getStore().listSessions()).toHaveLength(2);

    const next: Record<string, string> = {};
    for (const n of Object.keys(tokens)) {
      next[n] = (await view(tokens[n], `d-${n}`)).replay!.path!.replace('/play/', '');
      const r = await read<{ view: PlayerView }>(await claim.POST(req('/c', { deviceId: `d-${n}` }, phone(next[n], `d-${n}`))));
      expect(r.json.view.screen.type).toBe('lobby');
      expect(r.json.view.me.name).toBe(n);
    }
    const oldScreen = (await read<ScreenView>(await screen.GET(req('/x'), params({ screenToken: state.screenToken })))).json;
    const newScreen = (await read<ScreenView>(await screen.GET(req('/x'), params({ screenToken: oldScreen.nextScreenToken! })))).json;
    expect(newScreen.stage.type).toBe('lobby');

    const started = await read<{ view: PlayerView }>(await playHost.POST(req('/h', { action: { type: 'start' } }, phone(next.Sam, 'd-Sam'))));
    expect(started.json.view.phase).toBe('ROLES');
    const fresh = (await getStore().getSession(newId))!.state;
    const played = new Set(state.playQuestions!.map((q) => q.questionId));
    expect(fresh.playQuestions!.some((q) => played.has(q.questionId))).toBe(false);
    expect(fresh.players.filter((p) => p.role === 'traitor')).toHaveLength(2);
    // The finished game keeps its results.
    const old = (await getStore().getSession(id))!.state;
    expect(old.finalResults).toEqual(state.finalResults);
    expect((await replayConsole(c, newId)).status).toBe(409);

    // Deleting the new game lets the host set up another.
    await sessionById.DELETE(new Request('http://localhost/x', { method: 'DELETE', headers: { cookie: c } }), params({ id: newId }));
    const third = (await replayConsole(c, id)).json.sessionId!;
    expect(third).not.toBe(newId);
  }, 60_000);

  it('two replays at the same moment make one game', async () => {
    const { c, id, tokens } = await finishedParty();
    const before = (await getStore().listSessions()).length;
    const [a, b] = await Promise.all([replayConsole(c, id), replayPhone(tokens.Sam, 'd-Sam')]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await getStore().listSessions()).toHaveLength(before + 1);
    const s: GameState = (await getStore().getSession(a.json.sessionId!))!.state;
    expect(b.json.path).toBe(`/play/${s.players.find((p) => p.name === 'Sam')!.token}`);
  }, 60_000);
});

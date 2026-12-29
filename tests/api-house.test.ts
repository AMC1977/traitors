import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AuthorSaveResponse, AuthorSetResponse, HostAction, HostView, HouseEnterResponse, JoinInfoResponse, PlayerView } from '@/lib/types';

import * as login from '@/app/api/host/login/route';
import * as sessions from '@/app/api/host/sessions/route';
import * as sessionById from '@/app/api/host/sessions/[id]/route';
import * as csvRoute from '@/app/api/host/sessions/[id]/results.csv/route';
import * as hostActionRoute from '@/app/api/host/sessions/[id]/action/route';
import * as qsetById from '@/app/api/host/question-sets/[id]/route';
import * as qsets from '@/app/api/host/question-sets/route';
import * as join from '@/app/api/join/[code]/route';
import * as enter from '@/app/api/join/[code]/enter/route';
import * as playHost from '@/app/api/play/host/route';
import * as playView from '@/app/api/play/view/route';
import * as authorSets from '@/app/api/author/sets/route';
import * as authorSet from '@/app/api/author/sets/[code]/route';
import * as rules from '@/app/api/rules/route';
import * as rulesByCode from '@/app/api/rules/[code]/route';
import { getStore } from '@/lib/store';
import { loginLimitConfig, resetLoginLimits } from '@/lib/server/loginLimit';
import { joinPerIp, resetJoinLimits } from '@/lib/server/joinLimit';

const BASE = 'http://localhost';
const PASS = 'correct-horse';
let dataDir = '';
const saved = { dir: process.env.TRAITORS_DATA_DIR, pass: process.env.HOST_PASSCODE };

beforeAll(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'traitors-house-'));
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
async function hostAct(c: string, id: string, action: HostAction) {
  return body<{ view: HostView; error?: string; message?: string }>(
    await hostActionRoute.POST(req(`/api/host/sessions/${id}/action`, { body: { action }, headers: { cookie: c } }), params({ id })),
  );
}
async function enterAs(code: string, name: string, deviceId: string, hostPin?: string) {
  return body<HouseEnterResponse & { error?: string }>(
    await enter.POST(req(`/api/join/${code}/enter`, { body: { name, deviceId, ...(hostPin ? { hostPin } : {}) } }), params({ code })),
  );
}
async function hostPhone(token: string, device: string, action: HostAction, step: { expectSeq?: number; expectBeat?: number } = {}) {
  return body<{ view: PlayerView; error?: string; message?: string }>(
    await playHost.POST(req('/api/play/host', { body: { action, ...step }, headers: { 'x-player-token': token, 'x-device-id': device } })),
  );
}
const QUESTION = (i: number) => ({
  text: `Sealed question number ${i + 1}?`,
  options: [`One ${i}`, `Two ${i}`, `Three ${i}`, `Four ${i}`],
  correctIndex: i % 4,
  tag: i % 4 === 0 ? 'knowable' : 'unknowable',
  funFact: null,
});

async function newHouse(c: string, name = "Sam's house party"): Promise<{ id: string; code: string; pin: string }> {
  const created = await body<{ sessionId: string }>(await sessions.POST(req('/api/host/sessions', { body: { name, mode: 'house' }, headers: { cookie: c } })));
  expect(created.status).toBe(200);
  const id = created.json.sessionId;
  const opened = await hostAct(c, id, { type: 'open_lobby' });
  expect(opened.status).toBe(200);
  const pin = opened.json.view.hostPin!;
  expect(pin).toMatch(/^[0-9]{4}$/);
  return { id, code: opened.json.view.session.joinCode, pin };
}

describe('house party over HTTP', () => {
  it('runs from creation to the first eyes down with the host on a phone, and keeps the console redacted', async () => {
    const c = await cookie();
    const { id, code, pin } = await newHouse(c);

    const info = await body<JoinInfoResponse>(await join.GET(req(`/api/join/${code}`), params({ code })));
    expect(info.json.mode).toBe('house');
    expect(info.json.partyName).toBe("Sam's house party");
    expect(info.json.hasHost).toBe(false);

    const wrong = pin === '0000' ? '1111' : '0000';
    expect((await enterAs(code, 'Sam', 'dev-sam', wrong)).status).toBe(401);
    // The console passcode is not the party PIN.
    expect((await enterAs(code, 'Sam', 'dev-sam', PASS)).status).toBe(401);
    const hostEntry = await enterAs(code, 'Sam', 'dev-sam', pin);
    expect(hostEntry.status).toBe(200);
    const hostToken = (hostEntry.json as { token: string }).token;
    const tokens: Record<string, string> = {};
    for (const n of ['Ann', 'Ben', 'Cat', 'Dan', 'Eve', 'Fay']) {
      const r = await enterAs(code, n, `dev-${n}`);
      expect(r.status).toBe(200);
      tokens[n] = (r.json as { token: string }).token;
    }
    // A claimed name from another phone needs approval.
    const again = await enterAs(code, 'Ann', 'dev-intruder');
    expect(again.json).toMatchObject({ needsApproval: true });

    // A non-host cannot use the host controls.
    expect((await hostPhone(tokens.Ann, 'dev-Ann', { type: 'start' })).status).toBe(403);

    const view = await playView.GET(req('/api/play/view', { headers: { 'x-player-token': hostToken, 'x-device-id': 'dev-sam' } }));
    const pv = (await body<PlayerView>(view)).json;
    expect(pv.mode).toBe('house');
    expect(pv.house?.partyName).toBe("Sam's house party");
    expect(pv.hostPanel?.canStart).toBe(true);
    expect((await body<PlayerView>(await playView.GET(req('/api/play/view', { headers: { 'x-player-token': tokens.Ann, 'x-device-id': 'dev-Ann' } })))).json.hostPanel).toBeNull();

    const started = await hostPhone(hostToken, 'dev-sam', { type: 'start' });
    expect(started.status).toBe(200);
    expect(started.json.view.phase).toBe('ROLES');
    expect(started.json.view.hostPanel?.canPause).toBe(true);
    expect((await hostPhone(hostToken, 'dev-sam', { type: 'pause' })).status).toBe(200);
    expect((await hostPhone(hostToken, 'dev-sam', { type: 'resume' })).status).toBe(200);
    expect((await hostPhone(hostToken, 'dev-sam', { type: 'add_time', seconds: 15 })).status).toBe(200);
    expect((await hostPhone(hostToken, 'dev-sam', { type: 'end_now' })).json.view.phase).toBe('EYES_DOWN');
    // The host cannot do console-only things from the phone.
    expect((await hostPhone(hostToken, 'dev-sam', { type: 'update_settings', patch: { potTarget: 100 } } as unknown as HostAction)).status).toBe(403);

    const hv = (await body<HostView>(await sessionById.GET(req(`/api/host/sessions/${id}`, { headers: { cookie: c } }), params({ id })))).json;
    expect(hv.redacted).toBe(true);
    expect(hv.players.every((p) => p.role === null)).toBe(true);
    expect(hv.playQuestions).toBeNull();
    expect((await csvRoute.GET(req(`/api/host/sessions/${id}/results.csv`, { headers: { cookie: c } }), params({ id }))).status).toBe(409);

    const rulesRes = (await body<{ sessionName: string; mode: string; rules: { sections: { items: string[] }[] } }>(await rulesByCode.GET(req(`/api/rules/${code}`), params({ code })))).json;
    expect(rulesRes.mode).toBe('house');
    expect(rulesRes.sessionName).toBe("Sam's house party");
    expect(JSON.stringify(rulesRes.rules)).toContain('550');
    const generic = (await body<{ mode?: string }>(await rules.GET(req('/api/rules?mode=house')))).json;
    expect(generic.mode).toBe('house');
  });

  it("a late tap on the host's phone does nothing: it never skips the step that has just begun", async () => {
    const c = await cookie();
    const { id, code, pin } = await newHouse(c);
    const token = ((await enterAs(code, 'Sam', 'dev-sam', pin)).json as { token: string }).token;
    for (const n of ['Ann', 'Ben', 'Cat', 'Dan']) await enterAs(code, n, `dev-${n}`);
    const started = await hostPhone(token, 'dev-sam', { type: 'start' });
    expect(started.json.view.hostPanel!.phase).toBe('ROLES');
    const seen = started.json.view.hostPanel!;
    // Two taps aimed at ROLES: the first moves on, the second arrives too late.
    const first = await hostPhone(token, 'dev-sam', { type: 'next' }, { expectSeq: seen.seq! });
    expect(first.json.view.hostPanel!.phase).toBe('EYES_DOWN');
    const late = await hostPhone(token, 'dev-sam', { type: 'next' }, { expectSeq: seen.seq! });
    expect(late.status).toBe(200);
    expect(late.json.view.hostPanel!.phase).toBe('EYES_DOWN');
    // Extra time: 20 s on the step showing, twice if tapped twice, and none on a step it was not meant for.
    const eyes = late.json.view.hostPanel!.seq!;
    const end = late.json.view.timer!.endsAt!;
    await hostPhone(token, 'dev-sam', { type: 'add_time', seconds: 20 }, { expectSeq: eyes });
    const more = await hostPhone(token, 'dev-sam', { type: 'add_time', seconds: 20 }, { expectSeq: eyes });
    expect(more.json.view.timer!.endsAt! - end).toBe(40_000);
    const missed = await hostPhone(token, 'dev-sam', { type: 'add_time', seconds: 20 }, { expectSeq: seen.seq! });
    expect(missed.json.view.timer!.endsAt! - end).toBe(40_000);
    // A tap on what is showing now still works.
    const now = await hostPhone(token, 'dev-sam', { type: 'next' }, { expectSeq: late.json.view.hostPanel!.seq! });
    expect(now.json.view.hostPanel!.phase).toBe('QUESTION_DISCUSS');
    expect(id).toBeTruthy();
  });

  it('a blind draw is remembered so the next party gets different questions', async () => {
    const c = await cookie();
    const ids: string[][] = [];
    for (const party of ['Party one', 'Party two']) {
      const { id, code, pin } = await newHouse(c, party);
      const hostToken = ((await enterAs(code, 'Host', 'dev-h', pin)).json as { token: string }).token;
      for (const n of ['A1', 'B2', 'C3', 'D4']) await enterAs(code, n, `dev-${party}-${n}`);
      expect((await hostPhone(hostToken, 'dev-h', { type: 'start' })).status).toBe(200);
      const stored = await getStore().getSession(id);
      ids.push(stored!.state.playQuestions!.map((q) => q.questionId));
    }
    expect(ids[0]).toHaveLength(11);
    expect(ids[1].some((x) => ids[0].includes(x))).toBe(false);
  });

  it('a sealed set is written on the author page, loaded by code, and never readable through the console', async () => {
    const created = await body<AuthorSaveResponse>(await authorSets.POST(req('/api/author/sets', { body: { name: 'Granny’s set', questions: [QUESTION(0)] } })));
    expect(created.status).toBe(200);
    const { code, editKey } = created.json;
    expect(code).toMatch(/^[A-Z]{6}$/);
    expect(created.json.problems.length).toBeGreaterThan(0);
    // No answer picked yet: a problem, and it reads back as null rather than A.
    const draft = await body<AuthorSaveResponse>(
      await authorSets.POST(req('/api/author/sets', { body: { name: 'Draft', questions: Array.from({ length: 11 }, (_, i) => ({ ...QUESTION(i), correctIndex: i === 3 ? null : QUESTION(i).correctIndex })) } })),
    );
    expect(draft.json.problems).toEqual(['Question 4: The correct answer has not been picked.']);
    const draftBack = await body<AuthorSetResponse>(await authorSet.GET(req(`/api/author/sets/${draft.json.code}?key=${draft.json.editKey}`), params({ code: draft.json.code })));
    expect(draftBack.json.questions[3].correctIndex).toBeNull();

    // Author edits need the key.
    expect((await authorSet.GET(req(`/api/author/sets/${code}?key=nope`), params({ code }))).status).toBe(404);
    const put = await body<AuthorSaveResponse>(
      await authorSet.PUT(
        req(`/api/author/sets/${code}?key=${editKey}`, { method: 'PUT', body: { name: 'Granny’s set', questions: Array.from({ length: 11 }, (_, i) => QUESTION(i)) } }),
        params({ code }),
      ),
    );
    expect(put.json.problems).toEqual([]);
    const got = await body<AuthorSetResponse>(await authorSet.GET(req(`/api/author/sets/${code}?key=${editKey}`), params({ code })));
    expect(got.json.questions).toHaveLength(11);

    const c = await cookie();
    // Not listed and not readable through the console's question-set API.
    const list = await body<{ sets: { id: string }[] }>(await qsets.GET(req('/api/host/question-sets', { headers: { cookie: c } })));
    expect(list.json.sets.some((s) => s.id.startsWith('sealed_'))).toBe(false);
    expect((await qsetById.GET(req(`/api/host/question-sets/sealed_${code}`, { headers: { cookie: c } }), params({ id: `sealed_${code}` }))).status).toBe(404);

    const { id, code: joinCode, pin } = await newHouse(c, 'Sealed party');
    const loaded = await hostAct(c, id, { type: 'set_house_source', kind: 'sealed', code: code.toLowerCase() });
    expect(loaded.status).toBe(200);
    expect(loaded.json.view.houseSource?.sealed).toMatchObject({ code, name: 'Granny’s set', count: 11, problems: [] });
    expect(loaded.text).not.toContain('Sealed question number');
    expect((await hostAct(c, id, { type: 'set_house_source', kind: 'sealed', code: 'ZZZZZZ' })).status).toBe(404);

    const hostToken = ((await enterAs(joinCode, 'Host', 'dev-h2', pin)).json as { token: string }).token;
    for (const n of ['A1', 'B2', 'C3', 'D4']) await enterAs(joinCode, n, `dev-s-${n}`);
    const started = await hostPhone(hostToken, 'dev-h2', { type: 'start' });
    expect(started.status).toBe(200);
    expect(started.text).not.toContain('Sealed question number');
    const stored = await getStore().getSession(id);
    expect(stored!.state.playQuestions!.map((q) => q.text)).toEqual(Array.from({ length: 11 }, (_, i) => QUESTION(i).text));
    const hv = await body<HostView>(await sessionById.GET(req(`/api/host/sessions/${id}`, { headers: { cookie: c } }), params({ id })));
    expect(hv.text).not.toContain('Sealed question number');
  });

  it('creates a house rehearsal with 5 to 8 bots', async () => {
    const c = await cookie();
    const bad = await sessions.POST(req('/api/host/sessions', { body: { name: 'x', mode: 'house', rehearsal: { players: 9 } }, headers: { cookie: c } }));
    expect(bad.status).toBe(422);
    const ok = await body<{ sessionId: string }>(
      await sessions.POST(req('/api/host/sessions', { body: { name: 'x', mode: 'house', rehearsal: { players: 7 } }, headers: { cookie: c } })),
    );
    const hv = (await body<HostView>(await sessionById.GET(req(`/api/host/sessions/${ok.json.sessionId}`, { headers: { cookie: c } }), params({ id: ok.json.sessionId })))).json;
    expect(hv.mode).toBe('house');
    expect(hv.session.isRehearsal).toBe(true);
    expect(hv.players).toHaveLength(7);
    expect(hv.players.filter((p) => p.isHost)).toHaveLength(1);
    expect(hv.houseSource?.kind).toBe('demo');
  });

  it('a new party PIN replaces the old one, and 20 wrong guesses lock the PIN until it is changed', async () => {
    const c = await cookie();
    const { id, code, pin } = await newHouse(c, 'PIN party');
    const changed = await hostAct(c, id, { type: 'set_host_pin' });
    if (changed.json.view.hostPin !== pin) expect((await enterAs(code, 'Host', 'dev-p', pin)).status).toBe(401);
    expect((await hostAct(c, id, { type: 'set_host_pin', pin: '12a4' })).status).toBe(422);
    await hostAct(c, id, { type: 'set_host_pin', pin: '4321' });
    for (let i = 0; i < 20; i++) {
      joinPerIp.reset(); // only the per-network join cap, not the PIN counter
      expect((await enterAs(code, 'Host', `dev-guess-${i}`, '1234')).status).toBe(401);
    }
    joinPerIp.reset();
    // Locked: even the right PIN waits.
    expect((await enterAs(code, 'Host', 'dev-real', '4321')).status).toBe(429);
    // A new PIN on the console starts afresh.
    await hostAct(c, id, { type: 'set_host_pin', pin: '5678' });
    joinPerIp.reset();
    expect((await enterAs(code, 'Host', 'dev-real', '5678')).status).toBe(200);
    const hv = (await body<HostView>(await sessionById.GET(req(`/api/host/sessions/${id}`, { headers: { cookie: c } }), params({ id })))).json;
    expect(hv.players.find((p) => p.isHost)?.name).toBe('Host');
  });
});

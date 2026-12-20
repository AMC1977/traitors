import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { HostAction, HostView } from '@/lib/types';

import * as login from '@/app/api/host/login/route';
import * as sessions from '@/app/api/host/sessions/route';
import * as hostActionRoute from '@/app/api/host/sessions/[id]/action/route';
import { getStore } from '@/lib/store';
import { loginLimitConfig } from '@/lib/server/loginLimit';

const BASE = 'http://localhost';
const PASS = 'correct-horse';
const NAMES = ['Alice', 'Bob', 'Cara', 'Dev', 'Ema', 'Finn', 'Gus', 'Hana'];
let dataDir = '';
const saved = { dir: process.env.TRAITORS_DATA_DIR, pass: process.env.HOST_PASSCODE };

beforeAll(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'traitors-usage-'));
  process.env.TRAITORS_DATA_DIR = dataDir;
  process.env.HOST_PASSCODE = PASS;
  loginLimitConfig.delayMs = 0;
});
afterAll(() => {
  process.env.TRAITORS_DATA_DIR = saved.dir;
  process.env.HOST_PASSCODE = saved.pass;
  rmSync(dataDir, { recursive: true, force: true });
});

const params = <T,>(p: T) => ({ params: Promise.resolve(p) });
function req(url: string, body: unknown, cookie?: string): Request {
  return new Request(BASE + url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
}
async function act(cookie: string, id: string, action: HostAction): Promise<HostView> {
  const res = await hostActionRoute.POST(req(`/api/host/sessions/${id}/action`, { action }, cookie), params({ id }));
  const text = await res.text();
  expect(res.status, text).toBe(200);
  return (JSON.parse(text) as { view: HostView }).view;
}
async function newParty(cookie: string, name: string): Promise<string> {
  const res = await sessions.POST(req('/api/host/sessions', { name, questionSetId: 'starter' }, cookie));
  const id = ((await res.json()) as { sessionId: string }).sessionId;
  await act(cookie, id, { type: 'set_roster', names: NAMES });
  return id;
}
const slotsOf = (v: HostView): string[] => v.slots.filter((x): x is string => x != null);

describe('team parties remember the questions they played', () => {
  it('a second party on the same console is filled with eleven different questions', async () => {
    const res = await login.POST(req('/api/host/login', { passcode: PASS }));
    const cookie = res.headers.get('set-cookie')!.split(';')[0];

    const a = await newParty(cookie, 'First game');
    const filledA = slotsOf(await act(cookie, a, { type: 'auto_fill_slots' }));
    expect(filledA).toHaveLength(11);
    // Nothing is remembered until the questions are locked in.
    expect(Object.keys(await getStore().getQuestionUsage())).toHaveLength(0);
    await act(cookie, a, { type: 'publish' });
    const usage = await getStore().getQuestionUsage();
    expect(Object.keys(usage).sort()).toEqual([...filledA].sort());

    const b = await newParty(cookie, 'Second game');
    const filledB = slotsOf(await act(cookie, b, { type: 'auto_fill_slots' }));
    expect(filledB).toHaveLength(11);
    for (const id of filledB) expect(filledA, id).not.toContain(id);

    // "Pick a fresh set" swaps all eleven, still avoiding the first game's questions.
    const again = slotsOf(await act(cookie, b, { type: 'auto_fill_slots', fresh: true }));
    expect(again).toHaveLength(11);
    for (const id of again) expect(filledA, id).not.toContain(id);
  });
});

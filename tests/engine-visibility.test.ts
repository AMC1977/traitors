import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GameState, OptionIndex, PlayerView } from '@/lib/types';
import { playerView, sayThis, screenView, tick } from '@/lib/engine';
import { mulberry32 } from '@/lib/engine/rng';
import { host, makeCtx, publishedSession, rehearsal, T0 } from './engine-helpers';

type Twin = { rotate: boolean; swap: boolean; permute: boolean };

function strip(s: GameState): GameState {
  return { ...s, undo: null, log: [] };
}

function rotateGroup<T>(items: T[], get: (t: T) => unknown, set: (t: T, v: unknown) => void): void {
  if (items.length < 2) return;
  const vals = items.map(get);
  items.forEach((it, i) => set(it, vals[(i + 1) % vals.length]));
}

/** A state that differs from `base` only in data hidden from `viewerId` (null = the big screen). */
function twin(base: GameState, viewerId: string | null, opts: Twin): GameState {
  const s: GameState = structuredClone(base);
  const revealedQ = (i: number) => s.status === 'ended' || s.questionResults.some((r) => r.questionIndex === i);
  if (opts.rotate) {
    for (const pq of s.playQuestions ?? []) {
      if (revealedQ(pq.index)) continue;
      pq.correctIndex = ((pq.correctIndex + 1) % 4) as OptionIndex;
      for (const a of s.answers) if (a.questionIndex === pq.index) a.correct = a.option === pq.correctIndex;
    }
  }
  if (opts.swap) {
    const hidden = s.players.filter((p) => p.id !== viewerId && p.roleRevealedAt == null && p.role != null);
    const t = hidden.find((p) => p.role === 'traitor');
    const f = hidden.find((p) => p.role === 'faithful');
    if (t && f) {
      t.role = 'faithful';
      f.role = 'traitor';
    }
  }
  if (opts.permute) {
    const teamOf = (id: string) => s.players.find((p) => p.id === id)!.teamId;
    const groups = new Map<string, typeof s.votes>();
    for (const v of s.votes) {
      if (v.playerId === viewerId) continue;
      const k = `${v.table}:${v.stage}:${teamOf(v.playerId)}`;
      groups.set(k, [...(groups.get(k) ?? []), v]);
    }
    for (const g of groups.values()) rotateGroup(g, (v) => v.target, (v, x) => (v.target = x as string));
    const ag = new Map<string, typeof s.answers>();
    for (const a of s.answers) {
      if (a.playerId === viewerId) continue;
      const k = `${a.questionIndex}:${teamOf(a.playerId)}`;
      ag.set(k, [...(ag.get(k) ?? []), a]);
    }
    for (const g of ag.values()) {
      rotateGroup(g, (a) => [a.option, a.correct], (a, x) => {
        const [o, c] = x as [OptionIndex, boolean];
        a.option = o;
        a.correct = c;
      });
    }
    const dg = new Map<string, typeof s.finalDecisions>();
    for (const d of s.finalDecisions) {
      if (d.playerId === viewerId) continue;
      const k = teamOf(d.playerId);
      dg.set(k, [...(dg.get(k) ?? []), d]);
    }
    for (const g of dg.values()) rotateGroup(g, (d) => d.choice, (d, x) => (d.choice = x as 'end' | 'banish'));
    rotateGroup(
      s.juryPicks.filter((j) => j.juryPlayerId !== viewerId),
      (j) => j.suspectIds,
      (j, x) => (j.suspectIds = x as string[]),
    );
  }
  return s;
}

const json = (v: unknown) => JSON.stringify(v);

function checkStep(s0: GameState, now: number, failures: string[]): void {
  const s = strip(s0);
  const all: Twin = { rotate: true, swap: true, permute: true };
  const tw = twin(s, null, all);
  const sv = screenView(s, now);
  // Answer spreads never appear while the current question is still open.
  if (s.phase?.phase === 'QUESTION_DISCUSS' || s.phase?.phase === 'QUESTION_ANSWER') {
    if (json(sv).includes('spread')) failures.push(`spread on screen before reveal`);
    for (const p of s.players) if (/spread|Spread/.test(json(playerView(s, p.id, now)))) failures.push(`spread on phone before reveal`);
  }
  if (json(sv) !== json(screenView(tw, now))) failures.push(`screen @${s.phase?.phase ?? s.status}`);
  if (json(sayThis(sv)) !== json(sayThis(screenView(tw, now)))) failures.push(`sayThis @${s.phase?.phase}`);
  for (const p of s.players) {
    if (p.status === 'removed' || p.status === 'watcher') continue;
    const juror = p.status === 'banished';
    let opts: Twin;
    if (p.role === 'faithful' || juror) opts = all;
    else {
      const aidOn = s.settings.answerAid || s.status === 'published';
      opts = { rotate: !aidOn, swap: true, permute: true };
    }
    const a = json(playerView(s, p.id, now));
    const b = json(playerView(twin(s, p.id, opts), p.id, now));
    if (a !== b) failures.push(`player ${p.name} (${p.role}, ${p.status}) @${s.phase?.phase ?? s.status}`);
  }
}

function strippedPhone(v: PlayerView): unknown {
  const c = structuredClone(v) as unknown as Record<string, unknown>;
  delete c.me;
  const sc = c.screen as Record<string, unknown>;
  // roleCheck (round cards, MODIFICATIONS 2) is the hold-to-see own role: same shape for everyone.
  for (const k of ['myAnswer', 'myVote', 'myChoice', 'myCorrect', 'role', 'howToWin', 'replacementBriefing', 'confirmed', 'options', 'roleCheck']) delete sc[k];
  if (sc.result && typeof sc.result === 'object') delete (sc.result as Record<string, unknown>).youWereBanished;
  return c;
}

function runAndCheck(seed: number, answerAid: boolean): { failures: string[]; identicalChecks: number } {
  const { state, ctx } = rehearsal(seed);
  let now = T0 + 1000;
  ctx.setNow(now);
  let s = state;
  if (answerAid) s = host(s, { type: 'update_settings', patch: { answerAid: true } }, ctx);
  s = host(s, { type: 'start' }, ctx);
  const rng = mulberry32(seed);
  const failures: string[] = [];
  let identicalChecks = 0;
  let lastRev = -1;
  for (let i = 0; i < 4000 && failures.length < 5; i++) {
    if (s.rev !== lastRev) {
      lastRev = s.rev;
      checkStep(s, now, failures);
      // Traitor and faithful teammate phones are identical in play (answer aid off).
      if (!answerAid && s.status === 'in_game' && s.phase!.phase !== 'FINALE') {
        for (const t of s.players.filter((p) => p.role === 'traitor' && p.status === 'active')) {
          const f = s.players.find((p) => p.teamId === t.teamId && p.role === 'faithful' && p.status === 'active');
          if (!f) continue;
          identicalChecks++;
          const a = json(strippedPhone(playerView(s, t.id, now)));
          const b = json(strippedPhone(playerView(s, f.id, now)));
          if (a !== b) failures.push(`traitor phone differs @${s.phase!.phase}`);
        }
      }
      if (s.status === 'ended') break;
    }
    s = tick(s, (now += 1000), rng);
  }
  if (failures.length === 0) expect(s.status).toBe('ended');
  return { failures, identicalChecks };
}

describe('visibility: hidden-information invariance', () => {
  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}: screen, sayThis and every phone are invariant under hidden changes, every step`, () => {
      const { failures, identicalChecks } = runAndCheck(seed, false);
      expect(failures).toEqual([]);
      expect(identicalChecks).toBeGreaterThan(50);
    });
  }

  it('with the answer aid on, faithful phones and the screen still never change with the answers', () => {
    const { failures } = runAndCheck(4, true);
    expect(failures).toEqual([]);
  });

  it('published briefings: traitors get 11 answers, faithful get none; withdrawn after the lobby opens', () => {
    const ctx = makeCtx(14);
    let s = publishedSession(8, ctx);
    const failures: string[] = [];
    checkStep(s, ctx.now, failures);
    expect(failures).toEqual([]);
    for (const p of s.players) {
      const v = json(playerView(s, p.id, ctx.now));
      if (p.role === 'traitor') expect((v.match(/correctIndex/g) ?? []).length).toBe(11);
      else expect(v).not.toContain('correctIndex');
      expect(json(screenView(s, ctx.now))).not.toContain('correctIndex');
    }
    s = host(s, { type: 'open_lobby' }, ctx);
    for (const p of s.players) {
      const v = json(playerView(s, p.id, ctx.now));
      expect(v).not.toContain('correctIndex');
      expect(v).not.toContain('traitorBriefing');
    }
  });

  it('the answer aid reaches only living traitors and only while the question is up', () => {
    const { state, ctx } = rehearsal(5);
    let s = host(state, { type: 'update_settings', patch: { answerAid: true } }, ctx);
    s = host(s, { type: 'start' }, ctx);
    let now = ctx.now;
    while (s.phase!.phase !== 'QUESTION_DISCUSS') s = tick(s, (now += 1000), mulberry32(1));
    for (const p of s.players) {
      const v = playerView(s, p.id, now).screen;
      expect(v.type).toBe('question');
      if (v.type !== 'question') continue;
      if (p.role === 'traitor') expect(v.aidCorrectIndex).toBe(s.playQuestions![0].correctIndex);
      else expect('aidCorrectIndex' in v).toBe(false);
    }
  });
});

describe('visibility: construction rules', () => {
  const read = (p: string) => readFileSync(path.resolve(__dirname, '..', p), 'utf8');
  it('the screen view never imports the private gateways', () => {
    const src = read('src/lib/engine/views/screen.ts');
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/\bownRole\b|\bbriefingQuestions\b|\baidIndex\b|\beyesDownMarks\b/);
  });
  it('sayThis takes only a ScreenView: no GameState, no player/host/common view imports', () => {
    const src = read('src/lib/engine/coach/sayThis.ts');
    expect(src).not.toMatch(/GameState/);
    expect(src).not.toMatch(/views\/(player|host|common)/);
    const imports = src.split('\n').filter((l) => l.startsWith('import'));
    for (const l of imports) expect(l).toMatch(/from '(@\/lib\/types|\.\/text)'/);
  });
  it('player and screen views never spread state objects', () => {
    for (const f of ['src/lib/engine/views/player.ts', 'src/lib/engine/views/screen.ts']) {
      expect(read(f)).not.toMatch(/\.\.\.\s*(state|s|p|me|t|team|q|pq|a|v|tt|rec|player)\b/);
    }
  });
});

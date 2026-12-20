import { describe, expect, it } from 'vitest';
import type { GameState, OptionIndex, Question } from '@/lib/types';
import { FAMILY_SAFE } from '@/lib/types';
import {
  applyHostAction,
  blindDraw,
  createHouseRehearsal,
  createSession,
  houseEnter,
  hostView,
  playerView,
  sayThis,
  screenView,
  tick,
} from '@/lib/engine';
import { computeHouseResults, drawHouseTraitors } from '@/lib/engine/house';
import { questionKind, yearRuleBroken } from '@/lib/engine/questionKinds';
import { STARTER_QUESTIONS } from '@/lib/questions/starter';
import { DEMO_QUESTIONS } from '@/lib/questions/demo';
import { mulberry32 } from '@/lib/engine/rng';
import { host, makeCtx, play, T0 } from './engine-helpers';

const json = (v: unknown) => JSON.stringify(v);

function houseRehearsal(seed: number, players = 7) {
  const ctx = makeCtx(seed);
  const state = createHouseRehearsal({ players }, ctx);
  return { state, ctx };
}

/** Start a 7-bot house rehearsal and tick until `pred` holds. */
function runUntil(seed: number, pred: (s: GameState) => boolean, players = 7) {
  const { state, ctx } = houseRehearsal(seed, players);
  let s = host(state, { type: 'start' }, ctx);
  let now = T0;
  const rng = mulberry32(seed);
  for (let i = 0; i < 4000 && !pred(s); i++) {
    now += 1000;
    s = tick(s, now, rng);
  }
  ctx.setNow(now);
  return { s, now, ctx, rng };
}

function phase(s: GameState) {
  return s.phase?.phase ?? null;
}

describe('house party: creation and lobby', () => {
  it('a house session has one table, house defaults and a blind draw', () => {
    const ctx = makeCtx(1);
    const s = createSession({ name: "Sam's house party", mode: 'house' }, ctx);
    expect(s.settings.mode).toBe('house');
    expect(s.settings.discussSeconds).toBe(60);
    expect(s.settings.potTarget).toBe(700);
    expect(s.teams).toHaveLength(1);
    expect(s.houseSource?.kind).toBe('blind');
    expect(createSession({ name: '', mode: 'house' }, ctx).name).toBe('House party');
    expect(createSession({ name: 'x'.repeat(60), mode: 'house' }, ctx).name).toHaveLength(40);
  });

  it('refuses teams-only actions and a change of mode', () => {
    const ctx = makeCtx(1);
    const s = createSession({ name: 'House', mode: 'house' }, ctx);
    for (const action of [{ type: 'publish' }, { type: 'shuffle_teams' }, { type: 'auto_fill_slots' }] as const) {
      const r = applyHostAction(s, action, ctx);
      expect(r.ok).toBe(false);
    }
    const r = applyHostAction(s, { type: 'update_settings', patch: { mode: 'teams' } }, ctx);
    expect(r.ok).toBe(false);
  });

  it('players join by name; the host joins with the passcode; a claimed name needs approval', () => {
    const ctx = makeCtx(2);
    let s = createSession({ name: 'House', mode: 'house' }, ctx);
    s = host(s, { type: 'set_roster', names: ['Ann'] }, ctx);
    s = host(s, { type: 'open_lobby' }, ctx);
    const enter = (name: string, deviceId: string, asHost = false) => houseEnter(s, { name, deviceId, asHost }, ctx);

    let o = enter('Sam', 'dev-host', true);
    expect(o.result.ok && o.token).toBeTruthy();
    s = (o.result as { state: GameState }).state;
    expect(s.players.find((p) => p.name === 'Sam')?.isHost).toBe(true);

    // A pre-added name is claimed directly.
    o = enter('ann', 'dev-ann');
    expect(o.token).toBeTruthy();
    s = (o.result as { state: GameState }).state;

    // The same name from another phone needs the host's approval.
    o = enter('Ann', 'dev-other');
    expect(o.needsApproval).toBe(true);

    // The host's name without the passcode is refused; with it, the host moves phones.
    expect(enter('Sam', 'dev-x').result.ok).toBe(false);
    o = enter('anything', 'dev-new-host', true);
    expect(o.token).toBe(s.players.find((p) => p.isHost)!.token);

    for (const n of ['Ben', 'Cat', 'Dan', 'Eve', 'Fay']) {
      o = enter(n, `dev-${n}`);
      s = (o.result as { state: GameState }).state;
    }
    expect(s.players).toHaveLength(7);
    s = (enter('Gil', 'dev-gil').result as { state: GameState }).state;
    const full = enter('Hal', 'dev-hal');
    expect(full.result.ok).toBe(false);
  });

  it('start needs 5 to 8 players and a host, and drops unclaimed names only with force', () => {
    const ctx = makeCtx(3);
    let s = createSession({ name: 'House', mode: 'house' }, ctx);
    s = host(s, { type: 'set_roster', names: ['Ann', 'Ben', 'Cat', 'Dan', 'Eve', 'Fay'] }, ctx);
    s = host(s, { type: 'open_lobby' }, ctx);
    let r = applyHostAction(s, { type: 'start' }, ctx);
    expect(r.ok).toBe(false);
    for (const n of ['Ann', 'Ben', 'Cat', 'Dan']) s = (houseEnter(s, { name: n, deviceId: `d-${n}`, asHost: n === 'Ann' }, ctx).result as { state: GameState }).state;
    // Eve and Fay have not joined.
    r = applyHostAction(s, { type: 'start' }, ctx);
    expect(r.ok === false && r.error).toBe('confirm_required');
    // Dropping them leaves 4: too few.
    r = applyHostAction(s, { type: 'start', force: true }, ctx);
    expect(r.ok).toBe(false);
    s = (houseEnter(s, { name: 'Eve', deviceId: 'd-Eve', asHost: false }, ctx).result as { state: GameState }).state;
    s = host(s, { type: 'start', force: true }, ctx);
    expect(s.players).toHaveLength(5);
    expect(phase(s)).toBe('ROLES');
    expect(s.players.filter((p) => p.role === 'traitor')).toHaveLength(1);
    expect(s.publicTraitorCount).toBe(1);
    expect(s.playQuestions).toHaveLength(11);
  });
});

describe('house party: the draw', () => {
  it('draws 1 traitor for 5 players and 2 for 6 to 8, with the host drawn as often as anyone', () => {
    for (const n of [5, 6, 7, 8]) {
      const { state } = houseRehearsal(1, n);
      const rng = mulberry32(n * 101);
      const counts = new Map<string, number>();
      const runs = 4000;
      for (let i = 0; i < runs; i++) {
        const ids = drawHouseTraitors(state, rng);
        expect(ids).toHaveLength(n === 5 ? 1 : 2);
        expect(new Set(ids).size).toBe(ids.length);
        for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
      }
      const expected = (runs * (n === 5 ? 1 : 2)) / n;
      const hostId = state.players.find((p) => p.isHost)!.id;
      for (const p of state.players) {
        const c = counts.get(p.id) ?? 0;
        expect(Math.abs(c - expected) / expected).toBeLessThan(0.12);
      }
      expect(counts.get(hostId)).toBeGreaterThan(0);
    }
  });
});

describe('house party: blind draw', () => {
  const usage = (qs: Question[], at: number) => Object.fromEntries(qs.map((q) => [q.id, at]));

  it('takes 2 knowable and 9 unknowable family-safe questions, round 3 unknowable, never the demo set', () => {
    const qs = blindDraw(STARTER_QUESTIONS, { familySafeOnly: true, usage: {} }, mulberry32(5));
    expect(qs).toHaveLength(11);
    expect(new Set(qs.map((q) => q.id)).size).toBe(11);
    expect(qs.every((q) => q.themes.includes(FAMILY_SAFE))).toBe(true);
    expect(qs.filter((q) => q.tag === 'knowable')).toHaveLength(2);
    expect(qs.slice(8).every((q) => q.tag === 'unknowable')).toBe(true);
    expect(qs.slice(0, 4).filter((q) => q.tag === 'knowable')).toHaveLength(1);
    expect(qs.slice(4, 8).filter((q) => q.tag === 'knowable')).toHaveLength(1);
    const demo = new Set(DEMO_QUESTIONS.map((q) => q.id));
    expect(qs.some((q) => demo.has(q.id))).toBe(false);
  });

  it('two draws on the same deployment share no questions', () => {
    const first = blindDraw(STARTER_QUESTIONS, { familySafeOnly: true, usage: {} }, mulberry32(1));
    const second = blindDraw(STARTER_QUESTIONS, { familySafeOnly: true, usage: usage(first, T0) }, mulberry32(1));
    const a = new Set(first.map((q) => q.id));
    expect(second.some((q) => a.has(q.id))).toBe(false);
  });

  it('falls back to the least recently used when everything has been used', () => {
    const all = STARTER_QUESTIONS.filter((q) => q.themes.includes(FAMILY_SAFE));
    const u = usage(all, T0 + 10);
    // Oldest: questions that also satisfy the year rule (MODIFICATIONS 5), so the draw can take them all.
    const notYear = (q: Question) => questionKind(q) !== 'year';
    const old = all.filter((q) => q.tag === 'unknowable' && notYear(q)).slice(0, 9).concat(all.filter((q) => q.tag === 'knowable' && notYear(q)).slice(0, 2));
    for (const q of old) u[q.id] = T0;
    const qs = blindDraw(STARTER_QUESTIONS, { familySafeOnly: true, usage: u }, mulberry32(2));
    expect(new Set(qs.map((q) => q.id))).toEqual(new Set(old.map((q) => q.id)));
  });
});

describe('house party: winning', () => {
  function finaleState(pot: number, banishTraitors: boolean, banishFaithful = 0) {
    const { s } = runUntil(9, (x) => phase(x) === 'EYES_DOWN');
    const st = structuredClone(s);
    st.teams[0].pot = { num: pot, den: 1 };
    let fb = banishFaithful;
    for (const p of st.players) {
      if (p.role === 'traitor' && banishTraitors) p.status = 'banished';
      if (p.role === 'faithful' && fb > 0) {
        p.status = 'banished';
        fb--;
      }
    }
    return st;
  }

  it('699 has no winner; 700 with one living traitor gives that traitor 700', () => {
    const short = computeHouseResults(finaleState(699, false), T0);
    expect(short.house!.outcome).toBe('short');
    expect(short.players.every((p) => !p.won && p.display === 0)).toBe(true);

    const st = finaleState(700, false);
    // Leave exactly one living traitor.
    const traitors = st.players.filter((p) => p.role === 'traitor');
    for (const t of traitors.slice(1)) t.status = 'banished';
    const r = computeHouseResults(st, T0);
    expect(r.house!.outcome).toBe('traitors');
    expect(r.house!.winnerIds).toEqual([traitors[0].id]);
    expect(r.players.find((p) => p.playerId === traitors[0].id)!.display).toBe(700);
  });

  it('a just-below fraction does not reach the target', () => {
    const st = finaleState(0, false);
    st.teams[0].pot = { num: 4199, den: 6 }; // 699.83, displays as 700
    expect(computeHouseResults(st, T0).house!.reached).toBe(false);
  });

  it('700 with every traitor banished: all faithful win, including the banished faithful', () => {
    const st = finaleState(700, true, 1);
    const r = computeHouseResults(st, T0);
    expect(r.house!.outcome).toBe('faithful');
    const faithful = st.players.filter((p) => p.role === 'faithful');
    expect(faithful.some((p) => p.status === 'banished')).toBe(true);
    for (const p of faithful) expect(r.players.find((x) => x.playerId === p.id)!.won).toBe(true);
    for (const p of st.players.filter((x) => x.role === 'traitor')) expect(r.players.find((x) => x.playerId === p.id)!.won).toBe(false);
    expect(r.leaderboard).toEqual([]);
  });
});

describe('house party: votes', () => {
  it('with 5 players, one banishment leaves four and no further vote runs', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const { state, ctx } = houseRehearsal(seed, 5);
      let s = host(state, { type: 'start' }, ctx);
      let now = T0;
      const rng = mulberry32(seed);
      const tablesHeld: number[] = [];
      for (let i = 0; i < 4000 && s.status !== 'ended'; i++) {
        now += 1000;
        // Make every living player vote for the same person at table 1 so someone goes.
        if (phase(s) === 'TABLE_VOTE' && s.phase!.table === 1) {
          const living = s.players.filter((p) => p.status === 'active');
          for (const p of living) {
            if (s.votes.some((v) => v.playerId === p.id && v.table === 1)) continue;
            const target = living.find((x) => x.id !== p.id && x.id === (p.id === living[0].id ? living[1].id : living[0].id))!;
            ctx.setNow(now);
            try {
              s = play(s, p.id, { type: 'vote', table: 1, stage: 'main', target: target.id }, ctx);
            } catch {
              /* window closed */
            }
          }
        }
        s = tick(s, now, rng);
        if (phase(s) === 'TABLE_VOTE' && !tablesHeld.includes(s.phase!.table!)) tablesHeld.push(s.phase!.table!);
      }
      expect(s.status).toBe('ended');
      const banished = s.players.filter((p) => p.status === 'banished').length;
      expect(banished).toBe(1);
      expect(tablesHeld).toEqual([1]);
      expect(s.tables.find((t) => t.table === 2)?.teams[0].skipReason).toBe('too_few');
    }
  });
});

describe('house party: eyes down and visibility', () => {
  it('eyes down lists the round for everyone; only living traitors get marks, and none after the phase', () => {
    const { s, now } = runUntil(4, (x) => phase(x) === 'EYES_DOWN');
    for (const p of s.players) {
      const v = playerView(s, p.id, now);
      expect(v.screen.type).toBe('eyesDown');
      const sc = v.screen as Extract<typeof v.screen, { type: 'eyesDown' }>;
      expect(sc.questions).toHaveLength(4);
      if (p.role === 'traitor') expect(sc.marks).toEqual(s.playQuestions!.slice(0, 4).map((q) => q.correctIndex));
      else expect(sc.marks).toBeUndefined();
    }
    const after = tick(s, s.phase!.endsAt! + 1, mulberry32(1));
    expect(phase(after)).toBe('QUESTION_DISCUSS');
    for (const p of after.players) expect(json(playerView(after, p.id, after.phase!.startedAt))).not.toContain('marks');
  });

  it('a banished traitor gets no answers in later eyes downs', () => {
    const { s, now } = runUntil(4, (x) => phase(x) === 'EYES_DOWN' && x.phase!.round === 2);
    const st = structuredClone(s);
    const t = st.players.find((p) => p.role === 'traitor')!;
    t.status = 'banished';
    const v = playerView(st, t.id, now);
    expect(v.screen.type).toBe('eyesDownWait');
    expect(json(v)).not.toContain('marks');
  });

  it('screen, faithful phones and the redacted console never change with hidden data', () => {
    const seed = 6;
    const { state, ctx } = houseRehearsal(seed);
    let s = host(state, { type: 'start' }, ctx);
    s = { ...s, isRehearsal: false };
    const rng = mulberry32(seed);
    let now = T0;
    const failures: string[] = [];
    let checks = 0;
    let lastRev = -1;
    for (let i = 0; i < 4000 && s.status !== 'ended' && failures.length < 5; i++) {
      now += 1000;
      s = tick(s, now, rng);
      if (s.rev === lastRev || s.status === 'ended') continue;
      lastRev = s.rev;
      const base = { ...s, undo: null, log: [] };
      const tw = twin(base);
      checks++;
      if (json(screenView(base, now)) !== json(screenView(tw, now))) failures.push(`screen @${phase(s)}`);
      if (json(sayThis(screenView(base, now))) !== json(sayThis(screenView(tw, now)))) failures.push(`sayThis @${phase(s)}`);
      const hv = (x: GameState) => {
        const v = hostView(x, now);
        return json({ ...v, rev: 0 });
      };
      if (hv(base) !== hv(tw)) failures.push(`console @${phase(s)}`);
      for (const p of base.players) {
        const juror = p.status === 'banished';
        // Faithful viewers in both twins (the swap never involves the viewer's own role).
        const mine = twin(base, p.id).players.find((x) => x.id === p.id)!;
        if ((p.role !== 'faithful' || mine.role !== 'faithful') && !juror) continue;
        if (json(playerView(base, p.id, now)) !== json(playerView(twin(base, p.id), p.id, now))) failures.push(`phone ${p.name}${p.isHost ? ' (host)' : ''} @${phase(s)}`);
      }
    }
    expect(failures).toEqual([]);
    expect(checks).toBeGreaterThan(50);
    expect(s.status).toBe('ended');
  });

  it('the console is redacted in a real house game and opens up at the end', () => {
    const { s, now } = runUntil(3, (x) => phase(x) === 'QUESTION_ANSWER');
    const real = { ...s, isRehearsal: false };
    const v = hostView(real, now);
    expect(v.redacted).toBe(true);
    expect(v.players.every((p) => p.role === null)).toBe(true);
    expect(v.players.every((p) => p.personalPath === null)).toBe(true);
    for (const p of real.players) if (p.token) expect(json(v)).not.toContain(p.token);
    expect(v.playQuestions).toBeNull();
    expect(v.currentQuestion).toBeNull();
    expect(v.answers).toEqual([]);
    expect(v.questionPool).toEqual([]);
    expect(v.live.liveCorrect).toBeNull();
    const text = json(v);
    for (const q of real.playQuestions!) expect(text).not.toContain(q.text);
    // The rehearsal itself is not redacted.
    expect(hostView(s, now).redacted).toBe(false);
  });
});

describe('house party: rehearsal', () => {
  it('7 bots run from one press of start to the end in 28 to 33 minutes, on demo questions only', () => {
    const demo = new Set(DEMO_QUESTIONS.map((q) => q.id));
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const { state, ctx } = houseRehearsal(seed);
      let s = host(state, { type: 'start' }, ctx);
      const rng = mulberry32(seed);
      let now = T0;
      for (let i = 0; i < 4000 && s.status !== 'ended'; i++) {
        now += 1000;
        s = tick(s, now, rng);
      }
      expect(s.status).toBe('ended');
      expect(s.playQuestions!.every((q) => demo.has(q.questionId))).toBe(true);
      const minutes = (s.settings.lobbyBudgetSeconds + (s.endedAt! - s.startedAt!) / 1000) / 60;
      expect(minutes).toBeGreaterThanOrEqual(28);
      expect(minutes).toBeLessThanOrEqual(33);
      // Every role is public at the end.
      expect(s.players.filter((p) => p.status !== 'removed').every((p) => p.roleRevealedAt != null || p.status === 'banished')).toBe(true);
      const ended = screenView(s, now).stage;
      expect(ended.type === 'ended' && ended.house != null).toBe(true);
    }
  }, 30_000);
});

/** A twin of a house state that differs only in data hidden from faithful players, the screen and the console. */
function twin(base: GameState, viewerId: string | null = null): GameState {
  const s: GameState = structuredClone(base);
  const revealed = (i: number) => s.status === 'ended' || s.questionResults.some((r) => r.questionIndex === i);
  for (const pq of s.playQuestions ?? []) {
    if (revealed(pq.index)) continue;
    pq.correctIndex = ((pq.correctIndex + 1) % 4) as OptionIndex;
    for (const a of s.answers) if (a.questionIndex === pq.index) a.correct = a.option === pq.correctIndex;
  }
  const hidden = s.players.filter((p) => p.roleRevealedAt == null && p.role != null && p.status === 'active');
  const t = hidden.find((p) => p.role === 'traitor');
  const f = hidden.find((p) => p.role === 'faithful');
  if (t && f) {
    t.role = 'faithful';
    f.role = 'traitor';
  }
  const rot = <T,>(items: T[], get: (x: T) => unknown, set: (x: T, v: unknown) => void) => {
    if (items.length < 2) return;
    const vals = items.map(get);
    items.forEach((it, i) => set(it, vals[(i + 1) % vals.length]));
  };
  const byKey = <T,>(items: T[], key: (x: T) => string) => {
    const m = new Map<string, T[]>();
    for (const x of items) m.set(key(x), [...(m.get(key(x)) ?? []), x]);
    return [...m.values()];
  };
  const notMine = <T extends { playerId?: string; juryPlayerId?: string }>(xs: T[]) => xs.filter((x) => (x.playerId ?? x.juryPlayerId) !== viewerId);
  for (const g of byKey(notMine(s.votes), (v) => `${v.table}:${v.stage}`)) rot(g, (v) => v.target, (v, x) => (v.target = x as string));
  for (const g of byKey(notMine(s.answers), (a) => String(a.questionIndex))) {
    rot(g, (a) => [a.option, a.correct], (a, x) => {
      const [o, c] = x as [OptionIndex, boolean];
      a.option = o;
      a.correct = c;
    });
  }
  rot(notMine(s.finalDecisions), (d) => d.choice, (d, x) => (d.choice = x as 'end' | 'banish'));
  rot(notMine(s.juryPicks), (j) => j.suspectIds, (j, x) => (j.suspectIds = x as string[]));
  return s;
}

describe('house party: results export', () => {
  it('the CSV covers a finished house game', async () => {
    const { resultsCsv } = await import('@/lib/engine');
    const { s } = runUntil(2, (x) => x.status === 'ended');
    const csv = resultsCsv(s);
    const lines = csv.trim().split('\r\n');
    expect(lines).toHaveLength(1 + s.players.length);
    expect(csv).toContain('Table');
  });
});

describe('house party: rules text', () => {
  it('says "one or two" until the draw, then the real count', async () => {
    const { renderRules, rulesNumbers, defaultRulesFor } = await import('@/lib/rules');
    const { state, ctx } = houseRehearsal(1, 6);
    const text = (s: GameState) => JSON.stringify(renderRules(defaultRulesFor(s), rulesNumbers(s)));
    expect(text(state)).toContain('One or two of you are traitors.');
    expect(text(state)).toContain('700');
    const started = host(state, { type: 'start' }, ctx);
    expect(text(started)).toContain('2 of you are traitors.');
  });
});

describe('house party: a real phone in a rehearsal (iPhone checklist)', () => {
  it('joins as the 8th player next to 7 bots, with quick timings, and the game starts and runs', () => {
    const { state, ctx } = houseRehearsal(3, 7);
    let s = host(state, { type: 'apply_quick_timings' }, ctx);
    const r = houseEnter(s, { name: 'Andrew', deviceId: 'iphone', asHost: false }, ctx);
    expect(r.token).toBeTruthy();
    s = (r.result as { state: GameState }).state;
    s = host(s, { type: 'start' }, ctx);
    expect(s.players.filter((p) => p.status === 'active')).toHaveLength(8);
    const me = s.players.find((p) => p.name === 'Andrew')!;
    expect(me.isBot).toBe(false);
    let now = T0;
    const rng = mulberry32(3);
    for (let i = 0; i < 2000 && s.status !== 'ended'; i++) s = tick(s, (now += 1000), rng);
    expect(s.status).toBe('ended');
    expect((now - T0) / 60000).toBeLessThan(15);
  });
});

describe('rules text for forced draws (MODIFICATIONS 7)', () => {
  it('says every team has one when two teams of four share two traitors, and keeps "might have none" otherwise', async () => {
    const { renderRules, rulesNumbers, defaultRulesFor } = await import('@/lib/rules');
    const { publishedSession, makeCtx: mk } = await import('./engine-helpers');
    const text = (s: GameState) => JSON.stringify(renderRules(defaultRulesFor(s), rulesNumbers(s)));
    const eight = publishedSession(8, mk(1));
    expect(text(eight)).toContain('every team has exactly one');
    expect(text(eight)).not.toContain('might have none');
    // 12 players is forced too (three teams of four, three traitors); 14 is not (5, 5, 4 with three).
    expect(text(publishedSession(12, mk(2)))).toContain('every team has exactly one');
    expect(text(publishedSession(14, mk(2)))).toContain('might have none');
    expect(JSON.stringify(renderRules(defaultRulesFor(null), rulesNumbers(null)))).toContain('might have none');
  });
});

describe('question mix (MODIFICATIONS 5)', () => {
  it('reads question kinds from the wording', () => {
    expect(questionKind({ text: 'In which year was the first Paddington Bear book published?' })).toBe('year');
    expect(questionKind({ text: 'How many moons does Mars have?' })).toBe('number');
    expect(questionKind({ text: 'Roughly how far away is the Moon from the Earth?' })).toBe('number');
    expect(questionKind({ text: 'Which of these is true, botanically speaking?' })).toBe('fact');
    expect(questionKind({ text: 'Who wrote the first Harry Potter book?' })).toBe('person');
  });

  it('auto-fill and blind draws never use more than three year questions or put two in a row', async () => {
    const { createSession, applyHostAction } = await import('@/lib/engine');
    const { STARTER_QUESTIONS: bank } = await import('@/lib/questions/starter');
    for (let seed = 1; seed <= 30; seed++) {
      const ctx = makeCtx(seed);
      // A pool ordered year-first, the worst case for a greedy fill.
      const pool = [...bank].sort((a, b) => Number(questionKind(b) === 'year') - Number(questionKind(a) === 'year'));
      let s = createSession({ name: 'Mix', questions: pool }, ctx);
      const r = applyHostAction(s, { type: 'auto_fill_slots' }, ctx);
      if (!r.ok) throw new Error(r.message);
      s = r.state;
      const byId = new Map(s.questionPool.map((q) => [q.id, q]));
      const slotted = s.slots.map((id) => (id ? byId.get(id)! : null));
      expect(slotted.every(Boolean)).toBe(true);
      expect(yearRuleBroken(slotted)).toBe(false);
      const kinds = new Set(slotted.map((q) => questionKind(q!)));
      expect(kinds.size).toBeGreaterThanOrEqual(3);
      const draw = blindDraw(bank, { familySafeOnly: true, usage: {} }, mulberry32(seed));
      expect(yearRuleBroken(draw)).toBe(false);
    }
  });

  it('auto-fill on an empty pool says so', () => {
    const ctx = makeCtx(1);
    const s = createSession({ name: 'Empty' }, ctx);
    const r = applyHostAction(s, { type: 'auto_fill_slots' }, ctx);
    expect(r.ok === false && r.message).toMatch(/no questions to choose from/);
  });
});

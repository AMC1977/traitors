/* Regression tests from the retest round (tie-break loops, leavers, per-device seq, overlap, rev determinism). */
import { describe, expect, it } from 'vitest';
import type { GameState, OptionIndex, PendingInput } from '@/lib/types';
import {
  applyInputs,
  applyPlayerAction,
  claimDevice,
  createSession,
  publishCheck,
  screenView,
  tick,
  validateInput,
} from '@/lib/engine';
import { norm } from '@/lib/engine/fraction';
import { mulberry32, shuffle } from '@/lib/engine/rng';
import { autoFillSlots, effectiveTeamCount, ensureTeamCount, newPlayer, rebalance } from '@/lib/engine/setup';
import { TIEBREAK_QUESTIONS } from '@/lib/questions/tiebreak';
import { fixtureQuestions, Game, host, makeCtx, rehearsal } from './engine-helpers';

const team = (g: Game, i: number) => g.s.players.filter((p) => p.teamId === g.s.teams[i].id && p.status === 'active').map((p) => p.name);
const beat = (g: Game) => g.s.phase!.finaleBeats?.[g.s.phase!.beatIndex!]?.kind;
const winners = (g: Game) => g.s.finalResults!.leaderboard.filter((e) => e.winner).map((e) => e.label).sort();
const traitorsOf = (g: Game, i: number) => g.s.players.filter((p) => p.teamId === g.s.teams[i].id && p.role === 'traitor').map((p) => p.name);

function craft(n: number, traitorsPerTeam: number[], pots: number[], mode: 'split_steal' | 'number' = 'split_steal', seed = 1): Game {
  const g = Game.start(n, seed);
  g.skipTables = true;
  if (mode === 'number') g.s = { ...g.s, settings: { ...g.s.settings, tieMode: 'number' } };
  g.until((x) => x.phase === 'NEXT_UP' && x.s.phase!.nextUp!.kind === 'finale');
  const s: GameState = structuredClone(g.s);
  s.teams.forEach((t, i) => {
    t.pot = norm(pots[i], 1);
    s.players.filter((p) => p.teamId === t.id).forEach((p, j) => (p.role = j < traitorsPerTeam[i] ? 'traitor' : 'faithful'));
  });
  g.s = s;
  g.next();
  return g;
}

describe('tie-breaks always end', () => {
  it('nobody guesses in chained tie-breaks: no party is revisited, no question reused, the game ends', () => {
    const g = craft(8, [2, 2], [520, 420], 'number');
    const rounds: string[] = [];
    for (let i = 0; i < 200 && g.phase !== 'ENDED'; i++) {
      if (g.phase === 'TIEBREAK_QUESTION' && rounds[rounds.length - 1] !== g.s.tiebreak!.question.id + g.s.phase!.seq) {
        rounds.push(g.s.tiebreak!.question.id + g.s.phase!.seq);
      }
      g.next();
    }
    expect(g.phase).toBe('ENDED');
    expect(rounds.length).toBeLessThanOrEqual(3);
    expect(winners(g)).toEqual([]);
  });

  it('every crafted tie with nobody guessing reaches ENDED within the round limit', () => {
    const configs: [number, number[], number[]][] = [
      [8, [2, 2], [520, 420]],
      [12, [2, 2, 2], [300, 300, 300]],
      [12, [1, 2, 2], [100, 200, 200]],
      [16, [2, 2, 2], [400, 400, 200]],
      [12, [0, 0, 0], [100, 100, 100]],
    ];
    for (const [n, t, p] of configs) {
      for (const mode of ['number', 'split_steal'] as const) {
        const g = craft(n, t, p, mode);
        let rounds = 0;
        for (let i = 0; i < 300 && g.phase !== 'ENDED'; i++) {
          if (g.phase === 'TIEBREAK_QUESTION') rounds++;
          if (g.phase === 'SPLITSTEAL_CHOOSE') for (const pp of g.s.splitSteal!.parties) for (const id of pp.memberIds) g.act(g.name(id), { type: 'split_steal_choice', choice: 'steal' });
          g.next();
        }
        expect(g.phase).toBe('ENDED');
      }
    }
  });
});

describe('leavers at the finale (retest)', () => {
  for (const when of ['before LEADERBOARD', 'after LEADERBOARD'] as const) {
    it(`a tied traitor removed ${when}: their clean team re-enters the tie with its pot`, () => {
      const g = craft(12, [1, 1, 0], [100, 100, 40], 'number');
      const b = traitorsOf(g, 1)[0];
      if (when === 'after LEADERBOARD') g.until((x) => beat(x) === 'LEADERBOARD');
      g.host({ type: 'remove_player', playerId: g.pid(b) });
      g.until((x) => x.phase === 'TIEBREAK_QUESTION' || x.phase === 'ENDED');
      expect(g.s.tiebreak!.parties.map((p) => p.key)).toContain(`team:${g.s.teams[1].id}`);
      expect(g.s.tiebreak!.parties.map((p) => p.key)).not.toContain(`traitor:${g.pid(b)}`);
    });
  }

  it('once the crown pass is shown, removing another party does not change the winner; removing the winner does', () => {
    const g = craft(12, [1, 1, 1], [200, 200, 100], 'number');
    g.until((x) => x.phase === 'TIEBREAK_QUESTION');
    g.next(); // nobody guesses
    g.until((x) => x.phase === 'TIEBREAK_REVEAL' && x.s.phase!.tiebreakBeats![x.s.phase!.beatIndex!].kind === 'WINNER');
    const [a] = traitorsOf(g, 0);
    const [c] = traitorsOf(g, 2);
    expect(winners(g)).toEqual([c]);
    g.host({ type: 'remove_player', playerId: g.pid(a) }); // team 0 is now clean with 200
    expect(winners(g)).toEqual([c]);
    g.host({ type: 'remove_player', playerId: g.pid(c) });
    expect(winners(g)).not.toContain(c);
    g.until((x) => x.phase === 'ENDED');
    expect(g.phase).toBe('ENDED');
  });
});

describe('seq is per device', () => {
  it('a juror on a new phone (counter restarts) can still change picks; an older tap on the same phone is ignored and says so', () => {
    const g = Game.start(8, 9);
    g.toPhase('TABLE_VOTE');
    const [a, b, c, d] = team(g, 0);
    g.vote(b, a);
    g.vote(c, a);
    g.vote(d, a);
    g.until((x) => x.phase === 'NEXT_UP');
    const living = g.s.players.filter((p) => p.status === 'active').map((p) => p.id);
    const pid = g.pid(a);
    const claim = (dev: string) => {
      const r = claimDevice(g.s, pid, dev, g.ctx);
      if (!r.ok) throw new Error('claim');
      g.s = r.state;
    };
    claim('old');
    let r = applyPlayerAction(g.s, pid, 'old', { type: 'jury_picks', suspectIds: [living[0]], seq: 57 }, g.ctx);
    if (!r.ok) throw new Error(r.message);
    g.s = r.state;
    claim('new');
    g.ctx.setNow(g.ctx.now + 5000);
    r = applyPlayerAction(g.s, pid, 'new', { type: 'jury_picks', suspectIds: [living[1]], seq: 1 }, g.ctx);
    if (!r.ok) throw new Error(r.message);
    expect(r.ignored).toBeFalsy();
    g.s = r.state;
    expect(g.s.juryPicks.find((j) => j.juryPlayerId === pid)!.suspectIds).toEqual([living[1]]);
    g.ctx.setNow(g.ctx.now + 1000);
    r = applyPlayerAction(g.s, pid, 'new', { type: 'jury_picks', suspectIds: [living[2]], seq: 0 }, g.ctx);
    expect(r.ok && r.ignored).toBe(true);
    const v = validateInput(g.s, pid, { type: 'jury_picks', suspectIds: [living[2]], seq: 0 }, g.ctx.now, 'new');
    expect(v.ok && v.ignored).toBe(true);
  });
});

describe('tie-break overlap at publish', () => {
  function setupSession() {
    const ctx = makeCtx(3);
    const s = createSession({ name: 'x', questions: fixtureQuestions() }, ctx);
    s.players = ['Ann', 'Ben', 'Cat', 'Dov', 'Eli', 'Flo', 'Guy', 'Hen'].map((n) => newPlayer(ctx.newId('p'), n, ''));
    ensureTeamCount(s, effectiveTeamCount(s), ctx);
    rebalance(s, ctx);
    autoFillSlots(s, ctx);
    return { s, ctx };
  }
  it('a bank question picked first, then a question with its answer slotted: warning, and publish picks another', () => {
    let { s, ctx } = setupSession();
    const tb = TIEBREAK_QUESTIONS[0];
    s = host(s, { type: 'pick_tiebreak_question', questionId: tb.id }, ctx);
    s = host(s, { type: 'upsert_question', question: { text: `In ${tb.answer}, what?`, options: ['a', 'b', 'c', 'd'], correctIndex: 0, tag: 'knowable', themes: [], funFact: null } }, ctx);
    const q = s.questionPool.find((x) => x.text.startsWith(`In ${tb.answer}`))!;
    s = host(s, { type: 'set_slot', slot: 0, questionId: q.id }, ctx);
    expect(publishCheck(s).warnings.join(' ')).toMatch(/tie-break answer/);
    s = host(s, { type: 'publish' }, ctx);
    expect(s.tiebreakQuestion!.answer).not.toBe(tb.answer);
    expect(s.log.some((l) => l.action === 'tiebreak_repicked')).toBe(true);
  });
  it('a custom question that clashes only warns', () => {
    let { s, ctx } = setupSession();
    s = host(s, { type: 'set_tiebreak_question', question: { text: 'How many?', answer: 777 } }, ctx);
    s = host(s, { type: 'upsert_question', question: { text: 'Is it 777?', options: ['a', 'b', 'c', 'd'], correctIndex: 0, tag: 'knowable', themes: [], funFact: null } }, ctx);
    const q = s.questionPool.find((x) => x.text === 'Is it 777?')!;
    s = host(s, { type: 'set_slot', slot: 1, questionId: q.id }, ctx);
    expect(publishCheck(s).ok).toBe(true);
    expect(publishCheck(s).warnings.join(' ')).toMatch(/777/);
    s = host(s, { type: 'publish' }, ctx);
    expect(s.tiebreakQuestion!.answer).toBe(777);
  });
});

describe('rev is deterministic and monotonic', () => {
  const viewKey = (s: GameState, now: number) => {
    const v = screenView(s, now) as unknown as Record<string, unknown>;
    return JSON.stringify({ ...v, rev: 0, serverNow: 0 });
  };
  for (const seed of [1, 2, 3, 4, 5]) {
    it(`seed ${seed}: same input set in any order gives the same state; rev grows with inputs and time`, () => {
      const rng = mulberry32(seed * 7);
      const { state, ctx } = rehearsal(seed);
      let s = host(state, { type: 'set_auto_play', on: false }, ctx);
      s = host(s, { type: 'start' }, ctx);
      let now = ctx.now;
      const target = Math.floor(rng() * 4);
      while (!(s.phase!.phase === 'QUESTION_ANSWER' && s.phase!.questionIndex === target)) s = tick(s, (now += 1000));
      const stored = s;
      const start = stored.phase!.startedAt;
      // Random answers (some repeated for the same slot with different seqs and devices), arriving over 14 s.
      const inputs: PendingInput[] = [];
      for (let k = 0; k < 14; k++) {
        const p = stored.players[Math.floor(rng() * stored.players.length)];
        const at = start + 200 + Math.floor(rng() * 13_500);
        const action = { type: 'answer' as const, questionIndex: target, option: Math.floor(rng() * 4) as OptionIndex, seq: Math.floor(rng() * 4) };
        const v = validateInput(stored, p.id, action, at, rng() < 0.5 ? 'd1' : 'd2');
        if (v.ok) inputs.push(v.input);
      }
      inputs.sort((a, b) => a.at - b.at);
      const fold = (set: PendingInput[], t: number) => tick(applyInputs(stored, set, t), t);
      // Order and duplicates do not matter.
      const t1 = start + 20_000;
      const ref = JSON.stringify(fold(inputs, t1));
      for (let k = 0; k < 4; k++) expect(JSON.stringify(fold([...shuffle(inputs, rng), inputs[0]], t1))).toBe(ref);
      // Growing sets and times.
      let prev: GameState | null = null;
      let prevNow = 0;
      for (let k = 0; k <= inputs.length; k++) {
        const t = k < inputs.length ? inputs[k].at : start + 40_000;
        const st = fold(inputs.slice(0, k), t);
        if (prev) {
          expect(st.rev).toBeGreaterThanOrEqual(prev.rev);
          if (viewKey(st, t) !== viewKey(prev, prevNow)) expect(st.rev).toBeGreaterThan(prev.rev);
        }
        // Later times with the same set never lower rev.
        const later = fold(inputs.slice(0, k), t + 5000);
        expect(later.rev).toBeGreaterThanOrEqual(st.rev);
        if (viewKey(later, t + 5000) !== viewKey(st, t)) expect(later.rev).toBeGreaterThan(st.rev);
        prev = st;
        prevNow = t;
      }
    });
  }
});

/* Regression tests for the overnight fix list (several adopted from the engine tester's reproductions). */
import { describe, expect, it } from 'vitest';
import type { GameState, PendingInput } from '@/lib/types';
import {
  applyHostAction,
  applyInputs,
  claimDevice,
  coach,
  createJoinRequest,
  hostView,
  QUICK_REHEARSAL_SETTINGS,
  tick,
  undoStatus,
  validateInput,
} from '@/lib/engine';
import { norm } from '@/lib/engine/fraction';
import { numbersIn } from '@/lib/engine/tiebreak';
import { STARTER_QUESTIONS } from '@/lib/questions/starter';
import { TIEBREAK_QUESTIONS } from '@/lib/questions/tiebreak';
import { Game, host, makeCtx, publishedSession, rehearsal } from './engine-helpers';

const team = (g: Game, i: number) => g.s.players.filter((p) => p.teamId === g.s.teams[i].id && p.status === 'active').map((p) => p.name);
const beat = (g: Game) => g.s.phase!.finaleBeats?.[g.s.phase!.beatIndex!]?.kind;
const winners = (g: Game) => g.s.finalResults!.leaderboard.filter((e) => e.winner).map((e) => e.label).sort();
const holds = (g: Game, name: string) => g.s.finalResults!.players.find((p) => p.playerId === g.pid(name))!;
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

describe('inputs API', () => {
  it('validateInput never mutates and returns the slot, seq and arrival time', () => {
    const g = Game.start(8);
    g.toPhase('QUESTION_ANSWER', 0);
    const before = JSON.stringify(g.s);
    const pid = g.s.players[0].id;
    const r = validateInput(g.s, pid, { type: 'answer', questionIndex: 0, option: 2, seq: 7 }, g.ctx.now);
    expect(JSON.stringify(g.s)).toBe(before);
    expect(r).toMatchObject({ ok: true, input: { playerId: pid, kind: 'answer', key: 'q0', at: g.ctx.now, seq: 7 } });
    const bad = validateInput(g.s, pid, { type: 'vote', table: 1, stage: 'main', target: 'nobody' }, g.ctx.now);
    expect(bad).toMatchObject({ ok: false, error: 'wrong_phase' });
    expect(validateInput(g.s, pid, { type: 'answer', questionIndex: 0, option: 2 }, g.s.phase!.endsAt!)).toMatchObject({ ok: false, error: 'too_late' });
  });

  it('a last-second answer counts even when it is folded after the window closed', () => {
    const g = Game.start(8);
    g.toPhase('QUESTION_ANSWER', 0);
    const end = g.s.phase!.endsAt!;
    const p = g.s.players[0];
    const v = validateInput(g.s, p.id, { type: 'answer', questionIndex: 0, option: g.correct(0) }, end - 1);
    if (!v.ok) throw new Error(v.message);
    // The fold happens 5 s later, before the state was ever ticked past the window.
    const later = end + 5000;
    let s = applyInputs(g.s, [v.input], later);
    s = tick(s, later);
    expect(s.phase!.phase).toBe('QUESTION_REVEAL');
    expect(s.answers.find((a) => a.playerId === p.id)).toMatchObject({ at: end - 1, correct: true });
    expect(s.questionResults[0].teams.find((t) => t.teamId === p.teamId)!.correct).toBe(1);
  });

  it('folds in at order with seq: the highest seq wins a slot; older inputs are ignored; folding twice changes nothing', () => {
    const g = Game.start(8);
    g.toPhase('QUESTION_ANSWER', 0);
    const pid = g.s.players[0].id;
    const t = g.ctx.now;
    const mk = (option: 0 | 1 | 2 | 3, seq: number, at: number): PendingInput => ({
      playerId: pid,
      kind: 'answer',
      key: 'q0',
      value: { type: 'answer', questionIndex: 0, option, seq },
      at,
      seq,
    });
    const inputs = [mk(3, 2, t + 10), mk(1, 1, t + 20)]; // seq 1 arrived later but is older
    const s1 = applyInputs(g.s, inputs, t + 30);
    expect(s1.answers.find((a) => a.playerId === pid)).toMatchObject({ option: 3, seq: 2 });
    // Folding the same inputs again changes no content (rev still counts the inputs; the store deletes them once committed).
    const again = applyInputs(s1, inputs, t + 30);
    const strip = (x: GameState) => JSON.stringify({ ...x, rev: 0, updatedAt: 0, log: [] });
    expect(strip(again)).toBe(strip(s1));
    expect(applyInputs(s1, [mk(0, 3, t + 25)], t + 30).answers.find((a) => a.playerId === pid)!.option).toBe(0);
  });

  it('the old player-action path ignores a lower seq too', () => {
    const g = Game.start(8);
    g.toPhase('QUESTION_ANSWER', 0);
    const name = g.s.players[0].name;
    g.act(name, { type: 'answer', questionIndex: 0, option: 1, seq: 5 });
    g.ctx.setNow(g.ctx.now + 10);
    g.act(name, { type: 'answer', questionIndex: 0, option: 2, seq: 4 });
    expect(g.s.answers[0]).toMatchObject({ option: 1, seq: 5 });
  });

  it('folded inputs drive early exits: everyone answered -> the reveal starts at the last answer', () => {
    const g = Game.start(8);
    g.toPhase('QUESTION_ANSWER', 0);
    const inputs: PendingInput[] = [];
    g.s.players.forEach((p, i) => {
      const v = validateInput(g.s, p.id, { type: 'answer', questionIndex: 0, option: 0 }, g.ctx.now + 100 * (i + 1));
      if (v.ok) inputs.push(v.input);
    });
    const now = g.ctx.now + 5000;
    const s = tick(applyInputs(g.s, inputs, now), now);
    expect(s.phase!.phase).toBe('QUESTION_REVEAL');
    expect(s.phase!.enteredAt).toBe(g.ctx.now + 800);
  });

  it('a refused input is dropped at fold time; a simulated player acting through its phone stops auto play', () => {
    const { state, ctx } = rehearsal(3);
    let s = host(state, { type: 'start' }, ctx);
    let now = ctx.now;
    while (s.phase!.phase !== 'QUESTION_ANSWER') s = tick(s, (now += 1000));
    const bot = s.players[0];
    const v = validateInput(s, bot.id, { type: 'answer', questionIndex: 0, option: 1 }, now);
    if (!v.ok) throw new Error(v.message);
    const forged: PendingInput = { ...v.input, kind: 'vote', key: 't1:main', value: { type: 'vote', table: 1, stage: 'main', target: bot.id } };
    s = applyInputs(s, [v.input, forged], now);
    expect(s.players[0].autoPlay).toBe(false);
    expect(s.votes).toHaveLength(0);
  });
});

describe('undo after reveals', () => {
  it('refused during a reveal, with a reason; host view carries it', () => {
    const g = Game.start(8);
    g.toPhase('TABLE_REVEAL');
    expect(undoStatus(g.s).ok).toBe(false);
    expect(hostView(g.s, g.ctx.now).undoBlockedReason).toMatch(/reveal/);
    const r = applyHostAction(g.s, { type: 'undo' }, g.ctx);
    expect(r.ok ? null : r.message).toMatch(/reveal/);
  });
});

describe('timers', () => {
  it('autoRun off -> on after a timer ran out does not replay missed phases in the past', () => {
    const g = Game.start(8, 1);
    g.host({ type: 'update_settings', patch: { autoRun: false } });
    g.toPhase('QUESTION_DISCUSS', 0);
    g.wait(31_000);
    expect(g.s.phase!.waitingForHost).toBe(true);
    g.wait(600_000);
    g.host({ type: 'update_settings', patch: { autoRun: true } });
    const at = g.ctx.now;
    g.wait(1000);
    expect(g.s.questionResults.length).toBe(0);
    expect(g.phase).toBe('QUESTION_ANSWER');
    expect(g.s.phase!.enteredAt).toBe(at);
  });

  it('manual reveals switched off mid-beat: the untimed beat gets a fresh timer from now', () => {
    const g = Game.start(8, 2);
    g.host({ type: 'update_settings', patch: { manualReveals: true } });
    g.until((x) => x.phase === 'TABLE_REVEAL');
    expect(g.s.phase!.endsAt).toBeNull();
    g.host({ type: 'update_settings', patch: { manualReveals: false } });
    expect(g.s.phase!.endsAt).toBe(g.ctx.now + g.s.settings.revealBeatSeconds * 1000);
    const bi = g.s.phase!.beatIndex!;
    g.wait(g.s.settings.revealBeatSeconds * 1000);
    expect(g.s.phase!.beatIndex).toBe(bi + 1);
  });
});

describe('votes with removals', () => {
  it('revote tie A/B, B leaves mid-revote: A is the only name left, so A is banished', () => {
    const g = Game.start(8, 3);
    g.toPhase('TABLE_VOTE');
    const [a, b, c, d] = team(g, 0);
    g.vote(a, b);
    g.vote(b, a);
    g.vote(c, a);
    g.vote(d, b);
    g.banish(1, team(g, 1)[0]);
    g.next();
    expect(g.phase).toBe('TABLE_REVOTE');
    g.host({ type: 'remove_player', playerId: g.pid(b) });
    g.toPhase('TABLE_REVEAL');
    expect(g.teamTable(1, 0).outcome).toEqual({ kind: 'banish', playerId: g.pid(a) });
    // A cannot vote for themself, so the two votes are C's and D's.
    expect(g.teamTable(1, 0).revoteTally).toEqual([{ target: g.pid(a), votes: 2 }]);
  });

  it('table 3: two of three leave mid-vote -> the team stops voting and nobody is banished', () => {
    const g = Game.start(8, 4);
    g.skipTables = true;
    g.toPhase('QUESTION_DISCUSS', 8);
    g.skipTables = false;
    const [a, b, c, d] = team(g, 0);
    g.host({ type: 'remove_player', playerId: g.pid(d) });
    g.until((x) => x.phase === 'FINAL_DECISION');
    g.act(a, { type: 'final_decision', choice: 'banish' });
    g.act(b, { type: 'final_decision', choice: 'banish' });
    g.until((x) => x.phase === 'TABLE_VOTE' && x.s.phase!.table === 3);
    g.host({ type: 'remove_player', playerId: g.pid(a) });
    g.host({ type: 'remove_player', playerId: g.pid(b) });
    g.next();
    expect(g.teamTable(3, 0)).toMatchObject({ voting: false, skipReason: 'two_left', outcome: null });
    expect(g.s.players.find((p) => p.name === c)!.status).toBe('active');
  });

  it('the two-living floor is rechecked at resolution', () => {
    const g = Game.start(8, 11);
    g.skipTables = true;
    g.toPhase('QUESTION_DISCUSS', 8);
    g.skipTables = false;
    const [a, b, c, d] = team(g, 0);
    g.host({ type: 'remove_player', playerId: g.pid(d) });
    g.until((x) => x.phase === 'FINAL_DECISION');
    g.act(a, { type: 'final_decision', choice: 'banish' });
    g.act(b, { type: 'final_decision', choice: 'banish' });
    g.until((x) => x.phase === 'TABLE_VOTE' && x.s.phase!.table === 3);
    g.host({ type: 'remove_player', playerId: g.pid(c) });
    g.vote(a, b);
    g.until((x) => x.phase !== 'TABLE_VOTE' && x.phase !== 'TABLE_REVEAL');
    expect(team(g, 0)).toHaveLength(2);
  });

  it('nobody votes at the final vote: the game votes for all of them and one is banished', () => {
    const g = Game.start(8, 5);
    g.skipTables = true;
    g.toPhase('QUESTION_DISCUSS', 8);
    g.skipTables = false;
    const names = team(g, 0);
    g.until((x) => x.phase === 'FINAL_DECISION');
    for (const n of names) g.act(n, { type: 'final_decision', choice: 'banish' });
    g.until((x) => x.phase === 'TABLE_VOTE' && x.s.phase!.table === 3);
    g.toPhase('TABLE_REVEAL');
    const tt = g.teamTable(3, 0);
    expect(tt.outcome!.kind).toBe('banish');
    expect(tt.mainTally!.reduce((n, e) => n + e.votes, 0)).toBe(names.length);
    expect(g.s.votes.length).toBeGreaterThan(0);
    expect(g.s.votes.every((v) => v.byGame === true)).toBe(true);
  });
});

describe('roster', () => {
  it('traitor leaves in ROLES, replacement appointed -> public count matches the traitors in play', () => {
    const g = Game.start(8, 7);
    g.next();
    const t = g.s.players.find((p) => p.role === 'traitor')!;
    g.host({ type: 'remove_player', playerId: t.id });
    g.host({ type: 'appoint_replacement_traitor' });
    const inPlay = g.s.players.filter((p) => p.role === 'traitor' && p.status !== 'removed').length;
    expect(inPlay).toBe(2);
    expect(g.s.publicTraitorCount).toBe(2);
  });

  it('undo does not restore the jury picks of a juror removed after the snapshot', () => {
    const g = Game.start(8, 9);
    g.toPhase('TABLE_VOTE');
    const [a, b, c, d] = team(g, 0);
    g.vote(b, a);
    g.vote(c, a);
    g.vote(d, a);
    g.until((x) => x.phase === 'NEXT_UP');
    const living = g.s.players.filter((p) => p.status === 'active').map((p) => p.id);
    g.act(a, { type: 'jury_picks', suspectIds: [living[0]] });
    g.next();
    g.host({ type: 'remove_player', playerId: g.pid(a) });
    g.host({ type: 'undo' });
    expect(g.s.juryPicks.some((j) => j.juryPlayerId === g.pid(a))).toBe(false);
  });
});

describe('leavers at the finale', () => {
  it('a tied traitor who leaves during the showdown holds nothing; their clean team re-enters the tie', () => {
    const g = craft(8, [1, 1], [100, 100]);
    g.until((x) => beat(x) === 'LEADERBOARD');
    g.next();
    g.next();
    expect(g.phase).toBe('SPLITSTEAL_TALK');
    const [a] = traitorsOf(g, 0);
    const [b] = traitorsOf(g, 1);
    g.host({ type: 'remove_player', playerId: g.pid(a) });
    // Team 0 is now clean with its pot of 100: it takes the traitor's place in the tie.
    expect(g.s.splitSteal!.parties.map((p) => p.key).sort()).toEqual([`team:${g.s.teams[0].id}`, `traitor:${g.pid(b)}`].sort());
    g.next();
    g.act(b, { type: 'split_steal_choice', choice: 'steal' });
    g.until((x) => x.phase === 'ENDED');
    expect(holds(g, a).display).toBe(0);
    expect(winners(g)).toEqual([b]);
    expect(holds(g, b).display).toBe(200);
    expect(g.s.players.find((p) => p.name === a)!.roleRevealedAt).toBeNull();
  });

  it('a traitor removed during the FINALE is never revealed and does not win; the pot goes back to the clean team', () => {
    const g = craft(8, [1, 0], [300, 100]);
    const [a] = traitorsOf(g, 0);
    g.host({ type: 'remove_player', playerId: g.pid(a) });
    g.until((x) => x.phase === 'ENDED');
    expect(g.s.players.find((p) => p.name === a)!.roleRevealedAt).toBeNull();
    expect(winners(g)).toEqual([g.s.teams[0].name]);
    expect(holds(g, team(g, 0)[0]).display).toBe(300);
  });

  it('a tie-break party that leaves drops out; with nobody to replace it the remaining party wins outright', () => {
    const h = craft(12, [1, 2, 0], [100, 200, 40], 'number'); // A 100; B1, B2 100 each: three-way tie
    h.until((x) => x.phase === 'TIEBREAK_QUESTION');
    const [b1, b2] = traitorsOf(h, 1);
    h.host({ type: 'remove_player', playerId: h.pid(b1) }); // B2 now holds 200 alone: out of the tie
    expect(h.s.tiebreak!.parties.map((p) => p.key)).toEqual([`traitor:${h.pid(b2)}`]);
    expect(h.s.tiebreak!.winnerKeys).toEqual([`traitor:${h.pid(b2)}`]);
    h.until((x) => x.phase === 'ENDED');
    expect(winners(h)).toEqual([b2]);
  });
});

describe('tie-break with no guesses', () => {
  it('nobody in the tie wins; the crown passes to the next entry', () => {
    const g = craft(12, [0, 0, 0], [200, 200, 100], 'number');
    g.until((x) => x.phase === 'TIEBREAK_QUESTION');
    g.next();
    expect(g.s.tiebreak!.crownPassedTo).toEqual([g.s.teams[2].name]);
    g.until((x) => x.phase === 'ENDED');
    expect(winners(g)).toEqual([g.s.teams[2].name]);
  });

  it('a tied next place plays another tie-break with a new question', () => {
    const g = craft(16, [0, 0, 2], [200, 200, 100], 'number');
    g.until((x) => x.phase === 'TIEBREAK_QUESTION');
    const firstQ = g.s.tiebreak!.question.id;
    g.next(); // nobody guesses
    expect(g.phase).toBe('TIEBREAK_REVEAL');
    g.until((x) => x.phase === 'TIEBREAK_QUESTION');
    expect(g.s.tiebreak!.question.id).not.toBe(firstQ);
    const [t1, t2] = traitorsOf(g, 2);
    expect(g.s.tiebreak!.parties.map((p) => p.label).sort()).toEqual([t1, t2].sort());
    g.act(t2, { type: 'tiebreak_guess', value: g.s.tiebreak!.question.answer });
    g.until((x) => x.phase === 'ENDED');
    expect(winners(g)).toEqual([t2]);
  });

  it('nothing else on the board: no winner', () => {
    const g = craft(8, [0, 0], [100, 100], 'number');
    g.until((x) => x.phase === 'ENDED');
    expect(winners(g)).toEqual([]);
  });
});

describe('question banks', () => {
  it('no tie-break answer appears as a number in any starter question, option or fun fact', () => {
    const starterNums = new Set(STARTER_QUESTIONS.flatMap((q) => [q.text, ...q.options, q.funFact ?? ''].flatMap(numbersIn)));
    for (const q of TIEBREAK_QUESTIONS) expect(starterNums.has(q.answer)).toBe(false);
    expect(TIEBREAK_QUESTIONS.length).toBeGreaterThanOrEqual(12);
    expect(new Set(TIEBREAK_QUESTIONS.map((q) => q.answer)).size).toBe(TIEBREAK_QUESTIONS.length);
    const jingle = TIEBREAK_QUESTIONS.find((q) => /Jingle Bells/.test(q.text))!;
    expect(jingle.text).toContain('the song we now call Jingle Bells');
    expect(jingle.funFact).toContain('The One Horse Open Sleigh');
  });

  it('starter fixes: Hadrian, Hundred Years, retags', () => {
    const find = (re: RegExp) => STARTER_QUESTIONS.find((q) => re.test(q.text))!;
    const h = find(/Hadrian/);
    expect([...h.options].sort()).toEqual(['61 miles', '73 miles', '79 miles', '91 miles']);
    expect(h.options[h.correctIndex]).toBe('73 miles');
    const w = find(/Hundred Years/);
    expect(w.text).toBe("How many years did the Hundred Years' War last?");
    expect([...w.options].sort()).toEqual(['100', '106', '116', '124']);
    expect(w.options[w.correctIndex]).toBe('116');
    expect(find(/White Christmas/).tag).toBe('knowable');
    expect(find(/Monopoly/).tag).toBe('knowable');
  });

  it('publish and random picks never choose a tie-break question whose answer appears in the session; explicit picks are refused', () => {
    const ctx = makeCtx(3);
    let s = publishedSession(8, ctx);
    s = host(s, { type: 'unpublish' }, ctx);
    // Put every bank answer except one into a slotted question's fun fact.
    const keep = TIEBREAK_QUESTIONS[4];
    const q0 = s.questionPool.find((q) => q.id === s.slots[0])!;
    const fact = TIEBREAK_QUESTIONS.filter((q) => q.id !== keep.id).map((q) => q.answer).join(', ');
    s = host(s, { type: 'upsert_question', question: { ...q0, funFact: fact } }, ctx);
    for (let i = 0; i < 10; i++) {
      s = host(s, { type: 'pick_tiebreak_question' }, ctx);
      expect(s.tiebreakQuestion!.id).toBe(keep.id);
    }
    const r = applyHostAction(s, { type: 'pick_tiebreak_question', questionId: TIEBREAK_QUESTIONS[0].id }, ctx);
    expect(r.ok ? null : r.error).toBe('validation');
    s = host(s, { type: 'set_tiebreak_question', question: null }, ctx);
    s = host(s, { type: 'publish' }, ctx);
    expect(s.tiebreakQuestion!.id).toBe(keep.id);
  });
});

describe('join requests and coach', () => {
  it('device label, seenBefore, one pending per device, 20 per session (oldest expire)', () => {
    const g = Game.start(8);
    const [p0, p1] = g.s.players;
    let r = claimDevice(g.s, p0.id, 'dev-old', g.ctx);
    if (!r.ok) throw new Error('claim');
    let s = r.state;
    let jr = createJoinRequest(s, p1.id, 'dev-old', g.ctx, 'iPhone Safari');
    if (!jr.result.ok) throw new Error('join');
    s = jr.result.state;
    expect(s.joinRequests[0]).toMatchObject({ deviceLabel: 'iPhone Safari', seenBefore: true });
    jr = createJoinRequest(s, p0.id, 'dev-old', g.ctx);
    if (!jr.result.ok) throw new Error('join');
    s = jr.result.state;
    expect(s.joinRequests.map((j) => j.status)).toEqual(['expired', 'pending']);
    expect(s.joinRequests[1]).toMatchObject({ deviceLabel: null });
    for (let i = 0; i < 25; i++) {
      const x = createJoinRequest(s, g.s.players[i % 8].id, `dev-${i}`, g.ctx);
      if (!x.result.ok) throw new Error('join');
      s = x.result.state;
    }
    expect(s.joinRequests.filter((j) => j.status === 'pending').length).toBeLessThanOrEqual(20);
    const row = hostView(s, g.ctx.now).joinRequests[0];
    expect(row).toHaveProperty('seenBefore');
    expect(row).toHaveProperty('deviceLabel');
    expect(row).not.toHaveProperty('secret');
    expect(coach(s, g.ctx.now).now).toBeTruthy();
  });

  it('quick rehearsal timings shorten the showdown and the tie-break too', () => {
    expect(QUICK_REHEARSAL_SETTINGS).toMatchObject({ splitStealTalkSeconds: 20, splitStealChooseSeconds: 10, tiebreakSeconds: 15 });
  });
});

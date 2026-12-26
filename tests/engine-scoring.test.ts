import { describe, expect, it } from 'vitest';
import { OPTION_LETTERS } from '@/lib/types';
import { hostView, playerView, screenView } from '@/lib/engine';
import { display } from '@/lib/engine/fraction';
import { Game } from './engine-helpers';

describe('answer spread', () => {
  it('after the reveal every viewer sees per-team counts per option and no-answers, never who', () => {
    const g = Game.start(8);
    const [a1, a2, a3, a4] = g.team(0);
    g.toPhase('QUESTION_ANSWER', 0);
    const c = g.correct(0);
    const w = g.wrong(0);
    g.act(a1, { type: 'answer', questionIndex: 0, option: c });
    g.act(a2, { type: 'answer', questionIndex: 0, option: c });
    g.act(a3, { type: 'answer', questionIndex: 0, option: w });
    // Host sees it live.
    const live = hostView(g.s, g.ctx.now).live.liveSpread!.find((x) => x.teamId === g.s.teams[0].id)!.spread;
    expect(live).toMatchObject({ [OPTION_LETTERS[c]]: 2, [OPTION_LETTERS[w]]: 1, none: 1 });
    // Nobody else does before the reveal.
    expect(JSON.stringify(screenView(g.s, g.ctx.now))).not.toContain('spread');
    expect(JSON.stringify(playerView(g.s, g.pid(a4), g.ctx.now))).not.toMatch(/spread|Spread/);
    g.next();
    const expected = { A: 0, B: 0, C: 0, D: 0, none: 1, [OPTION_LETTERS[c]]: 2, [OPTION_LETTERS[w]]: 1 };
    const st = screenView(g.s, g.ctx.now).stage;
    expect(st.type === 'questionReveal' && st.teams[0].spread).toEqual(expected);
    expect(st.type === 'questionReveal' && st.teams[1].spread).toEqual({ A: 0, B: 0, C: 0, D: 0, none: 4 });
    const pv = playerView(g.s, g.pid(a4), g.ctx.now).screen;
    expect(pv.type === 'questionResult' && pv.teamSpread).toEqual(expected);
    g.toPhase('TABLE_DISCUSS');
    const td = playerView(g.s, g.pid(a1), g.ctx.now).screen;
    expect(td.type === 'tableDiscuss' && td.history[0].spread).toEqual(expected);
    const sd = screenView(g.s, g.ctx.now).stage;
    expect(sd.type === 'tableDiscuss' && sd.teams[0].history[0].spread).toEqual(expected);
  });
});

describe('scoring (75-point cases)', () => {
  it('team of four, three correct on a 100-point question gains 75; after one banishment, 3 of 3 correct also gains 75', () => {
    const g = Game.start(8);
    const [a1, a2, a3, a4] = g.team(0);
    const b = g.team(1);
    g.toPhase('QUESTION_ANSWER', 0);
    g.answer(a1, true);
    g.answer(a2, true);
    g.answer(a3, true);
    g.answer(a4, false);
    b.forEach((n) => g.answer(n, false));
    g.next();
    expect(g.phase).toBe('QUESTION_REVEAL');
    const r0 = g.s.questionResults.find((r) => r.questionIndex === 0)!.teams[0];
    expect(r0.correct).toBe(3);
    expect(r0.living).toBe(4);
    expect(r0.gained).toEqual({ num: 75, den: 1 });
    expect(g.s.teams[0].startingSize).toBe(4);

    // Round table 1: team A banishes a4.
    g.toPhase('TABLE_VOTE');
    g.vote(a1, a4);
    g.vote(a2, a4);
    g.vote(a3, a4);
    g.vote(a4, a1);
    g.toPhase('QUESTION_ANSWER', 4);
    expect(g.s.players.find((p) => p.name === a4)!.status).toBe('banished');
    const potBefore = g.s.teams[0].pot;
    g.answer(a1, true);
    g.answer(a2, true);
    g.answer(a3, true);
    // MODIFICATIONS 3: a juror may answer, for their own jury score only; it never counts for the team.
    expect(g.tryAct(a4, { type: 'answer', questionIndex: 4, option: g.correct(4) }).ok).toBe(true);
    g.act(a4, { type: 'answer', questionIndex: 4, option: g.correct(4) });
    expect(g.s.answers.find((a) => a.playerId === g.pid(a4) && a.questionIndex === 4)!.jury).toBe(true);
    g.next();
    const r4 = g.s.questionResults.find((r) => r.questionIndex === 4)!.teams[0];
    expect(r4.correct).toBe(3);
    expect(r4.living).toBe(3);
    expect(r4.gained).toEqual({ num: 75, den: 1 });
    expect(display(g.s.teams[0].pot)).toBe(display(potBefore) + 75);
  });

  it('round 3 questions are worth base x multiplier and pots stay exact fractions', () => {
    const g = Game.start(9);
    g.skipTables = true;
    // 9 players: teams of 5 and 4.
    const big = g.s.teams.findIndex((t) => g.s.players.filter((p) => p.teamId === t.id).length === 5);
    const names = g.team(big);
    g.toPhase('QUESTION_ANSWER', 0);
    g.answer(names[0], true);
    g.next();
    const r = g.s.questionResults[0].teams[big];
    expect(r.gained).toEqual({ num: 20, den: 1 });
    g.toPhase('QUESTION_ANSWER', 8);
    expect(g.s.playQuestions![8].value).toBe(200);
    g.answer(names[0], true);
    g.answer(names[1], true);
    g.answer(names[2], true);
    g.next();
    expect(g.s.questionResults.find((x) => x.questionIndex === 8)!.teams[big].gained).toEqual({ num: 120, den: 1 });
  });

  it('a removed player keeps the starting size (counts as banished for scoring)', () => {
    const g = Game.start(8);
    const a = g.team(0);
    g.toPhase('QUESTION_DISCUSS', 1);
    g.host({ type: 'remove_player', playerId: g.pid(a[3]) });
    g.next();
    a.slice(0, 3).forEach((n) => g.answer(n, true));
    g.next();
    const r = g.s.questionResults.find((x) => x.questionIndex === 1)!.teams[0];
    expect(r.living).toBe(3);
    expect(r.gained).toEqual({ num: 75, den: 1 });
  });
});

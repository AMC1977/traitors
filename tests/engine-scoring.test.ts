import { describe, expect, it } from 'vitest';
import { display } from '@/lib/engine/fraction';
import { Game } from './engine-helpers';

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
    g.vote(a4, 'nobody');
    g.toPhase('QUESTION_ANSWER', 4);
    expect(g.s.players.find((p) => p.name === a4)!.status).toBe('banished');
    const potBefore = g.s.teams[0].pot;
    g.answer(a1, true);
    g.answer(a2, true);
    g.answer(a3, true);
    expect(g.tryAct(a4, { type: 'answer', questionIndex: 4, option: 0 }).ok).toBe(false);
    g.next();
    const r4 = g.s.questionResults.find((r) => r.questionIndex === 4)!.teams[0];
    expect(r4.correct).toBe(3);
    expect(r4.living).toBe(3);
    expect(r4.gained).toEqual({ num: 75, den: 1 });
    expect(display(g.s.teams[0].pot)).toBe(display(potBefore) + 75);
  });

  it('round 3 questions are worth base x multiplier and pots stay exact fractions', () => {
    const g = Game.start(9);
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

import { describe, expect, it } from 'vitest';
import { applyHostAction, createSession, parseQuestionRows } from '@/lib/engine';
import { STARTER_QUESTIONS } from '@/lib/questions/starter';
import { host, makeCtx } from './engine-helpers';

describe('question paste parser', () => {
  it('parses CSV and tab rows, skips a header, reports bad lines', () => {
    const text = [
      'question,A,B,C,D,correct,tag,fact,themes',
      '"How many, roughly?",1,2,3,4,c,k,"Said ""three"".",christmas|food',
      'Tabbed?\tW\tX\tY\tZ\tA\tunknowable',
      '',
      'Too short,1,2',
      'Bad letter,1,2,3,4,E',
      'Dupes,1,1,3,4,A',
    ].join('\n');
    const { questions, errors } = parseQuestionRows(text);
    expect(questions).toHaveLength(2);
    expect(questions[0]).toMatchObject({
      text: 'How many, roughly?',
      options: ['1', '2', '3', '4'],
      correctIndex: 2,
      tag: 'knowable',
      funFact: 'Said "three".',
      themes: ['christmas', 'food'],
    });
    expect(questions[1]).toMatchObject({ correctIndex: 0, tag: 'unknowable', funFact: null, themes: [] });
    expect(errors.map((e) => e.line)).toEqual([5, 6, 7]);
  });
});

describe('question editing', () => {
  it('import, starter load, slots and auto fill work in setup', () => {
    const ctx = makeCtx(1);
    let s = createSession({ name: 'Q' }, ctx);
    s = host(s, { type: 'load_question_set', setId: 'starter', mode: 'replace' }, ctx);
    expect(s.questionPool).toHaveLength(STARTER_QUESTIONS.length);
    s = host(s, { type: 'auto_fill_slots' }, ctx);
    expect(s.slots.every((x) => x != null)).toBe(true);
    const byId = new Map(s.questionPool.map((q) => [q.id, q] as const));
    for (const r of [[0, 4], [4, 8]]) {
      const round = s.slots.slice(r[0], r[1]).map((id) => byId.get(id!)!);
      expect(round.some((q) => q.tag === 'knowable')).toBe(true);
    }
    expect(s.slots.slice(8).every((id) => byId.get(id!)!.tag === 'unknowable')).toBe(true);
    const first = s.slots[0];
    s = host(s, { type: 'move_slot', from: 0, to: 10 }, ctx);
    expect(s.slots[10]).toBe(first);
    s = host(s, { type: 'import_questions', text: 'New?,a,b,c,d,B', mode: 'append' }, ctx);
    expect(s.questionPool).toHaveLength(STARTER_QUESTIONS.length + 1);
    const bad = applyHostAction(s, { type: 'import_questions', text: 'oops', mode: 'append' }, ctx);
    expect(bad.ok ? null : bad.error).toBe('validation');
    const id = s.questionPool[s.questionPool.length - 1].id;
    s = host(s, { type: 'set_slot', slot: 5, questionId: id }, ctx);
    s = host(s, { type: 'delete_question', questionId: id }, ctx);
    expect(s.slots[5]).toBeNull();
    expect(applyHostAction(s, { type: 'load_question_set', setId: 'nope', mode: 'append' }, ctx).ok).toBe(false);
    const other = { id: 'qs_1', name: 'Mine', questions: STARTER_QUESTIONS.slice(0, 2), updatedAt: 0, readOnly: false };
    const r = applyHostAction(s, { type: 'load_question_set', setId: 'qs_1', mode: 'append' }, ctx, { questionSets: { qs_1: other } });
    expect(r.ok && r.state.questionPool.length).toBe(STARTER_QUESTIONS.length + 2);
  });
});

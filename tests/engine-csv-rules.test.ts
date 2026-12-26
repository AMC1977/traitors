import { describe, expect, it } from 'vitest';
import { resultsCsv, tick } from '@/lib/engine';
import { DEFAULT_RULES_TEMPLATE, renderRules, rulesNumbers } from '@/lib/rules';
import { mulberry32 } from '@/lib/engine/rng';
import { host, makeCtx, publishedSession, rehearsal } from './engine-helpers';

describe('results CSV', () => {
  it('has the columns, one row per player, CRLF and a BOM', () => {
    const { state, ctx } = rehearsal(6);
    let s = host(state, { type: 'start' }, ctx);
    let now = ctx.now;
    const rng = mulberry32(6);
    while (s.status !== 'ended') s = tick(s, (now += 1000), rng);
    const csv = resultsCsv(s);
    expect(csv.startsWith('﻿')).toBe(true);
    const lines = csv.slice(1).split('\r\n').filter((l) => l !== '');
    const header = lines[0].split(',');
    expect(header.slice(0, 8)).toEqual(['player_id', 'name', 'team', 'role', 'final_status', 'banished_table', 'added_late', 'replacement_traitor']);
    expect(header).toContain('q11');
    expect(header).toContain('q11_ok');
    expect(header.slice(-25)).toEqual([
      't1_vote', 't1_revote', 't2_vote', 't2_revote', 't3_decision', 't3_vote', 't3_revote',
      'jury_picks', 'jury_correct', 'holds', 'rank', 'winner', 'best_detective',
      'tiebreak_question', 'tiebreak_answer', 'tiebreak_guess', 'tiebreak_party_guess', 'won_by_tiebreak',
      'showdown_party', 'showdown_choice', 'showdown_decision', 'showdown_payout', 'decided_by',
      'successor_of', 'votes_cast_by_game',
    ]);
    expect(header).toHaveLength(8 + 22 + 1 + 7 + 6 + 5 + 5 + 2);
    expect(header[30]).toBe('correct_total');
    expect(lines).toHaveLength(1 + 8);
    const winners = lines.slice(1).filter((l) => l.split(',')[header.indexOf('winner')] === 'yes');
    expect(winners.length).toBeGreaterThan(0);
  });

  it('quotes fields with commas and quotes', () => {
    const ctx = makeCtx(1);
    let s = publishedSession(8, ctx);
    s = host(s, { type: 'rename_player', playerId: s.players[0].id, name: 'Smith, "Jo"' }, ctx);
    expect(resultsCsv(s)).toContain('"Smith, ""Jo"""');
  });
});

describe('rules', () => {
  it('the generic page shows default numbers and "2 to 4" traitors', () => {
    const r = renderRules(DEFAULT_RULES_TEMPLATE, rulesNumbers(null));
    const text = r.sections.flatMap((s) => s.items).join(' ');
    expect(r.sections.map((s) => s.title)).toEqual(['How to play', 'How to win', 'House rules']);
    expect(text).toContain('There are 2 to 4 traitors.');
    expect(text).toContain('30 seconds');
    expect(text).toContain('15 more to answer in secret');
    expect(text).toContain('Everyone must vote');
    expect(text).not.toMatch(/vote for nobody/);
    expect(text).toContain('A small green tick marks the right answer on your phone.');
    expect(text).toContain('11 questions in three rounds, the last worth 2x');
    expect(text).not.toMatch(/\{\w+\}/);
    expect(text).not.toMatch(/—/);
  });

  it('a session shows its own timings and traitor count', () => {
    const ctx = makeCtx(2);
    let s = publishedSession(12, ctx);
    s = host(s, { type: 'update_settings', patch: { discussSeconds: 30 } }, ctx);
    const text = renderRules(s.rulesTemplate ?? DEFAULT_RULES_TEMPLATE, rulesNumbers(s)).sections.flatMap((x) => x.items).join(' ');
    expect(text).toContain('There are 3 traitors.');
    expect(text).toContain('30 seconds to talk it over');
  });

  it('a custom template is stored per session and rendered with placeholders', () => {
    const ctx = makeCtx(3);
    let s = publishedSession(8, ctx);
    s = host(s, { type: 'set_rules_template', template: { sections: [{ title: 'Short', items: ['{traitors} traitors, {voteSeconds} s votes'] }] } }, ctx);
    const r = renderRules(s.rulesTemplate!, rulesNumbers(s));
    expect(r.sections[0].items[0]).toBe('2 traitors, 30 s votes');
  });
});

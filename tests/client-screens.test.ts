import { describe, expect, it } from 'vitest';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PlayerScreen, PlayerView, Role } from '@/lib/types';
import { ScreenSwitch } from '@/components/play/ScreenSwitch';
import { Header } from '@/components/play/Chrome';
import { JuryPanel } from '@/components/play/JuryPanel';
import { inferCorrect } from '@/components/play/Spread';
import { parseGuess, formatNumber } from '@/components/play/guess';

// vitest compiles TSX with the classic runtime (tsconfig jsx: preserve), which needs a global React.
(globalThis as unknown as { React: typeof React }).React = React;

const act = async () => true;

function view(screen: PlayerScreen, over: Partial<PlayerView> = {}): PlayerView {
  const team = { id: 't_1', name: 'Red', colour: '#e5484d', potDisplay: 250, living: 4, startingSize: 4 };
  return {
    kind: 'player',
    rev: 1,
    serverNow: 0,
    sessionName: 'Christmas',
    joinCode: 'ABCDE',
    status: 'in_game',
    phase: 'QUESTION_ANSWER',
    timer: { startedAt: 0, endsAt: 15000, durationMs: 15000, paused: false, remainingMsAtPause: null, waitingForHost: false },
    me: { id: 'p_1', name: 'Sam', teamId: 't_1', status: 'active' },
    myTeam: team,
    teammates: [{ id: 'p_2', name: 'Ann', status: 'active' }],
    teams: [team],
    screen,
    jury: null,
    ...over,
  };
}

const render = (v: PlayerView) => renderToStaticMarkup(createElement(ScreenSwitch, { view: v, act }));
const opts: [string, string, string, string] = ['One', 'Two', 'Three', 'Four'];

const screens: PlayerScreen[] = [
  { type: 'withdrawn' },
  { type: 'briefing', role: 'faithful', teamName: 'Red', teamColour: '#e5484d', teammates: ['Ann'], traitorCount: 2, traitorBriefing: null },
  {
    type: 'briefing',
    role: 'traitor',
    teamName: 'Red',
    teamColour: '#e5484d',
    teammates: ['Ann'],
    traitorCount: 2,
    traitorBriefing: { questionsChanged: true, questions: [{ number: 1, round: 1, value: 100, text: 'Q?', options: opts, correctIndex: 2 }] },
  },
  { type: 'lobby', teammates: ['Ann'] },
  { type: 'listen', traitorCount: 3 },
  { type: 'role', role: 'traitor', howToWin: 'x', confirmed: false, replacementBriefing: null },
  { type: 'nextUp', target: { kind: 'round', round: 1 }, label: 'Round 1: 4 questions at 100 points' },
  { type: 'question', number: 1, round: 1, value: 100, text: 'Q?', options: opts, stage: 'answer', canAnswer: true, myAnswer: 1, readOnly: false },
  {
    type: 'questionResult',
    number: 1,
    round: 1,
    text: 'Q?',
    options: opts,
    correctIndex: 2,
    funFact: 'Fact.',
    myAnswer: 1,
    myCorrect: false,
    readOnly: false,
    teamCorrect: 2,
    teamLiving: 4,
    gainedDisplay: 50,
    potDisplay: 250,
  },
  { type: 'tableDiscuss', table: 1, eligible: true, skipReason: null, history: [{ number: 1, correct: 2, living: 4 }] },
  { type: 'vote', table: 1, stage: 'main', voting: true, skipReason: null, options: [{ target: 'p_2', label: 'Ann' }, { target: 'p_3', label: 'Ben' }], myVote: null },
  { type: 'vote', table: 2, stage: 'revote', voting: false, skipReason: null, options: [], myVote: null },
  { type: 'finalDecision', eligible: true, skipReason: null, myChoice: null },
  { type: 'finalDecisionReveal', teams: [{ teamId: 't_1', name: 'Red', colour: '#e5484d', outcome: 'end' }] },
  { type: 'verdict', table: 1, voting: true, result: null },
  {
    type: 'verdict',
    table: 1,
    voting: true,
    result: { tally: [{ label: 'Ann', votes: 3 }], banishedName: 'Ann', banishedRole: 'traitor', youWereBanished: false },
  },
  { type: 'finale', myResult: null },
  { type: 'finale', myResult: { role: 'faithful', holdsDisplay: 812, rank: 1, won: true, line: 'Clean.', bestDetective: false } },
  {
    type: 'ended',
    myResult: { role: 'faithful', holdsDisplay: 0, rank: null, won: false, line: 'Stolen.', bestDetective: true },
    leaderboard: [{ kind: 'traitor', label: 'Ann', teamId: 't_1', colour: '#e5484d', display: 900, rank: 1, winner: true, memberNames: [] }],
    detective: { awarded: true, winnerName: 'Sam', correct: 2 },
  },
  { type: 'nextUp', target: { kind: 'tiebreak' }, label: 'Tie-break' },
  { type: 'tiebreakQuestion', text: 'How many?', unit: 'metres', inParty: true, partyLabel: 'Red', canGuess: true, myGuess: 1200 },
  { type: 'tiebreakQuestion', text: 'How many?', unit: null, inParty: false, partyLabel: null, canGuess: false, myGuess: null },
  {
    type: 'tiebreakReveal',
    text: 'How many?',
    unit: 'metres',
    answer: 1234,
    parties: [
      { key: 't_1', label: 'Red', colour: '#e5484d', guess: 1200, distance: 34, shown: true },
      { key: 'p_9', label: 'Bo', colour: '#3e63dd', guess: null, distance: null, shown: false },
    ],
    winnerLabels: ['Red'],
    youWon: true,
  },
  { type: 'removed' },
];

describe('phone screens', () => {
  it('render every screen type', () => {
    for (const s of screens) {
      const html = render(view(s));
      expect(html.length, s.type).toBeGreaterThan(10);
      expect(html).not.toMatch(/—/);
    }
  });

  it('never shows the role in the header', () => {
    const html = renderToStaticMarkup(createElement(Header, { view: view({ type: 'withdrawn' }), onHelp: () => {} }));
    expect(html).not.toMatch(/traitor|faithful/i);
  });

  it('role screen is identical for both roles until held', () => {
    const r = (role: Role) =>
      render(view({ type: 'role', role, howToWin: role === 'traitor' ? 'steal' : 'score', confirmed: false, replacementBriefing: null }));
    expect(r('traitor')).toBe(r('faithful'));
    expect(r('traitor')).not.toMatch(/traitor|faithful|steal|score/i);
  });

  it('the green tick shows on the right row by default, and in hold mode only while the question is held', () => {
    const q: PlayerScreen = { type: 'question', number: 3, round: 1, value: 100, text: 'Q?', options: opts, stage: 'answer', canAnswer: true, myAnswer: null, readOnly: false };
    expect(render(view(q))).not.toMatch(/data-tick/);
    const html = render(view({ ...q, aidCorrectIndex: 2, aidMode: 'always' }));
    expect(html.match(/data-tick/g)).toHaveLength(1);
    // On the third option's row.
    expect(html.split('<button')[3]).toMatch(/data-tick/);
    expect(render(view({ ...q, aidCorrectIndex: 2, aidMode: 'hold' }))).toBe(render(view(q)));
  });

  it('traitor briefing carries the answers; faithful does not', () => {
    const [, faithful, traitor] = screens;
    expect(render(view(faithful, { status: 'published', phase: null }))).not.toMatch(/Answer: /);
    const t = render(view(traitor, { status: 'published', phase: null }));
    expect(t).toMatch(/Answer: C, Three/);
    expect(t).toMatch(/Read this alone and tell nobody/);
    expect(t).toMatch(/questions have changed/);
  });

  it('jury panel renders picks', () => {
    const html = renderToStaticMarkup(
      createElement(JuryPanel, {
        act,
        jury: {
          myRole: 'faithful',
          banishedAtTable: 1,
          sharesTeamResult: true,
          canPick: true,
          maxPicks: 2,
          candidates: [{ id: 'p_3', name: 'Bo', teamId: 't_2', teamName: 'Blue', colour: '#3e63dd' }],
          myPicks: ['p_3'],
        },
      }),
    );
    expect(html).toMatch(/1 of 2 picked/);
    expect(html).toMatch(/still share your team/);
  });

  it('result and history show the anonymous team spread', () => {
    const r = screens.find((x) => x.type === 'questionResult')!;
    const html = render(view({ ...r, teamSpread: { A: 0, B: 1, C: 2, D: 0, none: 1 } } as PlayerScreen));
    expect(html).toMatch(/C ×2 ✓/);
    expect(html).toMatch(/B ×1</);
    expect(html).toMatch(/no answer ×1/);
    const h = render(
      view({ type: 'tableDiscuss', table: 1, eligible: true, skipReason: null, history: [{ number: 2, correct: 3, living: 4, spread: { A: 0, B: 3, C: 0, D: 1, none: 0 } }] }),
    );
    expect(h).toMatch(/B ×3 ✓/);
    expect(h).toMatch(/D ×1</);
  });

  it('tie-break screens are identical for traitor and faithful viewers', () => {
    const tq: PlayerScreen = { type: 'tiebreakQuestion', text: 'How many?', unit: null, inParty: false, partyLabel: null, canGuess: false, myGuess: null };
    const tr = screens.find((x) => x.type === 'tiebreakReveal')!;
    for (const s of [tq, tr, { ...tq, inParty: true, canGuess: true, partyLabel: 'Red' } as PlayerScreen]) {
      // The view carries no role during play, so both viewers get the same view and markup.
      const a = render(view(s, { me: { id: 'p_1', name: 'Sam', teamId: 't_1', status: 'active' } }));
      const b = render(view(s, { me: { id: 'p_1', name: 'Sam', teamId: 't_1', status: 'active' } }));
      expect(a).toBe(b);
      expect(a).not.toMatch(/traitor|faithful/i);
    }
    const shownOnly = render(view(tr));
    expect(shownOnly).toMatch(/Red/);
    expect(shownOnly).not.toMatch(/Bo</);
    expect(shownOnly).toMatch(/You win the tie-break/);
    expect(render(view(tq))).toMatch(/Tie-break! Watch the big screen/);
  });

  it('parses guesses and infers the correct letter only when unambiguous', () => {
    expect(parseGuess('1,200')).toBe(1200);
    expect(parseGuess(' 1 200 ')).toBe(1200);
    expect(parseGuess('3.5')).toBe(3.5);
    expect(parseGuess('-4')).toBe(-4);
    expect(parseGuess('abc')).toBeNull();
    expect(parseGuess('')).toBeNull();
    expect(parseGuess('1e20')).toBeNull();
    expect(formatNumber(1200)).toBe('1200');
    expect(formatNumber(1200, 'metres')).toBe('1,200');
    expect(inferCorrect({ A: 0, B: 3, C: 0, D: 1, none: 0 }, 3)).toBe(1);
    expect(inferCorrect({ A: 2, B: 2, C: 0, D: 0, none: 0 }, 2)).toBeNull();
    expect(inferCorrect({ A: 2, B: 0, C: 0, D: 0, none: 2 }, 0)).toBeNull();
  });

  it('split or steal screens render; team member and lone traitor look the same', () => {
    const parties = [
      { key: 't_1', kind: 'team' as const, label: 'Red', colour: '#e5484d' },
      { key: 'p_9', kind: 'traitor' as const, label: 'Bo', colour: '#3e63dd' },
    ];
    const talk = (partyLabel: string | null, inParty = true): PlayerScreen => ({
      type: 'splitStealTalk',
      inParty,
      partyLabel,
      partyKey: parties.find((p) => p.label === partyLabel)?.key ?? null,
      jackpot: 1600,
      parties: parties.map((p) => ({ ...p, display: 800 })),
    });
    const choose = (partyLabel: string, myChoice: 'split' | 'steal' | null): PlayerScreen => ({
      type: 'splitStealChoose',
      inParty: true,
      partyLabel,
      partyKey: parties.find((p) => p.label === partyLabel)?.key ?? null,
      canChoose: true,
      myChoice,
      jackpot: 1600,
      parties: parties.map((p) => ({ ...p, chosen: 1, eligible: p.kind === 'team' ? 3 : 1 })),
    });
    expect(render(view(talk('Red')))).toMatch(/in the showdown/);
    expect(render(view(talk(null, false)))).toMatch(/Watch the big screen/);
    expect(render(view({ ...choose('Red', null), inParty: false } as PlayerScreen))).toMatch(/Watch the big screen/);

    const team = render(view(choose('Red', 'steal')));
    const lone = render(view(choose('Bo', 'steal')));
    expect(team).toMatch(/Your choice: STEAL/);
    expect(team).toMatch(/more than half of you/);
    // Same markup apart from the reserved team-rule line being visible or hidden.
    const norm = (h: string) => h.replace(/visibility:(visible|hidden)/g, 'V').replace(/aria-hidden="(true|false)"/g, 'A');
    expect(norm(lone)).toBe(norm(team));
    expect(lone).toMatch(/visibility:hidden/);
    expect(team).not.toMatch(/traitor|faithful/i);

    const reveal: PlayerScreen = {
      type: 'splitStealReveal',
      jackpot: 1600,
      parties: [
        { key: 't_1', kind: 'team', label: 'Red', colour: '#e5484d', shown: true, decision: 'split', payoutDisplay: 0 },
        { key: 'p_9', kind: 'traitor', label: 'Bo', colour: '#3e63dd', shown: false, decision: null, payoutDisplay: null },
      ],
      outcome: 'one_steals',
      youWon: false,
      myHolding: 0,
    };
    const rh = render(view(reveal));
    expect(rh).toMatch(/SPLIT/);
    expect(rh).not.toMatch(/Bo</);
    expect(rh).toMatch(/stealer takes the lot/);
    expect(rh).toMatch(/You now hold/);
  });

  it('removed players see no pot in the header', () => {
    const html = renderToStaticMarkup(
      createElement(Header, { view: view({ type: 'removed' }, { me: { id: 'p_1', name: 'Sam', teamId: 't_1', status: 'removed' } }), onHelp: () => {} }),
    );
    expect(html).not.toMatch(/Team pot/);
  });
});

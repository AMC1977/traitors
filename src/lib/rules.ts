import type { GameState, RulesNumbers, RulesTemplate } from '@/lib/types';
import { SLOT_COUNT } from '@/lib/types';
import { DEFAULT_SETTINGS } from '@/lib/engine/defaults';
import { effectiveTeamCount, effectiveTraitorCount, teamSize, traitorCap } from '@/lib/engine/setup';

/** SPEC section 5 default wording, with session numbers as placeholders. */
export const DEFAULT_RULES_TEMPLATE: RulesTemplate = {
  sections: [
    {
      title: 'How to play',
      items: [
        "You are in a team. Answer questions on your phone to build your team's pot.",
        'There are {traitors} traitors. {traitorKnowledge} {traitorSpread}',
        'Traitors do not know each other.',
        'There are {questions} questions in three rounds, the last worth {round3Multiplier}x. For each question your team has {discussSeconds} seconds to talk it over, and {answerSeconds} more to answer in secret. You can answer at any point and change your mind until time runs out. Your answer is your own. You do not have to follow the team.',
        'After each question the screen shows how many of your team got it right. It never shows who.',
        'After rounds 1 and 2 your team votes. Everyone must vote, and one teammate is banished. Run out of time and the game votes for you at random. If the vote is tied twice, the game picks between the tied players at random. A banished player\'s role is revealed to the room.',
        'Banished players stop answering, so every banishment costs your team points.',
        '{catchBonusLine}',
        'After round 3 your team chooses: end the game, or banish one more.',
      ],
    },
    {
      title: 'How to win',
      items: [
        'If your team finishes with no traitor in it, you keep your pot.',
        'If a traitor is still in your team at the end, they take the whole pot and the rest of you get nothing.',
        'The biggest pot wins, whether a team holds it or a traitor does.',
        'If you are faithful: score well, and find your traitor before the end.',
        'If you are a traitor: help the pot grow, and do not get caught. {tickLine} If you are banished at a round table, you secretly name a successor.',
        'If you are banished: you join the jury. Name the traitors correctly and you win best detective.',
      ],
    },
    {
      title: 'House rules',
      items: [
        'Keep your phone to yourself and your eyes off other people\'s.',
        'Lying about your answers is allowed. Showing your screen as proof is not.',
        "The games master's decision is final.",
      ],
    },
  ],
};

/**
 * MODIFICATIONS 7: when every valid draw gives each team exactly its cap (two teams of four with
 * two traitors, for example), "your team might have none" is false, so the rules say so.
 */
export function traitorSpread(state: GameState): 'free' | 'forced_one' | 'forced_mixed' {
  if (state.settings.mode === 'house' || state.teams.length === 0) return 'free';
  const k = state.publicTraitorCount ?? effectiveTraitorCount(state);
  const caps = state.teams.map((t) => traitorCap(teamSize(state, t.id)));
  if (caps.reduce((a, b) => a + b, 0) !== k || caps.some((c) => c === 0)) return 'free';
  return caps.every((c) => c === 1) ? 'forced_one' : 'forced_mixed';
}

/** SPEC 9 house rules wording, with session numbers as placeholders. */
export const DEFAULT_HOUSE_RULES_TEMPLATE: RulesTemplate = {
  sections: [
    {
      title: 'How to play',
      items: [
        'Everyone plays at one table and builds one pot by answering questions on your phone.',
        '{traitorsHouse} You will be told how many. They do not know each other.',
        'Before each round there is a {eyesDownSeconds}-second "eyes down". Everyone studies the coming questions on their own phone. The traitors\' phones also show the answers.',
        'For each question the table has {discussSeconds} seconds to talk it over, and {answerSeconds} more to answer in secret. You can answer at any point and change your mind until time runs out. Your answer is your own.',
        'After each question the screen shows how many of you got it right. It never shows who.',
        'After rounds 1 and 2 the table votes. Everyone must vote, and one player is banished. Run out of time and the game votes for you at random. If the vote is tied twice, the game picks between the tied players at random. A banished player\'s role is revealed.',
        'Banished players stop answering, so every banishment makes the target harder to reach.',
        'After round 3 the table chooses: end the game, or banish one more.',
      ],
    },
    {
      title: 'How to win',
      items: [
        'The pot must reach {potTarget}. If it falls short, everybody loses, traitors included.',
        'If the pot reaches {potTarget} and a traitor is still at the table, the traitors take it all.',
        'If the pot reaches {potTarget} and every traitor has been banished, the faithful share it.',
        'If you are faithful: use what the traitors know, then find them before the end.',
        'If you are a traitor: help the pot reach the target, and do not get caught. {tickLine} If you are the last traitor left and are banished at a round table, you secretly name a successor.',
        'If you are banished: turn detective. Name the traitors correctly and you win best detective.',
      ],
    },
    {
      title: 'House rules',
      items: [
        'During eyes down, keep your eyes on your own phone.',
        'Lying about your answers is allowed. Showing your screen as proof is not.',
        'The host is playing too and knows nothing you do not.',
      ],
    },
  ],
};

/** The default template for a session's mode. */
export function defaultRulesFor(state: GameState | null): RulesTemplate {
  return state?.settings.mode === 'house' ? DEFAULT_HOUSE_RULES_TEMPLATE : DEFAULT_RULES_TEMPLATE;
}

/** Numbers for the rules text. null = generic page (defaults, traitors 0 = "2 to 4"). */
export function rulesNumbers(state: GameState | null): RulesNumbers {
  const s = state?.settings ?? DEFAULT_SETTINGS;
  return {
    // A house table's count depends on who turns up, so before START it reads "one or two".
    traitors: state ? state.publicTraitorCount ?? (state.settings.mode === 'house' ? 0 : effectiveTraitorCount(state)) : 0,
    teams: state ? (state.teams.length || effectiveTeamCount(state)) : 0,
    questions: SLOT_COUNT,
    discussSeconds: s.discussSeconds,
    answerSeconds: s.answerSeconds,
    revealSeconds: s.revealSeconds,
    tableDiscussSeconds: s.tableDiscussSeconds,
    voteSeconds: s.voteSeconds,
    revoteSeconds: s.revoteSeconds,
    finalDecisionSeconds: s.finalDecisionSeconds,
    round3Multiplier: s.round3Multiplier,
    mode: s.mode ?? 'teams',
    traitorSpread: state ? traitorSpread(state) : null,
    traitorCatchBonus: s.traitorCatchBonus ?? 0,
    briefingMode: s.briefingMode ?? 'advance',
    traitorTick: s.traitorTick ?? 'always',
    potTarget: s.potTarget ?? 550,
    eyesDownSeconds: s.eyesDownSeconds ?? 45,
  };
}

function value(key: keyof RulesNumbers, n: RulesNumbers): string {
  const v = n[key];
  if (key === 'traitors' && v === 0) return n.mode === 'house' ? '1 or 2' : '2 to 4';
  if (key === 'teams' && v === 0) return '2 or 3';
  return String(v);
}

/** Replace {placeholders} in every title and item. Unknown placeholders are left as written. */
export function renderRules(template: RulesTemplate, numbers: RulesNumbers): RulesTemplate {
  const sub = (text: string) =>
    text
      .replace(/\{(\w+)\}/g, (m, key: string) => {
      if (key === 'traitorKnowledge') {
        return numbers.briefingMode === 'eyes_down'
          ? `Before each round there is a ${numbers.eyesDownSeconds ?? 45}-second "eyes down": everyone studies the questions, and the traitors' phones also show the answers.`
          : 'They already know every answer.';
      }
      if (key === 'catchBonusLine') {
        const n = numbers.traitorCatchBonus ?? 0;
        return n > 0 ? `Catch a traitor and your team gets ${n} bonus points.` : '';
      }
      if (key === 'tickLine') {
        const tick = numbers.traitorTick ?? 'always';
        if (tick === 'off') return '';
        return tick === 'hold' ? 'Hold the question to see a small green tick on the right answer.' : 'A small green tick marks the right answer on your phone.';
      }
      if (key === 'traitorSpread') {
        const spread = numbers.traitorSpread;
        if (spread === 'forced_one') return 'With teams this size, every team has exactly one.';
        if (spread === 'forced_mixed') return 'With teams this size, every team has at least one.';
        return 'You are not told which teams they are in, and your team might have none.';
      }
      if (key === 'traitorsHouse') {
        const t = numbers.traitors;
        return t === 0 ? 'One or two of you are traitors.' : t === 1 ? 'One of you is a traitor.' : `${t} of you are traitors.`;
      }
      return key in numbers ? value(key as keyof RulesNumbers, numbers) : m;
    })
      .replace(/ {2,}/g, ' ');
  return {
    // A line that renders empty (a switched-off rule) is left out.
    sections: template.sections.map((sec) => ({ title: sub(sec.title), items: sec.items.map(sub).filter((i) => i.trim() !== '') })),
  };
}

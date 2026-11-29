import type { GameState, RulesNumbers, RulesTemplate } from '@/lib/types';
import { SLOT_COUNT } from '@/lib/types';
import { DEFAULT_SETTINGS } from '@/lib/engine/defaults';
import { effectiveTeamCount, effectiveTraitorCount } from '@/lib/engine/setup';

/** SPEC section 5 default wording, with session numbers as placeholders. */
export const DEFAULT_RULES_TEMPLATE: RulesTemplate = {
  sections: [
    {
      title: 'How to play',
      items: [
        "You are in a team. Answer questions on your phone to build your team's pot.",
        'There are {traitors} traitors. They already know every answer. You are not told which teams they are in, and your team might have none.',
        'Traitors do not know each other.',
        'There are {questions} questions in three rounds, the last worth {round3Multiplier}x. For each question your team has {discussSeconds} seconds to talk it over, then {answerSeconds} seconds to answer in secret. Your answer is your own. You do not have to follow the team.',
        'After each question the screen shows how many of your team got it right. It never shows who.',
        'After rounds 1 and 2 your team votes. Banish one teammate or vote for nobody. A banished player\'s role is revealed to the room.',
        'Banished players stop answering, so every banishment costs your team points.',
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
        'If you are a traitor: help the pot grow, and do not get caught.',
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

/** Numbers for the rules text. null = generic page (defaults, traitors 0 = "2 to 4"). */
export function rulesNumbers(state: GameState | null): RulesNumbers {
  const s = state?.settings ?? DEFAULT_SETTINGS;
  return {
    traitors: state ? state.publicTraitorCount ?? effectiveTraitorCount(state) : 0,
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
  };
}

function value(key: keyof RulesNumbers, n: RulesNumbers): string {
  const v = n[key];
  if (key === 'traitors' && v === 0) return '2 to 4';
  if (key === 'teams' && v === 0) return '2 or 3';
  return String(v);
}

/** Replace {placeholders} in every title and item. Unknown placeholders are left as written. */
export function renderRules(template: RulesTemplate, numbers: RulesNumbers): RulesTemplate {
  const sub = (text: string) =>
    text.replace(/\{(\w+)\}/g, (m, key: string) => (key in numbers ? value(key as keyof RulesNumbers, numbers) : m));
  return {
    sections: template.sections.map((sec) => ({ title: sub(sec.title), items: sec.items.map(sub) })),
  };
}

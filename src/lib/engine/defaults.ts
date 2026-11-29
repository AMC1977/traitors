import type { Settings } from '@/lib/types';

export const DEFAULT_SETTINGS: Settings = {
  teamCount: null,
  traitorCount: null,
  briefingSeconds: 120,
  rolesSeconds: 60,
  nextUpSeconds: 5,
  discussSeconds: 40,
  answerSeconds: 15,
  revealSeconds: 15,
  tableDiscussSeconds: 120,
  finalDiscussSeconds: 60,
  voteSeconds: 30,
  revoteSeconds: 20,
  finalDecisionSeconds: 20,
  revealBeatSeconds: 6,
  finaleBeatSeconds: 10,
  baseQuestionValue: 100,
  round3Multiplier: 2,
  autoRun: true,
  manualReveals: false,
  answerAid: false,
  soundOn: true,
  lobbyBudgetSeconds: 180,
  targetRunMinutes: 30,
};

export function defaultSettings(): Settings {
  return { ...DEFAULT_SETTINGS };
}

export const TEAM_DEFAULTS: readonly { name: string; colour: string }[] = [
  { name: 'Red', colour: '#e5484d' },
  { name: 'Blue', colour: '#3e63dd' },
  { name: 'Green', colour: '#30a46c' },
];

export const BOT_NAMES: readonly string[] = [
  'Holly', 'Ivy', 'Noel', 'Carol', 'Gabriel', 'Rudy', 'Jack', 'Belle', 'Nick', 'Eve', 'Joy', 'Star',
  'Frost', 'Robin', 'Angel', 'Comet', 'Cupid', 'Dasher', 'Ginger', 'Clove', 'Jingle', 'Merry', 'Pine', 'Snow',
];

export const JOIN_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/** Question indices that end a round, mapped to the table that follows. */
export const ROUND_END: Record<number, 1 | 2 | 3> = { 3: 1, 7: 2, 10: 3 };
export const ROUND_FIRST_Q: Record<1 | 2 | 3, number> = { 1: 0, 2: 4, 3: 8 };
export const ROUND_QUESTION_COUNT: Record<1 | 2 | 3, number> = { 1: 4, 2: 4, 3: 3 };

export const CONNECTED_MS = 40_000;
export const PRESENCE_WRITE_MS = 15_000;

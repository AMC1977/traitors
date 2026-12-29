import type { Settings } from '@/lib/types';

export const DEFAULT_SETTINGS: Settings = {
  teamCount: null,
  traitorCount: null,
  briefingSeconds: 120,
  rolesSeconds: 60,
  nextUpSeconds: 5,
  discussSeconds: 30,
  answerSeconds: 15,
  revealSeconds: 15,
  tableDiscussSeconds: 180,
  finalDiscussSeconds: 120,
  voteSeconds: 30,
  revoteSeconds: 20,
  finalDecisionSeconds: 20,
  revealBeatSeconds: 6,
  finaleBeatSeconds: 10,
  tiebreakSeconds: 30,
  tieMode: 'split_steal',
  splitStealTalkSeconds: 75,
  splitStealChooseSeconds: 15,
  baseQuestionValue: 100,
  round3Multiplier: 2,
  autoRun: true,
  manualReveals: false,
  traitorTick: 'always',
  soundOn: true,
  lobbyBudgetSeconds: 180,
  // 32:50 nominal for 8 players. Each round table that catches a traitor adds a 20 s successor step.
  targetRunMinutes: 33,
  traitorCatchBonus: 150,
  voteGraceSeconds: 20,
  successorSeconds: 20,
  round3DiscussSeconds: 45,
  roleCheckSeconds: 15,
  briefingMode: 'advance',
};

/** House party defaults, applied over DEFAULT_SETTINGS at creation (TECH_SPEC 17.1). */
export const HOUSE_SETTINGS: Partial<Settings> = {
  mode: 'house',
  // Shortened 28 Dec: on Christmas Day tables had decided long before 60 s, and hosts cut five of six round tables short.
  discussSeconds: 40,
  tableDiscussSeconds: 60,
  finalDiscussSeconds: 60,
  eyesDownSeconds: 45,
  potTarget: 550,
  familySafeOnly: true,
  lobbyBudgetSeconds: 120,
  // 22 minutes nominal for 5 players, 26 to 27 for 7 or 8.
  targetRunMinutes: 26,
  round3DiscussSeconds: 40,
};

export const HOUSE_TEAM = { name: 'Table', colour: '#c9a227' } as const;
export const HOUSE_MIN_PLAYERS = 5;
export const HOUSE_MAX_PLAYERS = 8;
export const HOUSE_NAME_MAX = 40;

/** Traitors at a house table: 1 for 5 players, 2 for 6 to 8. */
export function houseTraitorCount(players: number): number {
  return players <= 5 ? 1 : 2;
}

/** Short timers for a quick rehearsal run-through (about 9 minutes from START). */
export const QUICK_REHEARSAL_SETTINGS: Partial<Settings> = {
  briefingSeconds: 15,
  rolesSeconds: 15,
  nextUpSeconds: 3,
  discussSeconds: 10,
  answerSeconds: 10,
  revealSeconds: 6,
  tableDiscussSeconds: 15,
  finalDiscussSeconds: 10,
  voteSeconds: 15,
  revoteSeconds: 10,
  finalDecisionSeconds: 10,
  revealBeatSeconds: 3,
  finaleBeatSeconds: 3,
  lobbyBudgetSeconds: 30,
  splitStealTalkSeconds: 20,
  splitStealChooseSeconds: 10,
  tiebreakSeconds: 15,
  eyesDownSeconds: 10,
  round3DiscussSeconds: 12,
  roleCheckSeconds: 6,
  voteGraceSeconds: 8,
  successorSeconds: 8,
};

export function defaultSettings(mode: 'teams' | 'house' = 'teams'): Settings {
  return mode === 'house' ? { ...DEFAULT_SETTINGS, ...HOUSE_SETTINGS } : { ...DEFAULT_SETTINGS };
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

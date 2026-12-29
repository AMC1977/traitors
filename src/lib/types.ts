/**
 * Shared contracts for The Traitors Quiz.
 *
 * FROZEN. Owned by the specification agent. Build agents A, B and C import from
 * here and must not edit this file. If something is missing, add a local type in
 * your own module and record it for the merge.
 *
 * Conventions
 * - All times are epoch milliseconds (`Ms`) on the SERVER clock.
 * - Ids are opaque strings. Player ids start `p_`, team ids `t_`, question ids
 *   `q_`, session ids `s_`, join requests `j_`, question sets `qs_`.
 * - "Living" means `Player.status === 'active'`.
 * - Every view carries `rev` (state revision, for `?since=` polling) and
 *   `serverNow` (for clock-drift correction). See TECH_SPEC section 7.
 */

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

/** Epoch milliseconds, server clock. */
export type Ms = number;

/** Injected randomness: returns a float in [0, 1). */
export type Rng = () => number;

/** Exact non-negative fraction. Invariant: den > 0, gcd(num, den) === 1, 0/1 for zero. */
export interface Fraction {
  num: number;
  den: number;
}

export type Role = 'faithful' | 'traitor';

/**
 * active: living, answers and votes.
 * banished: voted out at a round table (role is revealed on the ROLE beat).
 * removed: left the party; counts as banished for scoring, role never revealed, not on the jury.
 * watcher: added late after question 1 opened; watches only, never scores, votes or holds points.
 */
export type PlayerStatus = 'active' | 'banished' | 'removed' | 'watcher';

/** Session lifecycle (coarse). See TECH_SPEC section 4.1. */
export type SessionStatus = 'setup' | 'published' | 'lobby' | 'in_game' | 'ended';

/** Game phase (fine). `null` while status is setup or published. */
export type Phase =
  | 'LOBBY'
  | 'BRIEFING'
  | 'ROLES'
  | 'NEXT_UP'
  /** House only: everyone studies the coming round; traitors' phones mark the answers while held. */
  | 'EYES_DOWN'
  | 'QUESTION_DISCUSS'
  | 'QUESTION_ANSWER'
  | 'QUESTION_REVEAL'
  | 'TABLE_DISCUSS'
  | 'TABLE_VOTE'
  | 'TABLE_REVOTE'
  /** A vote or revote ran out of time with votes missing: the big screen names who, then the game votes for them. */
  | 'VOTE_GRACE'
  | 'TABLE_REVEAL'
  /** Tables 1-2, a traitor was banished and a later vote is still possible: they secretly name a successor. */
  | 'TABLE_SUCCESSOR'
  /** Tables 1-2: every living player can check their role (how a successor finds out). */
  | 'ROLE_CHECK'
  | 'FINAL_DECISION'
  | 'FINAL_DECISION_REVEAL'
  | 'FINALE'
  /** Tie for first place only: tied parties enter a number (after the LEADERBOARD beat). */
  | 'TIEBREAK_QUESTION'
  /** Beats: ANSWER, one GUESS per tied party, WINNER. Then FINALE resumes at its WINNER beat. */
  | 'TIEBREAK_REVEAL'
  /** Split or steal (2-3 parties tied for first, tieMode 'split_steal'): parties talk out loud. */
  | 'SPLITSTEAL_TALK'
  /** Each eligible player secretly chooses split or steal. */
  | 'SPLITSTEAL_CHOOSE'
  /** Beats: JACKPOT, one CHOICE per party (leaderboard order), OUTCOME. Then WINNER/DETECTIVE (or the number tie-break if the crown passes to a tie). */
  | 'SPLITSTEAL_REVEAL'
  | 'ENDED';

export type RoundNo = 1 | 2 | 3;
/** 'teams' = the work-party game (SPEC 1-8). 'house' = one table of 5-8 with a playing host (SPEC 9). */
export type GameMode = 'teams' | 'house';
/** Theme label that marks a question suitable for a family table. */
export const FAMILY_SAFE = 'family-safe';
/** Theme on Christmas questions (the starter bank uses it). */
export const CHRISTMAS = 'christmas';
/** Round tables: 1 after round 1, 2 after round 2, 3 = the final vote after round 3. */
export type TableNo = 1 | 2 | 3;
export type OptionIndex = 0 | 1 | 2 | 3;
export type QuestionTag = 'knowable' | 'unknowable';
/** Option letters in display order. */
export const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

/** The "nobody" vote target. */
export const NOBODY = 'nobody' as const;
/** A vote target: a player id or NOBODY. */
export type VoteTarget = string;
export type VoteStage = 'main' | 'revote';
export type FinalChoice = 'end' | 'banish';

/** Number of question slots in a session and their round mapping (slots 0-3 R1, 4-7 R2, 8-10 R3). */
export const SLOT_COUNT = 11;
export const SLOT_ROUNDS: readonly RoundNo[] = [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3];

/** Who performed an action, for the event log. */
export type Actor = 'host' | 'system' | 'bot' | `player:${string}`;

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export interface Settings {
  /** null = default from player count (8-11: 2, 12-24: 3). Editable in setup only. */
  teamCount: 2 | 3 | null;
  /** null = default from player count (8-11: 2, 12-15: 3, 16-24: 4). Editable in setup only. */
  traitorCount: 2 | 3 | 4 | null;

  /** Timers, seconds. Editable until ENDED; a change applies from the next phase/beat entered. */
  briefingSeconds: number; // 120
  rolesSeconds: number; // 60
  nextUpSeconds: number; // 5
  discussSeconds: number; // 40
  answerSeconds: number; // 15
  revealSeconds: number; // 15
  tableDiscussSeconds: number; // 120 (tables 1 and 2)
  finalDiscussSeconds: number; // 60 (table 3 discussion before FINAL_DECISION)
  voteSeconds: number; // 30
  revoteSeconds: number; // 20
  finalDecisionSeconds: number; // 20
  /** One TABLE_REVEAL beat; FINAL_DECISION_REVEAL lasts 2 beats. */
  revealBeatSeconds: number; // 6
  /** One FINALE beat unit (INTRO = 2 units, LEADERBOARD = 3 units, others 1). */
  finaleBeatSeconds: number; // 10
  /** Tie-break question window (only when first place is tied). */
  tiebreakSeconds: number; // 30
  /** How a tie for first is settled: split-or-steal showdown (2-3 parties) or the number question. */
  tieMode: 'split_steal' | 'number'; // 'split_steal'
  /** Split or steal: talking time, then the secret choice window. */
  splitStealTalkSeconds: number; // 75
  splitStealChooseSeconds: number; // 15

  /** Points for a round 1/2 question. Setup only. */
  baseQuestionValue: number; // 100
  /** Round 3 value = base * multiplier. Setup only. */
  round3Multiplier: number; // 2

  /** Phases advance on their timers. Off: every phase/beat waits for `next`. */
  autoRun: boolean; // true
  /** Reveal beats (TABLE_REVEAL, FINAL_DECISION_REVEAL, FINALE) wait for `next`. */
  manualReveals: boolean; // false
  /**
   * The green tick on a living traitor's phone beside the correct option: 'always' while the
   * question is on screen, 'hold' only while the question is held, 'off' never. Absent = 'always'.
   */
  traitorTick?: 'always' | 'hold' | 'off'; // 'always'
  /** Big screen plays sound effects. */
  soundOn: boolean; // true

  /** Planning allowance for the (untimed) lobby, counted in the run length. */
  lobbyBudgetSeconds: number; // 180
  /** Coach target for the whole run (lobby allowance + START..ENDED). */
  targetRunMinutes: number; // 30

  /** Fixed at creation. Absent in older sessions = 'teams'. */
  mode?: GameMode;
  /** House: the pot must reach this to produce a winner. */
  potTarget?: number; // 550
  /** House: EYES_DOWN length. */
  eyesDownSeconds?: number; // 45
  /** House blind draw: family-safe questions only. */
  familySafeOnly?: boolean; // true
  /** Blind draw and auto-fill: include Christmas-themed questions. Absent = true. */
  christmasQuestions?: boolean; // true

  /** Teams (MODIFICATIONS 1): points added to a team's pot when it banishes a traitor. 0 = off. */
  traitorCatchBonus?: number; // 150
  /** Extra time for players who have not voted, before the game votes for them. Absent = 20. */
  voteGraceSeconds?: number; // 20
  /** Time a banished traitor has to name a successor. Absent = 20. */
  successorSeconds?: number; // 20
  /** Round 3 question discussion (MODIFICATIONS 10). Absent = discussSeconds. */
  round3DiscussSeconds?: number; // teams 45, house 60
  /** ROLE_CHECK after round tables 1 and 2. Absent = 15. */
  roleCheckSeconds?: number; // 15
  /**
   * Teams (MODIFICATIONS 4): 'advance' = roles drawn at publish, traitors read the answers in their
   * briefing link; 'eyes_down' = roles drawn at START and traitors see each round's answers in an
   * EYES_DOWN step before it, as in house parties. Fixed once the briefings are published.
   */
  briefingMode?: 'advance' | 'eyes_down'; // 'advance'
}

/** Settings keys that are timers (seconds) and may be changed by a coach timing fix. */
export type TimerSettingKey =
  | 'briefingSeconds'
  | 'rolesSeconds'
  | 'nextUpSeconds'
  | 'discussSeconds'
  | 'answerSeconds'
  | 'revealSeconds'
  | 'tableDiscussSeconds'
  | 'finalDiscussSeconds'
  | 'voteSeconds'
  | 'revoteSeconds'
  | 'finalDecisionSeconds'
  | 'revealBeatSeconds'
  | 'finaleBeatSeconds'
  | 'eyesDownSeconds'
  | 'round3DiscussSeconds'
  | 'roleCheckSeconds'
  | 'voteGraceSeconds'
  | 'successorSeconds';

// ---------------------------------------------------------------------------
// Questions
// ---------------------------------------------------------------------------

export interface Question {
  id: string;
  /** <= 120 chars recommended. */
  text: string;
  /** Exactly four options in authoring order. <= 40 chars recommended. */
  options: [string, string, string, string];
  /** Index into `options` (authoring order). */
  correctIndex: OptionIndex;
  tag: QuestionTag;
  /** Free-form lower-case theme labels, e.g. ['christmas', 'food']. */
  themes: string[];
  /** One line for the reveal, or null. */
  funFact: string | null;
}

/** Question as submitted by the console; id omitted = new question. */
export type QuestionInput = Omit<Question, 'id'> & { id?: string };

export interface QuestionSet {
  id: string;
  name: string;
  questions: Question[];
  updatedAt: Ms;
  /** The built-in starter set (id 'starter') is read-only; duplicate it to edit. */
  readOnly: boolean;
  /** House sealed set (id 'sealed_<code>'). Never listed or readable through the console. SERVER ONLY. */
  sealed?: SealedMeta | null;
}

/** SERVER ONLY. */
export interface SealedMeta {
  code: string;
  /** SHA-256 hex of the author's edit key. */
  editKeyHash: string;
  createdAt: Ms;
}

export interface QuestionSetSummary {
  id: string;
  name: string;
  count: number;
  knowableCount: number;
  christmasCount: number;
  updatedAt: Ms;
  readOnly: boolean;
}

/**
 * A question as played: frozen at publish with options in their per-session
 * shuffled order. SERVER/HOST ONLY (contains correctIndex).
 */
export interface PlayQuestion {
  /** 0..10, play order. */
  index: number;
  round: RoundNo;
  questionId: string;
  text: string;
  /** Shuffled display order, identical for every player. */
  options: [string, string, string, string];
  /** Index into the shuffled `options`. */
  correctIndex: OptionIndex;
  tag: QuestionTag;
  funFact: string | null;
  /** Points value (base, or base * round3Multiplier in round 3). */
  value: number;
  /** Hash of text + sorted options + correct option text; used to keep shuffles stable across republish. */
  contentHash: string;
}

// ---------------------------------------------------------------------------
// Roster
// ---------------------------------------------------------------------------

export interface Player {
  id: string;
  name: string;
  teamId: string;
  /** null until roles are drawn at first publish. Late arrivals are 'faithful'. */
  role: Role | null;
  status: PlayerStatus;
  /** Secret personal-link token. Created at first publish (or when added after publish); never changes. */
  token: string | null;
  /** First time the personal link was opened while status was 'published'. */
  briefingOpenedAt: Ms | null;
  /** First successful device claim. */
  joinedAt: Ms | null;
  /** Last authenticated request from the active device (written at most every 15 s). */
  lastSeenAt: Ms | null;
  /** The device currently allowed to act for this player. */
  activeDeviceId: string | null;
  /** When the player pressed "got it" in ROLES. */
  roleConfirmedAt: Ms | null;
  /** When this player's role became public (ROLE beat of their banishment, or VERDICT beat in the finale). */
  roleRevealedAt: Ms | null;
  banishedAtTable: TableNo | null;
  banishedAt: Ms | null;
  removedAt: Ms | null;
  /** Added after the briefings were published. */
  addedLate: boolean;
  /** Appointed by the host to replace a missing traitor. Sees the briefing in ROLES. */
  replacementTraitor: boolean;
  /** Rehearsal bot. A bot steps aside while a real device has claimed it in the last 30 s. */
  isBot: boolean;
  /** House: the one player who hosts from their phone. */
  isHost?: boolean;
  /** Became a traitor during play: named as a successor by a banished traitor. */
  recruitedAt?: Ms | null;
  /** The banished traitor who named them. */
  successorOf?: string | null;
  /**
   * Rehearsal only: the simulated player acts by itself in tick. Absent = true for bots.
   * Set false by `set_auto_play`, or automatically when the player's own phone acts.
   */
  autoPlay?: boolean;
}

export interface Team {
  id: string;
  name: string;
  /** CSS hex colour, e.g. '#e5484d'. */
  colour: string;
  /**
   * Frozen when question 1 opens (count of 'active' members then). null before.
   * Before freezing, views report the current count of non-removed, non-watcher members.
   */
  startingSize: number | null;
  pot: Fraction;
}

// ---------------------------------------------------------------------------
// Actions recorded in state
// ---------------------------------------------------------------------------

/** SERVER/HOST ONLY. One per (player, question); upserted while the window is open. */
export interface Answer {
  playerId: string;
  questionIndex: number;
  option: OptionIndex;
  at: Ms;
  /** When they first answered this question (`at` moves with every change of mind). Absent = `at`. The answer step ends early on the last first answer only. */
  firstAt?: Ms;
  correct: boolean;
  /** Client tap counter of the stored input (absent = 0). Compared only with inputs from the same device. */
  seq?: number;
  /** Device that sent the stored input (seq counters are per device). */
  deviceId?: string | null;
  /** Given by a banished player: counts for their jury score only, never the team (MODIFICATIONS 3). */
  jury?: boolean;
}

/** SERVER/HOST ONLY. Locked once cast (one per player, table, stage). */
export interface Vote {
  playerId: string;
  table: TableNo;
  stage: VoteStage;
  target: VoteTarget;
  at: Ms;
  seq?: number;
  deviceId?: string | null;
  /** Cast at random by the game: the player ran out of time. */
  byGame?: boolean;
}

/** SERVER/HOST ONLY. Table 3 "end or banish" choice; locked once cast. */
export interface FinalDecision {
  playerId: string;
  choice: FinalChoice;
  at: Ms;
  seq?: number;
  deviceId?: string | null;
}

/** SERVER/HOST ONLY. A jury member's current suspects; replaced wholesale on each change. */
export interface JuryPick {
  juryPlayerId: string;
  suspectIds: string[];
  /** Time of the last change ("locked in" time; earlier wins a detective tie). */
  updatedAt: Ms;
  seq?: number;
  deviceId?: string | null;
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

/** How many living members chose each option (display letters), and how many did not answer. Never who. */
export interface AnswerSpread {
  A: number;
  B: number;
  C: number;
  D: number;
  none: number;
}

export interface TeamQuestionResult {
  teamId: string;
  /** Correct answers from living members at window close. */
  correct: number;
  /** Living members at window close. */
  living: number;
  /** Living members who answered at all. */
  answered: number;
  gained: Fraction;
  potBefore: Fraction;
  potAfter: Fraction;
  /** Living members' choices at window close (absent in sessions saved before this field existed). */
  spread?: AnswerSpread;
}

export interface QuestionResult {
  questionIndex: number;
  closedAt: Ms;
  teams: TeamQuestionResult[];
}

export interface TallyEntry {
  target: VoteTarget;
  votes: number;
}

export type TableOutcome =
  /** byDraw: still tied after the revote, so a random draw between the tied players decided. */
  | { kind: 'banish'; playerId: string; byDraw?: boolean }
  /** Only when no living player could be voted for (and in games from before voting was compulsory). */
  | { kind: 'nobody'; reason: 'most_votes' | 'tie_after_revote' };

/** too_few: house table with 4 or fewer living. */
export type TableSkipReason = 'two_left' | 'chose_end' | 'too_few';

export interface TeamTable {
  teamId: string;
  /** Had >= 3 living members when the table's NEXT_UP card was entered. */
  eligible: boolean;
  /** Takes part in TABLE_VOTE. Tables 1-2: = eligible. Table 3: eligible && finalChoice === 'banish'. */
  voting: boolean;
  skipReason: TableSkipReason | null;
  /** Table 3 only: the team's resolved choice (null for tables 1-2 or not eligible). */
  finalChoice: FinalChoice | null;
  /** Table 3 only: number of 'banish' choices / living members at decision close. */
  finalBanishCount: number | null;
  finalLiving: number | null;
  /** Main-vote options: living teammates. Set at TABLE_VOTE entry. */
  options: VoteTarget[];
  mainTally: TallyEntry[] | null;
  /** Tied top options, if a revote happened. */
  revoteOptions: VoteTarget[] | null;
  revoteTally: TallyEntry[] | null;
  outcome: TableOutcome | null;
  /** Points added to the pot for banishing a traitor (from the ROLE beat), else absent/null. */
  catchBonus?: number | null;
  /** SERVER/HOST ONLY. Set when this team's banished traitor gets to name a successor. */
  successor?: SuccessorRecord | null;
}

/** SERVER/HOST ONLY. */
export interface SuccessorRecord {
  /** The banished traitor. */
  byId: string;
  chosenId: string | null;
  chosenAt: Ms | null;
  /** Final once the step closes: the chosen player, or a random one. */
  playerId: string | null;
  /** The game picked. */
  auto: boolean;
  /** false: the named player was a traitor already, so nothing changed. */
  effective: boolean;
}

export interface TableRecord {
  table: TableNo;
  /** false when no team was eligible and the whole table (incl. its NEXT_UP card) was skipped. */
  held: boolean;
  teams: TeamTable[];
}

export type LeaderboardEntry =
  | {
      kind: 'team';
      teamId: string;
      label: string;
      colour: string;
      points: Fraction;
      display: number;
      rank: number;
      winner: boolean;
      /** Members who share this result: non-removed, non-watcher members except banished traitors. */
      memberIds: string[];
    }
  | {
      kind: 'traitor';
      playerId: string;
      teamId: string;
      label: string;
      colour: string;
      points: Fraction;
      display: number;
      rank: number;
      winner: boolean;
    };

export interface TeamFinale {
  teamId: string;
  livingTraitorIds: string[];
  pot: Fraction;
  /** Each living traitor's share (pot / n), or null when clean. */
  traitorShare: Fraction | null;
}

export interface DetectiveScore {
  juryPlayerId: string;
  /** Traitor picks that were right, plus banishment predictions that came true. */
  correct: number;
  /** Of `correct`, how many were banishment predictions (MODIFICATIONS 3). */
  predictionsCorrect?: number;
  picks: number;
  lockedAt: Ms | null;
}

export interface DetectiveResult {
  /** false when nobody was banished, or no juror scored at least one correct pick. */
  awarded: boolean;
  winnerId: string | null;
  scores: DetectiveScore[];
}

export interface PlayerFinalResult {
  playerId: string;
  holds: Fraction;
  display: number;
  /** Leaderboard rank of the entry this player shares, or null if they hold nothing. */
  rank: number | null;
  won: boolean;
}

/** One end-of-game award (MODIFICATIONS 8): the player(s) sharing it and the score behind it. */
export interface Award {
  playerIds: string[];
  value: number;
}

export interface Awards {
  /** Most correct answers, counting answers given while living. */
  mostCorrect: Award | null;
  /** Most times the only one on their team to get a question right. */
  loneCorrect: Award | null;
  /** The faithful player who received the most banishment votes in total. */
  mostVotedInnocent: Award | null;
}

export interface PublicAward {
  names: string[];
  value: number;
}
export interface PublicAwards {
  mostCorrect: PublicAward | null;
  loneCorrect: PublicAward | null;
  mostVotedInnocent: PublicAward | null;
}

/** SERVER/HOST ONLY until FINALE. A juror's guess at who a later round table banishes (MODIFICATIONS 3). */
export interface JuryPrediction {
  juryPlayerId: string;
  table: TableNo;
  /** A player id, or NOBODY. */
  target: VoteTarget;
  at: Ms;
  seq?: number;
  deviceId?: string | null;
}

/** Computed once at FINALE entry (jury picks lock at that moment). */
/** House only. */
export interface HouseResult {
  target: number;
  pot: Fraction;
  potDisplay: number;
  /** Exact comparison: pot >= target. */
  reached: boolean;
  outcome: 'short' | 'traitors' | 'faithful';
  winnerIds: string[];
  /** Living players in finale reveal order. */
  revealOrder: string[];
}

export interface FinalResults {
  computedAt: Ms;
  /** End-of-game awards (absent in older sessions). */
  awards?: Awards | null;
  /** House sessions only. */
  house?: HouseResult | null;
  teams: TeamFinale[];
  leaderboard: LeaderboardEntry[];
  detective: DetectiveResult;
  players: PlayerFinalResult[];
  /** True once a tie for first place was settled by the tie-break question. */
  decidedByTiebreak?: boolean;
  /** How the winner was decided when first place was tied (absent/null = no tie). */
  decidedBy?: 'split_steal' | 'number' | null;
}

// ---------------------------------------------------------------------------
// Tie-break (first place tied at the finale)
// ---------------------------------------------------------------------------

/** A numeric question kept apart from the 11. SERVER/HOST ONLY until TIEBREAK_QUESTION (text) / TIEBREAK_REVEAL (answer). */
export interface TiebreakQuestion {
  id: string;
  text: string;
  answer: number;
  unit?: string;
  funFact?: string;
}

/** One tied party: a clean team (every living member may guess; the team guess is the median) or a surviving traitor. */
export interface TiebreakParty {
  /** 'team:<teamId>' or 'traitor:<playerId>'. */
  key: string;
  kind: 'team' | 'traitor';
  teamId: string;
  playerId: string | null;
  /** Team name or traitor name. */
  label: string;
  colour: string;
  /** Players allowed to guess (living members, or the traitor). */
  memberIds: string[];
}

/** SERVER/HOST ONLY. One per player; may change until the window closes. */
export interface TiebreakGuess {
  playerId: string;
  value: number;
  at: Ms;
  seq?: number;
  deviceId?: string | null;
}

export interface TiebreakPartyResult {
  key: string;
  /** Median of the members' guesses (traitor: own guess); null = no submission (loses). */
  guess: number | null;
  distance: number | null;
  /** Latest submission time among the guesses used (earlier wins an exact tie). */
  decidedAt: Ms | null;
  submissions: number;
}

export interface TiebreakState {
  question: TiebreakQuestion;
  parties: TiebreakParty[];
  guesses: TiebreakGuess[];
  /** Set when TIEBREAK_QUESTION closes. */
  results: TiebreakPartyResult[] | null;
  /** Winning party keys (normally one; several only if still exactly tied). null until resolved. [] = nobody (no guesses at all). */
  winnerKeys: string[] | null;
  /** Nobody guessed: the entries the crown passed to (labels). */
  crownPassedTo?: string[] | null;
  /** Nobody guessed and the next place is tied: the follow-up tie-break (new question), played after this reveal. */
  next?: TiebreakState | null;
  /** Rounds played in this finale, every question used, and every party already eliminated or passed over. */
  history?: { round: number; usedQuestionIds: string[]; excludedKeys: string[] };
}

export type SplitStealChoice = 'split' | 'steal';

/** A party in the showdown (same shape as a tie-break party) with its points going in. */
export interface SplitStealParty extends TiebreakParty {
  points: Fraction;
  display: number;
}

/** SERVER/HOST ONLY, forever. One per player; changeable until the window closes. */
export interface SplitStealPick {
  playerId: string;
  choice: SplitStealChoice;
  at: Ms;
  seq?: number;
  deviceId?: string | null;
}

export interface SplitStealPartyResult {
  key: string;
  /** Team: steal only if steal votes are more than half of its living members (no-shows count as split). Traitor: own pick (none = split). */
  decision: SplitStealChoice;
  chose: number;
  steals: number;
  payout: Fraction;
  payoutDisplay: number;
}

/**
 * all_split: everyone keeps an equal share (shared win). one_steals: the stealer takes the jackpot.
 * splitter_takes: 2+ stole, the splitter(s) take the jackpot. all_steal: all hold 0; the crown passes on.
 */
export type SplitStealOutcome = 'all_split' | 'one_steals' | 'splitter_takes' | 'all_steal';

export interface SplitStealState {
  parties: SplitStealParty[];
  jackpot: Fraction;
  jackpotDisplay: number;
  picks: SplitStealPick[];
  /** Set when SPLITSTEAL_CHOOSE closes. */
  results: SplitStealPartyResult[] | null;
  outcome: SplitStealOutcome | null;
  /** Winning leaderboard keys after the showdown ([] = nobody; with a tied crown pass, set by the number tie-break). */
  winnerKeys: string[] | null;
  /** all_steal only: the entries the crown passed to (labels). */
  crownPassedTo: string[] | null;
}

export type SplitStealBeatKind = 'JACKPOT' | 'CHOICE' | 'OUTCOME';
export interface SplitStealBeat {
  kind: SplitStealBeatKind;
  /** Set for CHOICE. */
  partyKey: string | null;
}

export type TiebreakBeatKind = 'ANSWER' | 'GUESS' | 'WINNER';
export interface TiebreakBeat {
  kind: TiebreakBeatKind;
  /** Set for GUESS. */
  partyKey: string | null;
}

// ---------------------------------------------------------------------------
// Phase cursor
// ---------------------------------------------------------------------------

export type NextUpTarget =
  | { kind: 'round'; round: RoundNo }
  | { kind: 'table'; table: TableNo }
  | { kind: 'finale' }
  /** "We have a tie!" card before TIEBREAK_QUESTION. */
  | { kind: 'tiebreak' }
  /** "We have a tie!" card before SPLITSTEAL_TALK. */
  | { kind: 'splitsteal' };

export type TableBeatKind = 'INTRO' | 'VOTES' | 'NAME' | 'PAUSE' | 'ROLE';
export interface TableBeat {
  kind: TableBeatKind;
  /** null for INTRO. */
  teamId: string | null;
}

/** TARGET and PLAYER_ROLE are house only. */
export type FinaleBeatKind = 'INTRO' | 'ASK' | 'PAUSE' | 'VERDICT' | 'POT' | 'LEADERBOARD' | 'WINNER' | 'AWARDS' | 'DETECTIVE' | 'TARGET' | 'PLAYER_ROLE';
export interface FinaleBeat {
  kind: FinaleBeatKind;
  /** Set for ASK/PAUSE/VERDICT/POT. */
  teamId: string | null;
  /** House PLAYER_ROLE beats. */
  playerId?: string | null;
  /** Length in units of finaleBeatSeconds (INTRO 2, LEADERBOARD 3, others 1). */
  units: number;
}

export interface PhaseState {
  phase: Phase;
  /** Increments on every phase entry (not on beats). */
  seq: number;
  /** When this phase was entered. */
  enteredAt: Ms;
  /** Start of the current timed step (the current beat for beat phases). */
  startedAt: Ms;
  /** Length of the current step, or null when untimed (LOBBY, ENDED, manual beats). */
  durationMs: Ms | null;
  /** startedAt + durationMs + paused time; null when untimed. */
  endsAt: Ms | null;
  /** Set while paused. On resume: endsAt += now - pausedAt. */
  pausedAt: Ms | null;
  /** The step's timer ran out but autoRun/manualReveals says wait for `next`. */
  waitingForHost: boolean;
  /** 0..10 for QUESTION_* phases, else null. */
  questionIndex: number | null;
  /** For TABLE_*, FINAL_DECISION*, and NEXT_UP of a table; else null. */
  table: TableNo | null;
  /** For NEXT_UP only. */
  nextUp: NextUpTarget | null;
  /** For VOTE_GRACE: the vote that ran out of time. */
  voteStage?: VoteStage | null;
  /** For TABLE_REVEAL. */
  tableBeats: TableBeat[] | null;
  /** For FINALE. */
  finaleBeats: FinaleBeat[] | null;
  /** Index into tableBeats/finaleBeats/tiebreakBeats. */
  beatIndex: number | null;
  /** For TIEBREAK_REVEAL. */
  tiebreakBeats?: TiebreakBeat[] | null;
  /** For SPLITSTEAL_REVEAL. */
  splitStealBeats?: SplitStealBeat[] | null;
  /** For EYES_DOWN (house). */
  round?: RoundNo | null;
}

// ---------------------------------------------------------------------------
// Misc state
// ---------------------------------------------------------------------------

export interface JoinRequest {
  id: string;
  /** Secret the requesting device uses to poll for the result. Never in any view. */
  secret: string;
  playerId: string;
  deviceId: string;
  createdAt: Ms;
  /** expired = dropped by the caps (one pending per device, 20 pending per session, 3 per player). */
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  decidedAt: Ms | null;
  /** Device description sent by the joining phone (e.g. browser/OS), or null. */
  deviceLabel?: string | null;
  /** This device id was the active device of some player in this session before. */
  seenBefore?: boolean;
}

/** SERVER/HOST ONLY. Contains private detail. */
export interface LogEntry {
  seq: number;
  at: Ms;
  status: SessionStatus;
  phase: Phase | null;
  /** snake_case verb, e.g. 'answer', 'vote', 'phase_enter', 'publish', 'rename'. */
  action: string;
  actor: Actor;
  detail: Record<string, string | number | boolean | null>;
}

export interface PublishInfo {
  firstPublishedAt: Ms;
  lastPublishedAt: Ms;
  /** 1 at first publish; +1 on each republish whose play questions differ from the previous publish. */
  revision: number;
  rolesDrawnAt: Ms;
  /** True while published and revision > 1 (traitor briefing shows a "questions changed" notice). */
  questionsChanged: boolean;
}

/** One-level undo. See TECH_SPEC 5.9. */
export interface UndoSnapshot {
  takenAt: Ms;
  /** The phase seq that was LEFT (the one undo returns to). */
  phaseSeq: number;
  /** Remaining ms of the step that was left, at the moment it was left. */
  remainingMs: Ms;
  state: Omit<GameState, 'log' | 'undo' | 'joinRequests' | 'coachDismissed'>;
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

export interface RulesSection {
  title: string;
  items: string[];
}

/**
 * Rules wording. In a template, items may contain placeholders replaced by
 * renderRules(): {traitors} {teams} {questions} {discussSeconds} {answerSeconds}
 * {revealSeconds} {tableDiscussSeconds} {voteSeconds} {revoteSeconds}
 * {finalDecisionSeconds} {round3Multiplier}.
 */
export interface RulesTemplate {
  sections: RulesSection[];
}

export interface RulesNumbers {
  /** Absent = teams. */
  mode?: GameMode;
  /** Teams: whether the draw puts a traitor in every team (MODIFICATIONS 7). null = generic page. */
  traitorSpread?: 'free' | 'forced_one' | 'forced_mixed' | null;
  /** Teams: bonus for banishing a traitor (MODIFICATIONS 1). */
  traitorCatchBonus?: number;
  /** Teams: how traitors learn the answers (MODIFICATIONS 4). */
  briefingMode?: 'advance' | 'eyes_down';
  potTarget?: number;
  eyesDownSeconds?: number;
  /** How a traitor's phone marks the right answer during a question. */
  traitorTick?: 'always' | 'hold' | 'off';
  traitors: number;
  teams: number;
  questions: number;
  discussSeconds: number;
  answerSeconds: number;
  revealSeconds: number;
  tableDiscussSeconds: number;
  voteSeconds: number;
  revoteSeconds: number;
  finalDecisionSeconds: number;
  round3Multiplier: number;
}

// ---------------------------------------------------------------------------
// The whole session document
// ---------------------------------------------------------------------------

/**
 * Where a request came from. Console only: never in a player or screen view, the
 * results CSV or the event log. A browser sends no hostname or MAC address.
 */
export interface OriginRecord {
  at: Ms;
  /** The platform's client IP, or 'unknown'. */
  ip: string;
  /** Short label such as "iPhone · Safari". The raw User-Agent is never stored. */
  device: string;
  /** Rough location from the platform (Vercel), else null. */
  city: string | null;
  region: string | null;
  country: string | null;
}

/** A house party host's join (or rejoin) from a phone. */
export interface HostOrigin extends OriginRecord {
  playerName: string;
}

export interface SessionOrigins {
  /** Where the session was created in the console. null for sessions made before this was recorded. */
  creator: OriginRecord | null;
  /** House party: each place the host joined from, oldest first (the newest 10). */
  hosts: HostOrigin[];
}

export interface GameState {
  schemaVersion: 1;
  /** Absent on sessions made before origins were recorded. */
  origins?: SessionOrigins;
  id: string;
  name: string;
  /**
   * Storage version (compare-and-swap). Set by the store on load and on every
   * successful cas (expected + 1). The engine never changes it.
   */
  version: number;
  /**
   * View revision. The engine increments it on every change EXCEPT presence-only
   * writes (lastSeenAt). Clients poll with ?since=<rev>.
   */
  rev: number;
  createdAt: Ms;
  updatedAt: Ms;
  /** 5 letters from ABCDEFGHJKLMNPQRSTUVWXYZ. Unique across sessions. */
  joinCode: string;
  /** 24 url-safe chars. Unique across sessions. */
  screenToken: string;
  isRehearsal: boolean;
  status: SessionStatus;
  settings: Settings;
  /** null = DEFAULT_RULES_TEMPLATE. */
  rulesTemplate: RulesTemplate | null;

  players: Player[];
  teams: Team[];

  /** Private copy of questions for this session (any number). */
  questionPool: Question[];
  /** Length SLOT_COUNT; question ids from questionPool or null. */
  slots: (string | null)[];
  /** Built at publish; null in setup. */
  playQuestions: PlayQuestion[] | null;
  publish: PublishInfo | null;

  /** Count of non-removed traitors, frozen at START. Told to everyone. null before START. */
  publicTraitorCount: number | null;

  phase: PhaseState | null;
  lobbyOpenedAt: Ms | null;
  startedAt: Ms | null;
  q1OpenedAt: Ms | null;
  endedAt: Ms | null;

  answers: Answer[];
  votes: Vote[];
  finalDecisions: FinalDecision[];
  juryPicks: JuryPick[];
  questionResults: QuestionResult[];
  tables: TableRecord[];
  finalResults: FinalResults | null;

  joinRequests: JoinRequest[];
  /** Last big-screen poll (presence-only write: throttled to 15 s, does not bump rev). */
  screenLastSeenAt: Ms | null;
  undo: UndoSnapshot | null;
  /** Coach message ids the host dismissed. */
  coachDismissed: string[];
  log: LogEntry[];
  logSeq: number;
  /** Seed for deterministic bot timing (hash input). */
  botSeed: number;
  /** The tie-break question (host-set, or drawn from the bank at publish). Absent in older sessions. */
  tiebreakQuestion?: TiebreakQuestion | null;
  /** Present from FINALE entry when first place is tied and the number question settles it. */
  tiebreak?: TiebreakState | null;
  /** Present from FINALE entry when 2-3 parties tie for first and tieMode is 'split_steal'. */
  splitSteal?: SplitStealState | null;
  /** Device ids that have been an active device for any player (for JoinRequest.seenBefore). */
  knownDeviceIds?: string[];
  /** House: where the 11 questions come from. Absent = blind draw. */
  houseSource?: HouseQuestionSource | null;
  /** House: 4-digit PIN that makes a phone the host ("I'm the host"). Shown only on the console. */
  hostPin?: string | null;
  /** Jurors' banishment predictions (MODIFICATIONS 3). */
  juryPredictions?: JuryPrediction[];
  /** ENDED: the new game set up with the same players. SERVER ONLY (holds personal links). */
  replay?: ReplayLink | null;
}

/** SERVER ONLY. Where a finished game's phones, console and big screen go next. */
export interface ReplayLink {
  sessionId: string;
  screenToken: string;
  /** Old player id -> personal link token in the new game. A player only ever sees their own. */
  tokens: Record<string, string>;
  at: Ms;
}

export interface HouseQuestionSource {
  kind: 'blind' | 'sealed' | 'demo';
  /** Sealed: what the host may see (never question content). */
  sealed: { code: string; name: string; count: number; problems: string[] } | null;
}

// ---------------------------------------------------------------------------
// Engine plumbing (used by A; documented here so tests and routes agree)
// ---------------------------------------------------------------------------

export interface EngineCtx {
  now: Ms;
  rng: Rng;
  actor: Actor;
  /** New opaque id with the given prefix, e.g. newId('p') -> 'p_k3j2...'. */
  newId: (prefix: string) => string;
  /** New unguessable token (>= 24 url-safe chars). API: crypto; tests: deterministic. */
  newToken: () => string;
}

export type EngineResult =
  /** ignored: the input was older than what is already stored for its slot, so nothing changed. */
  | { ok: true; state: GameState; ignored?: boolean }
  | { ok: false; error: ErrorCode; message: string };

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export type ErrorCode =
  | 'unauthorized' // 401: no/invalid host cookie or player token
  | 'not_found' // 404
  | 'bad_request' // 400: malformed body
  | 'validation' // 422: fails a rule (e.g. publish needs 11 questions)
  | 'wrong_status' // 409: action not allowed in this session status
  | 'wrong_phase' // 409: action not allowed in this phase
  | 'too_late' // 409: window closed (answer/vote/pick after deadline)
  | 'not_allowed' // 403: e.g. banished player voting, vote for self
  | 'confirm_required' // 409: start with players not joined; resend with force
  | 'moved' // 409: request from a device that is no longer the active device
  | 'conflict' // 503: CAS retries exhausted
  | 'config' // 500: missing env configuration
  | 'server_error'; // 500

export interface ApiError {
  error: ErrorCode;
  message: string;
}

export const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  unauthorized: 401,
  not_found: 404,
  bad_request: 400,
  validation: 422,
  wrong_status: 409,
  wrong_phase: 409,
  too_late: 409,
  not_allowed: 403,
  confirm_required: 409,
  moved: 409,
  conflict: 503,
  config: 500,
  server_error: 500,
};

// ---------------------------------------------------------------------------
// Shared view pieces
// ---------------------------------------------------------------------------

/**
 * Countdown data. Client remaining time:
 *   paused ? remainingMsAtPause : max(0, endsAt - (Date.now() + serverOffsetMs))
 * where serverOffsetMs is estimated from `serverNow`.
 */
export interface PhaseTimer {
  startedAt: Ms;
  endsAt: Ms | null;
  durationMs: Ms | null;
  paused: boolean;
  /** Set when paused. */
  remainingMsAtPause: Ms | null;
  /** Timer ran out; waiting for the host's `next` (manual running). */
  waitingForHost: boolean;
}

/** Public team info. Pot is rounded to the nearest whole point. */
export interface PublicTeam {
  id: string;
  name: string;
  colour: string;
  potDisplay: number;
  /** Living members per the public record (banishment applied from the NAME beat). */
  living: number;
  /** Frozen starting size, or the current member count before question 1. */
  startingSize: number;
}

/** A role made public by a banishment ROLE beat or a finale VERDICT beat. */
export interface RevealedRole {
  playerId: string;
  name: string;
  teamId: string;
  role: Role;
  /** Table of banishment, or null for a finale reveal. */
  table: TableNo | null;
}

/** Public leaderboard row. No fractions, no hidden data. */
export interface PublicLeaderboardEntry {
  kind: 'team' | 'traitor';
  /** Team name, or the traitor's name. */
  label: string;
  teamId: string;
  colour: string;
  display: number;
  rank: number;
  winner: boolean;
  /** For kind 'team': the names sharing the result. */
  memberNames: string[];
}

export interface PublicDetective {
  awarded: boolean;
  winnerName: string | null;
  correct: number | null;
}

/** Correct count for one past question, used for round-table history. */
export interface HistoryItem {
  /** 1..11 */
  number: number;
  correct: number;
  living: number;
  /** Choices per option for this team (always set by the engine; null for sessions saved before spreads existed). */
  spread?: AnswerSpread | null;
  /** The correct option, present only once that question has been revealed. */
  correctIndex?: OptionIndex | null;
}

export interface NamedPlayer {
  id: string;
  name: string;
}

// ---------------------------------------------------------------------------
// PlayerView (phone). Built by playerView(state, playerId, now).
// ---------------------------------------------------------------------------

/** Question with the correct option marked. Appears ONLY in a traitor's briefing screen (status 'published') or a replacement traitor's ROLES screen. */
export interface BriefingQuestion {
  number: number;
  round: RoundNo;
  value: number;
  text: string;
  options: [string, string, string, string];
  correctIndex: OptionIndex;
}

export type PlayerScreen =
  /** Status 'setup' after an unpublish: briefing withdrawn. No role, no questions. */
  | { type: 'withdrawn' }
  /**
   * Status 'published'. `role` is the viewer's own role. `traitorBriefing` is
   * non-null ONLY when role === 'traitor' (contains correct answers). Faithful: null.
   */
  | {
      type: 'briefing';
      /** null when roles are drawn on the night (briefingMode 'eyes_down'). */
      role: Role | null;
      teamName: string;
      teamColour: string;
      teammates: string[];
      traitorCount: number;
      traitorBriefing: { questions: BriefingQuestion[]; questionsChanged: boolean } | null;
    }
  /** LOBBY. Rules are fetched from /api/rules/[code]. */
  | { type: 'lobby'; teammates: string[] }
  /** BRIEFING phase: "listen to the games master". */
  | { type: 'listen'; traitorCount: number }
  /**
   * ROLES. `role` is own role (shown only while held). `replacementBriefing` is
   * non-null ONLY for a replacement traitor; always null otherwise.
   */
  | {
      type: 'role';
      role: Role;
      howToWin: string;
      confirmed: boolean;
      replacementBriefing: BriefingQuestion[] | null;
    }
  | {
      type: 'nextUp';
      target: NextUpTarget;
      label: string;
    }
  /**
   * TABLE_SUCCESSOR. `naming` only for a banished traitor who gets to name a successor; everyone
   * else waits. options are living players.
   */
  | {
      type: 'successor';
      table: TableNo;
      naming: { options: { id: string; name: string }[]; myChoice: string | null } | null;
    }
  /** ROLE_CHECK. check = null for players who are out (jury, watchers). */
  | { type: 'roleCheck'; table: TableNo; check: RoleCheck | null }
  /**
   * QUESTION_DISCUSS / QUESTION_ANSWER (phones accept answers in both). No correct answer.
   * `aidCorrectIndex` and `aidMode` are present ONLY for a living traitor with the green tick on.
   * `readOnly` for jury/watchers/removed (no buttons, myAnswer null).
   */
  | {
      type: 'question';
      number: number;
      round: RoundNo;
      value: number;
      text: string;
      options: [string, string, string, string];
      stage: 'discuss' | 'answer';
      canAnswer: boolean;
      myAnswer: OptionIndex | null;
      readOnly: boolean;
      aidCorrectIndex?: OptionIndex;
      aidMode?: 'always' | 'hold';
      /** A juror answering for their own jury score only (MODIFICATIONS 3). */
      juryAnswer?: boolean;
    }
  /** QUESTION_REVEAL. Correct answer now public. Own answer only. */
  | {
      type: 'questionResult';
      number: number;
      round: RoundNo;
      text: string;
      options: [string, string, string, string];
      correctIndex: OptionIndex;
      funFact: string | null;
      myAnswer: OptionIndex | null;
      /** null when readOnly (a juror who answered gets true/false). */
      myCorrect: boolean | null;
      readOnly: boolean;
      teamCorrect: number;
      teamLiving: number;
      gainedDisplay: number;
      potDisplay: number;
      /** Own team's anonymous answer spread (always set by the engine). */
      teamSpread?: AnswerSpread | null;
    }
  /** TABLE_DISCUSS (any table). Counts only. */
  | {
      type: 'tableDiscuss';
      table: TableNo;
      eligible: boolean;
      skipReason: TableSkipReason | null;
      history: HistoryItem[];
    }
  /**
   * TABLE_VOTE / TABLE_REVOTE. `options` excludes the viewer. `voting` false =
   * sit out (skipReason) or, in revote, team not tied (skipReason null).
   * myVote is own vote only.
   */
  | {
      type: 'vote';
      table: TableNo;
      stage: VoteStage;
      voting: boolean;
      skipReason: TableSkipReason | null;
      options: { target: VoteTarget; label: string }[];
      myVote: VoteTarget | null;
      /** VOTE_GRACE: last chance before the game votes for anyone still missing. */
      grace?: boolean;
      /** Revote only: the game cast this player's first vote, for this name. */
      gameVotedFor?: string | null;
    }
  /** FINAL_DECISION. myChoice is own choice only. */
  | { type: 'finalDecision'; eligible: boolean; skipReason: TableSkipReason | null; myChoice: FinalChoice | null }
  /** FINAL_DECISION_REVEAL: every team's outcome together. */
  | { type: 'finalDecisionReveal'; teams: { teamId: string; name: string; colour: string; outcome: 'end' | 'banish' | 'sits_out' }[] }
  /**
   * TABLE_REVEAL. `result` is null until the screen has reached this team's NAME
   * beat. `banishedRole` is null until this team's ROLE beat.
   */
  | {
      type: 'verdict';
      table: TableNo;
      voting: boolean;
      /** Own vote only: they ran out of time and the game voted for this player on their behalf. */
      gameVotedFor?: string | null;
      result: {
        tally: { label: string; votes: number }[];
        banishedName: string | null;
        banishedRole: Role | null;
        youWereBanished: boolean;
        /** A random draw between the tied players decided it. */
        byDraw?: boolean;
        /** Points added for catching a traitor (from the ROLE beat). */
        catchBonus?: number | null;
      } | null;
    }
  /** FINALE. myResult null until the LEADERBOARD beat. */
  | { type: 'finale'; myResult: PlayerResultPublic | null }
  /** ENDED. */
  | {
      type: 'ended';
      myResult: PlayerResultPublic;
      leaderboard: PublicLeaderboardEntry[];
      detective: PublicDetective;
      house?: PublicHouseResult | null;
      awards?: PublicAwards | null;
    }
  /**
   * TIEBREAK_QUESTION. Everyone sees the question (never the answer). Members of a tied party
   * (inParty) enter a number; others "watch the big screen". myGuess is own only.
   */
  | {
      type: 'tiebreakQuestion';
      text: string;
      unit: string | null;
      inParty: boolean;
      /** The viewer's party label (team name, or "you" for a traitor's own guess), or null. */
      partyLabel: string | null;
      canGuess: boolean;
      myGuess: number | null;
    }
  /** TIEBREAK_REVEAL. Fields appear beat by beat: answer from ANSWER, each party's guess from its GUESS beat, winners from WINNER. */
  | {
      type: 'tiebreakReveal';
      text: string;
      unit: string | null;
      answer: number | null;
      parties: { key: string; label: string; colour: string; guess: number | null; distance: number | null; shown: boolean }[];
      winnerLabels: string[] | null;
      /** True when the viewer is in a winning party (null until WINNER). */
      youWon: boolean | null;
    }
  /** SPLITSTEAL_TALK. inParty: the viewer chooses for (part of) a tied party. */
  | {
      type: 'splitStealTalk';
      inParty: boolean;
      partyLabel: string | null;
      /** Key of the viewer's own party (matches parties[].key), or null. */
      partyKey: string | null;
      jackpot: number;
      parties: { key: string; kind: 'team' | 'traitor'; label: string; colour: string; display: number }[];
    }
  /** SPLITSTEAL_CHOOSE. myChoice is own only; parties show "locked in" counts, never choices. */
  | {
      type: 'splitStealChoose';
      inParty: boolean;
      partyLabel: string | null;
      /** Key of the viewer's own party (matches parties[].key), or null. */
      partyKey: string | null;
      canChoose: boolean;
      myChoice: SplitStealChoice | null;
      jackpot: number;
      parties: { key: string; kind: 'team' | 'traitor'; label: string; colour: string; chosen: number; eligible: number }[];
    }
  /** SPLITSTEAL_REVEAL. decision from the party's CHOICE beat; payouts, outcome, youWon, myHolding from OUTCOME. */
  | {
      type: 'splitStealReveal';
      jackpot: number;
      parties: {
        key: string;
        kind: 'team' | 'traitor';
        label: string;
        colour: string;
        shown: boolean;
        decision: SplitStealChoice | null;
        payoutDisplay: number | null;
      }[];
      outcome: SplitStealOutcome | null;
      /** null until OUTCOME. */
      youWon: boolean | null;
      /** What the viewer now holds; null until OUTCOME. */
      myHolding: number | null;
    }
  /**
   * EYES_DOWN (house), active players. `marks[k]` is the correct option of questions[k]; present
   * ONLY for an active traitor. Faithful and traitor screens are otherwise identical.
   */
  | {
      type: 'eyesDown';
      round: RoundNo;
      value: number;
      questions: { number: number; text: string; options: [string, string, string, string] }[];
      marks?: OptionIndex[];
    }
  /** EYES_DOWN for banished players and watchers. */
  | { type: 'eyesDownWait'; round: RoundNo }
  /** The host removed this player. */
  | { type: 'removed' };

/** House result as the room may see it (once shown). */
export interface PublicHouseResult {
  target: number;
  potDisplay: number;
  reached: boolean;
  outcome: 'short' | 'traitors' | 'faithful';
  winnerNames: string[];
  /** Every non-removed player's role (ENDED only). */
  roles: { name: string; role: Role; status: PlayerStatus }[];
}

/** House: the host's control strip and coach, on their own phone. No hidden data. */
export interface HostPanel {
  status: SessionStatus;
  phase: Phase | null;
  /** The step (and beat) this panel shows. Sent back with a tap, so a tap that lands after the game has moved on does nothing. */
  seq: number | null;
  beat: number | null;
  nextLabel: string | null;
  canStart: boolean;
  canNext: boolean;
  canPause: boolean;
  canResume: boolean;
  canAddTime: boolean;
  canSkip: boolean;
  /** Every living player has selected an answer: the host may skip straight to the reveal. */
  everyoneIn: boolean;
  /** Start blockers (empty when start is possible). */
  startProblems: string[];
  /** Pre-added names nobody has claimed (start then needs force). */
  notJoined: string[];
  coach: { now: string; next: string; sayThis: string[]; waiting: string[] };
  joinRequests: { id: string; playerName: string; deviceLabel: string | null; seenBefore: boolean; createdAt: Ms }[];
  players: { id: string; name: string; status: PlayerStatus; connected: boolean; isHost: boolean }[];
  /** '/screen/<token>' so the host can open the big screen. */
  screenPath: string;
}

/** ROLE_CHECK: the player's own role. */
export interface RoleCheck {
  role: Role;
  howToWin: string;
  /** This player became a traitor during play (a successor). */
  recruited: boolean;
  /** Successor with advance briefings and the green tick off: the questions still to come, with answers. */
  briefing: BriefingQuestion[] | null;
}

/** A player's own record, for the end screen (MODIFICATIONS 9). */
export interface PlayerRecord {
  /** Questions answered while living, and how many were right. */
  answered: number;
  correct: number;
  /** Jury answers (after banishment) that were right. */
  juryCorrect: number;
  /** Banishment votes cast. */
  votesCast: number;
  /** Cast at least one banishment vote for a traitor. */
  votedForTraitor: boolean;
}

export interface PlayerResultPublic {
  /** Own role (the game is over). */
  role: Role;
  /** Own record (absent from older servers). */
  record?: PlayerRecord | null;
  holdsDisplay: number;
  rank: number | null;
  won: boolean;
  /** One line, e.g. "Your team finished clean. You share 812." */
  line: string;
  bestDetective: boolean;
}

/**
 * Present iff the viewer is banished (not removed, not watcher). Lists only
 * living players. `myRole` is the viewer's own (already public) role.
 */
export interface JuryPanel {
  myRole: Role;
  banishedAtTable: TableNo;
  /** Faithful only: "you still share your team's result if it finishes clean". */
  sharesTeamResult: boolean;
  /** True until FINALE is entered. */
  canPick: boolean;
  /** Traitors still hidden from this juror (at least 1 while picks are open). */
  maxPicks: number;
  /** Correct answers given since banishment (MODIFICATIONS 3). */
  juryScore?: number;
  /** A banishment prediction is open (round-table discussion or vote of a later table). */
  prediction?: { table: TableNo; options: { target: VoteTarget; label: string }[]; myTarget: VoteTarget | null } | null;
  candidates: { id: string; name: string; teamId: string; teamName: string; colour: string }[];
  myPicks: string[];
}

export interface PlayerView {
  kind: 'player';
  rev: number;
  serverNow: Ms;
  sessionName: string;
  joinCode: string;
  status: SessionStatus;
  phase: Phase | null;
  timer: PhaseTimer | null;
  /** Own identity. Never contains role (role appears only inside specific screens). */
  me: { id: string; name: string; teamId: string; status: PlayerStatus };
  /** Header data: own team. */
  myTeam: PublicTeam;
  /** Teammates' names and public statuses (banished from their NAME beat). */
  teammates: { id: string; name: string; status: PlayerStatus }[];
  /** All teams, public data only (scoreboard). */
  teams: PublicTeam[];
  screen: PlayerScreen;
  jury: JuryPanel | null;
  /** Absent in older servers = 'teams'. */
  mode?: GameMode;
  /** House header: party name and the pot against the target. */
  house?: { partyName: string; potDisplay: number; potTarget: number; isHost: boolean } | null;
  /** House host only. */
  hostPanel?: HostPanel | null;
  /** ENDED: own link to the new game once there is one; canCreate = the house host, who may set it up. */
  replay?: { path: string | null; canCreate: boolean } | null;
}

export interface MovedResponse {
  movedToAnotherDevice: true;
  serverNow: Ms;
}

export interface UnchangedResponse {
  unchanged: true;
  rev: number;
  serverNow: Ms;
}

export type PlayerPollResponse = PlayerView | UnchangedResponse | MovedResponse;

// ---------------------------------------------------------------------------
// ScreenView (big screen). Built by screenView(state, now). Also the ONLY input
// to the coach's "say this" builder.
// ---------------------------------------------------------------------------

export type ScreenStage =
  /** setup/published: "The game will start soon." */
  | { type: 'notOpen' }
  /** LOBBY: QR + code + teams filling up (names, joined flag = has claimed a device). */
  | { type: 'lobby'; teams: { teamId: string; players: { name: string; joined: boolean }[] }[] }
  /** BRIEFING: rules rendered; the screen cycles sections client-side across the timer. */
  | { type: 'briefing'; rules: RulesTemplate }
  | { type: 'roles'; traitorCount: number; confirmed: number; total: number }
  | { type: 'nextUp'; target: NextUpTarget; label: string }
  /** QUESTION_DISCUSS / QUESTION_ANSWER. No correct answer. `answered` only during answer stage (0 during discuss). */
  | {
      type: 'question';
      number: number;
      round: RoundNo;
      value: number;
      text: string;
      options: [string, string, string, string];
      stage: 'discuss' | 'answer';
      teams: { teamId: string; answered: number; living: number }[];
    }
  /** QUESTION_REVEAL: correct answer and per-team counts (never who). */
  | {
      type: 'questionReveal';
      number: number;
      round: RoundNo;
      value: number;
      text: string;
      options: [string, string, string, string];
      correctIndex: OptionIndex;
      funFact: string | null;
      teams: {
        teamId: string;
        correct: number;
        living: number;
        gainedDisplay: number;
        potBeforeDisplay: number;
        potAfterDisplay: number;
        /** Anonymous choices per option (null for sessions saved before spreads existed). */
        spread: AnswerSpread | null;
      }[];
    }
  | {
      type: 'tableDiscuss';
      table: TableNo;
      teams: { teamId: string; eligible: boolean; skipReason: TableSkipReason | null; history: HistoryItem[] }[];
    }
  /** TABLE_VOTE / TABLE_REVOTE: counts of votes received only. `revoting` true for tied teams in a revote. */
  | {
      type: 'tableVote';
      table: TableNo;
      stage: VoteStage;
      teams: { teamId: string; voting: boolean; revoting: boolean; skipReason: TableSkipReason | null; voted: number; living: number }[];
      /** VOTE_GRACE only: the players everyone is waiting for. */
      waitingFor?: string[] | null;
    }
  /** TABLE_SUCCESSOR: names of the banished traitors choosing (their roles are public). */
  | { type: 'successor'; table: TableNo; traitorNames: string[] }
  /** ROLE_CHECK. successors: how many were named at this table. Never who. */
  | { type: 'roleCheck'; table: TableNo; successors: number }
  /**
   * TABLE_REVEAL. `teams` holds only teams whose VOTES beat has been reached, and
   * within each only the fields its beats have reached: tally from VOTES,
   * banishedName/nobody from NAME, role from ROLE (undefined before).
   */
  | {
      type: 'tableReveal';
      table: TableNo;
      beat: TableBeatKind;
      currentTeamId: string | null;
      teams: {
        teamId: string;
        tally: { label: string; votes: number }[];
        nameShown: boolean;
        banishedName?: string | null;
        /** A random draw decided it (from NAME). */
        byDraw?: boolean;
        role?: Role;
        /** Points for catching a traitor, from the ROLE beat. */
        catchBonus?: number | null;
      }[];
    }
  | { type: 'finalDecision'; teams: { teamId: string; eligible: boolean; chosen: number; living: number }[] }
  | { type: 'finalDecisionReveal'; teams: { teamId: string; outcome: 'end' | 'banish' | 'sits_out' }[] }
  /**
   * FINALE. Per-team fields appear only from their beat: `asked` from ASK,
   * `traitorNames` from VERDICT ([] = clean), `heldBy` from POT. leaderboard from
   * LEADERBOARD, winners flagged from WINNER, detective from DETECTIVE.
   */
  | {
      type: 'finale';
      beat: FinaleBeatKind;
      currentTeamId: string | null;
      teams: { teamId: string; asked: boolean; traitorNames?: string[]; heldBy?: 'team' | 'traitor' | 'traitors'; potDisplay: number }[];
      leaderboard: PublicLeaderboardEntry[] | null;
      showWinner: boolean;
      detective: PublicDetective | null;
      /** From the AWARDS beat. */
      awards?: PublicAwards | null;
    }
  | { type: 'ended'; leaderboard: PublicLeaderboardEntry[]; detective: PublicDetective; house?: PublicHouseResult | null; awards?: PublicAwards | null }
  /** EYES_DOWN (house): "Eyes down. Study your phone." */
  | { type: 'eyesDown'; round: RoundNo; label: string }
  /**
   * House FINALE. potDisplay/target always; `reached` from TARGET; each revealed living player's
   * role from their PLAYER_ROLE beat; outcome and winners from WINNER; detective from DETECTIVE.
   */
  | {
      type: 'houseFinale';
      beat: FinaleBeatKind;
      potDisplay: number;
      target: number;
      reached: boolean | null;
      players: { name: string; role: Role | null; current: boolean }[];
      outcome: 'short' | 'traitors' | 'faithful' | null;
      winnerNames: string[] | null;
      detective: PublicDetective | null;
      awards?: PublicAwards | null;
    }
  /** TIEBREAK_QUESTION: the question (no answer) and how many in each tied party have submitted. */
  | {
      type: 'tiebreakQuestion';
      text: string;
      unit: string | null;
      parties: { key: string; kind: 'team' | 'traitor'; label: string; colour: string; submitted: number; eligible: number }[];
    }
  /** TIEBREAK_REVEAL: answer from ANSWER, each party's guess from its GUESS beat, winners from WINNER. */
  | {
      type: 'tiebreakReveal';
      beat: TiebreakBeatKind;
      currentPartyKey: string | null;
      text: string;
      unit: string | null;
      answer: number | null;
      funFact: string | null;
      parties: { key: string; kind: 'team' | 'traitor'; label: string; colour: string; shown: boolean; guess: number | null; distance: number | null }[];
      winnerLabels: string[] | null;
      /** Nobody guessed: who the crown passed to (from WINNER); a list of 2+ means another tie-break follows. */
      crownPassedTo?: string[] | null;
    }
  /** SPLITSTEAL_TALK: the parties and the jackpot (sum of their points). */
  | {
      type: 'splitStealTalk';
      jackpot: number;
      parties: { key: string; kind: 'team' | 'traitor'; label: string; colour: string; display: number }[];
    }
  /** SPLITSTEAL_CHOOSE: per party how many have locked in. Never a choice. */
  | {
      type: 'splitStealChoose';
      jackpot: number;
      parties: { key: string; kind: 'team' | 'traitor'; label: string; colour: string; chosen: number; eligible: number }[];
    }
  /** SPLITSTEAL_REVEAL: decisions per CHOICE beat; payouts, outcome and winners from OUTCOME. */
  | {
      type: 'splitStealReveal';
      beat: SplitStealBeatKind;
      currentPartyKey: string | null;
      jackpot: number;
      parties: {
        key: string;
        kind: 'team' | 'traitor';
        label: string;
        colour: string;
        shown: boolean;
        decision: SplitStealChoice | null;
        payoutDisplay: number | null;
      }[];
      outcome: SplitStealOutcome | null;
      /** Winners after the showdown (from OUTCOME); [] = nobody; null before OUTCOME or while a number tie-break must decide. */
      winnerLabels: string[] | null;
      /** all_steal: who the crown passed to (from OUTCOME). */
      crownPassedTo: string[] | null;
    };

export interface ScreenView {
  kind: 'screen';
  rev: number;
  serverNow: Ms;
  sessionName: string;
  joinCode: string;
  status: SessionStatus;
  phase: Phase | null;
  timer: PhaseTimer | null;
  /** Scoreboard strip. */
  teams: PublicTeam[];
  /** null before START; the rules/briefing use settings count until then. */
  publicTraitorCount: number | null;
  /** Only roles already revealed. */
  revealedRoles: RevealedRole[];
  soundOn: boolean;
  /** Round number for headers (null outside rounds). */
  round: RoundNo | null;
  stage: ScreenStage;
  /** Absent in older servers = 'teams'. */
  mode?: GameMode;
  /** House: party name and the pot-against-target bar (replaces the team strip). */
  house?: { partyName: string; potDisplay: number; potTarget: number } | null;
  /** ENDED and replayed: the big screen moves on to this screen by itself. */
  nextScreenToken?: string | null;
}

export type ScreenPollResponse = ScreenView | UnchangedResponse;

// ---------------------------------------------------------------------------
// Coach
// ---------------------------------------------------------------------------

export type CoachSeverity = 'info' | 'action' | 'problem';

export type CoachAction =
  | { kind: 'host_action'; label: string; action: HostAction }
  | { kind: 'link'; label: string; href: string };

export interface CoachMessage {
  /** Deterministic id, e.g. 'missing:p_abc', 'disconnected:p_abc', 'two_left:t_1:2'. */
  id: string;
  severity: CoachSeverity;
  text: string;
  /** action/problem messages stay until resolved or dismissed. */
  dismissable: boolean;
  actions: CoachAction[];
}

export interface ChecklistItem {
  /** source, lobby, host: house only. */
  id: 'roster' | 'teams' | 'questions' | 'mix' | 'rehearsal' | 'publish' | 'links' | 'source' | 'lobby' | 'host';
  label: string;
  done: boolean;
  /** The first not-done item. */
  current: boolean;
}

export interface Projection {
  /** lobbyBudgetSeconds + (projectedEndAt - startedAt)/1000 (or full schedule before start). */
  projectedRunSeconds: number;
  targetRunSeconds: number;
  /** projected - target (positive = late). */
  deltaSeconds: number;
  projectedEndAt: Ms;
  status: 'on_time' | 'late' | 'early';
}

export interface TimingFix {
  /** Deterministic: derived from the changes, e.g. 'fix:tableDiscussSeconds=90,discussSeconds=30'. */
  id: string;
  label: string;
  changes: Partial<Pick<Settings, TimerSettingKey>>;
  projectedRunSecondsAfter: number;
}

export interface CoachOutput {
  /** What the room is doing and how long is left. Never empty. */
  now: string;
  /** What happens next and whether the host must act. Never empty. */
  next: string;
  nextNeedsHost: boolean;
  /** Lines to read aloud. Built ONLY from the ScreenView. Never empty in LOBBY..ENDED. */
  sayThis: string[];
  /** Private notes (names of slow players, etc.). */
  forYourEyes: string[];
  /** Excludes dismissed ids. */
  messages: CoachMessage[];
  /** Present in setup/published. */
  checklist: ChecklistItem[] | null;
  /** Present from LOBBY to FINALE. */
  projection: Projection | null;
  /** Present when projection.status === 'late'. */
  fix: TimingFix | null;
}

// ---------------------------------------------------------------------------
// HostView (console). Built by hostView(state, now). Host is fully trusted.
// ---------------------------------------------------------------------------

export interface HostPlayer {
  id: string;
  name: string;
  teamId: string;
  /** Console shows only behind hold-to-show. */
  role: Role | null;
  status: PlayerStatus;
  /** '/play/<token>' or null before publish. Client prefixes window.location.origin. */
  personalPath: string | null;
  briefingOpenedAt: Ms | null;
  joinedAt: Ms | null;
  /** lastSeenAt within 40 s. */
  connected: boolean;
  lastSeenAt: Ms | null;
  roleConfirmed: boolean;
  addedLate: boolean;
  replacementTraitor: boolean;
  isBot: boolean;
  /** Rehearsal: true while this simulated player plays by itself (always false for real players). */
  autoPlay: boolean;
  banishedAtTable: TableNo | null;
  /** House host. */
  isHost?: boolean;
  /** Became a traitor during play (a successor). False when redacted. */
  recruited?: boolean;
}

/** Who has / has not acted in the current input phase. */
export interface LivePanel {
  kind: 'roles' | 'answers' | 'votes' | 'decisions' | null;
  done: { playerId: string; name: string; teamId: string; detail: string | null }[];
  waiting: { playerId: string; name: string; teamId: string }[];
  /** QUESTION_ANSWER: live correct counts per team (console only). */
  liveCorrect: { teamId: string; correct: number; living: number }[] | null;
  /** QUESTION_ANSWER: live anonymous spread per team (console only). */
  liveSpread: { teamId: string; spread: AnswerSpread }[] | null;
}

export interface CheckResult {
  ok: boolean;
  problems: string[];
  warnings: string[];
}

export interface HostView {
  kind: 'host';
  rev: number;
  serverNow: Ms;
  session: {
    id: string;
    name: string;
    status: SessionStatus;
    joinCode: string;
    /** '/screen/<screenToken>'. */
    screenPath: string;
    isRehearsal: boolean;
    /** A big screen polled within the last 40 s. */
    screenConnected: boolean;
    createdAt: Ms;
    lobbyOpenedAt: Ms | null;
    startedAt: Ms | null;
    endedAt: Ms | null;
  };
  /** Where the session was created and hosted from. */
  origins: SessionOrigins;
  /** ENDED and replayed: the new game. */
  replay?: { sessionId: string } | null;
  settings: Settings;
  /** Team/traitor counts in effect (defaults resolved). */
  effective: { teamCount: number; traitorCount: number; defaultTeamCount: number; defaultTraitorCount: number };
  /** Effective rules template (session override or default). */
  rulesTemplate: RulesTemplate;
  rulesIsDefault: boolean;
  players: HostPlayer[];
  teams: (Team & { potDisplay: number; living: number; memberIds: string[] })[];
  questionPool: Question[];
  slots: (string | null)[];
  /** Locked when status !== 'setup'. */
  questionsLocked: boolean;
  playQuestions: PlayQuestion[] | null;
  publish: PublishInfo | null;
  publicTraitorCount: number | null;
  /** "traitors briefed: 2 of 3" without naming them. */
  traitorsBriefed: { opened: number; total: number };
  linksOpened: { opened: number; total: number };
  phase: PhaseState | null;
  timer: PhaseTimer | null;
  /** The current question (with correct answer) when in a QUESTION_* phase. */
  currentQuestion: PlayQuestion | null;
  live: LivePanel;
  answers: Answer[];
  votes: Vote[];
  finalDecisions: FinalDecision[];
  juryPicks: JuryPick[];
  questionResults: QuestionResult[];
  tables: TableRecord[];
  finalResults: FinalResults | null;
  /** Pending first, without `secret`. */
  joinRequests: Omit<JoinRequest, 'secret'>[];
  /** Label for the "next" button, e.g. "Open answers", "Reveal Red's vote". null = no next. */
  nextLabel: string | null;
  canUndo: boolean;
  /** Why undo is unavailable (for the console), or null when canUndo. */
  undoBlockedReason: string | null;
  canPause: boolean;
  canResume: boolean;
  /** Every living player has selected an answer: the host may skip straight to the reveal. */
  everyoneIn: boolean;
  publishCheck: CheckResult;
  startCheck: CheckResult;
  coach: CoachOutput;
  /** The session's tie-break question (always visible to the host). */
  tiebreakQuestion: TiebreakQuestion | null;
  /** Tie-break progress and results, when first place was tied. */
  tiebreak: TiebreakState | null;
  /** The built-in tie-break bank, for the picker. */
  tiebreakBank: TiebreakQuestion[];
  /** Split-or-steal showdown state, including every member's choice (host only). */
  splitSteal: SplitStealState | null;
  /** Last 200 log entries, newest last. */
  log: LogEntry[];
  /** Absent = 'teams'. */
  mode?: GameMode;
  /** House, not a rehearsal, before ENDED: hidden data stripped (TECH_SPEC 17.5). */
  redacted?: boolean;
  /** House question source (never question content). */
  houseSource?: HouseQuestionSource | null;
  /** House: the party PIN the host enters on their phone. */
  hostPin?: string | null;
}

export interface SessionSummary {
  id: string;
  name: string;
  /** Absent = 'teams'. */
  mode?: GameMode;
  status: SessionStatus;
  phase: Phase | null;
  playerCount: number;
  isRehearsal: boolean;
  joinCode: string;
  createdAt: Ms;
  updatedAt: Ms;
  /** "IP · place · device" of whoever created it, when recorded. */
  createdFrom?: string | null;
}

// ---------------------------------------------------------------------------
// Host actions: POST /api/host/sessions/[id]/action  body: HostActionRequest
// ---------------------------------------------------------------------------

export type HostAction =
  // --- session / setup
  | { type: 'rename_session'; name: string }
  | { type: 'set_roster'; names: string[] }
  | { type: 'add_player'; name: string; teamId?: string }
  | { type: 'rename_player'; playerId: string; name: string }
  | { type: 'remove_player'; playerId: string }
  | { type: 'set_team_count'; teamCount: 2 | 3 | null }
  | { type: 'update_team'; teamId: string; name?: string; colour?: string }
  | { type: 'shuffle_teams' }
  | { type: 'move_player'; playerId: string; teamId: string }
  | { type: 'update_settings'; patch: Partial<Settings> }
  | { type: 'set_rules_template'; template: RulesTemplate | null }
  // --- questions (setup only)
  | { type: 'load_question_set'; setId: string; mode: 'replace' | 'append' }
  | { type: 'import_questions'; text: string; mode: 'replace' | 'append' }
  | { type: 'upsert_question'; question: QuestionInput }
  | { type: 'delete_question'; questionId: string }
  | { type: 'set_slot'; slot: number; questionId: string | null }
  | { type: 'move_slot'; from: number; to: number }
  /** fresh: empty the slots first, so the whole set is picked again. */
  | { type: 'auto_fill_slots'; fresh?: boolean }
  // --- publishing
  | { type: 'publish' }
  | { type: 'unpublish' }
  | { type: 'redraw_roles' }
  | { type: 'appoint_replacement_traitor'; playerId?: string }
  | { type: 'open_lobby' }
  // --- running
  | { type: 'start'; force?: boolean }
  | { type: 'next' }
  | { type: 'undo' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'add_time'; seconds?: number }
  | { type: 'end_now' }
  /** QUESTION_DISCUSS / QUESTION_ANSWER, once every living player has answered: straight to the reveal. */
  | { type: 'close_answers' }
  | { type: 'approve_rejoin'; requestId: string }
  | { type: 'reject_rejoin'; requestId: string }
  | { type: 'apply_coach_fix'; fixId: string }
  | { type: 'dismiss_coach_message'; messageId: string }
  // --- rehearsal harness (rehearsal sessions only; else not_allowed)
  /** playerId null/absent = every simulated player. Any status. */
  | { type: 'set_auto_play'; playerId?: string | null; on: boolean }
  /** Apply QUICK_REHEARSAL_SETTINGS (and a matching target) before START. */
  | { type: 'apply_quick_timings' }
  // --- house party (house sessions only)
  /** Setup or lobby. Sealed: the route resolves the code and passes the set via opts.questionSets. */
  | { type: 'set_house_source'; kind: 'blind' }
  | { type: 'set_house_source'; kind: 'sealed'; code: string }
  /** A new party PIN: the given 4 digits, or a random one when pin is absent. Any status before the end. */
  | { type: 'set_host_pin'; pin?: string | null }
  // --- tie-break question (setup only). null = clear (a bank question is drawn at publish).
  | { type: 'set_tiebreak_question'; question: { text: string; answer: number; unit?: string; funFact?: string } | null }
  /** Copy a bank question (by id), or a random one when questionId is absent/null. */
  | { type: 'pick_tiebreak_question'; questionId?: string | null }
  /** Any status before the finale is entered (also settable via update_settings { tieMode }). */
  | { type: 'set_tie_mode'; mode: 'split_steal' | 'number' };

export interface HostActionRequest {
  action: HostAction;
}

export interface HostActionResponse {
  ok: true;
  view: HostView;
}

// ---------------------------------------------------------------------------
// Player actions: POST /api/play/action  body: PlayerActionRequest
// headers: x-player-token, x-device-id
// ---------------------------------------------------------------------------

/**
 * Every player action may carry `seq`: a per-device counter the client increments on each tap.
 * For any input slot, an input with a lower seq than the one already stored is ignored.
 */
export type PlayerAction =
  | { type: 'confirm_role'; seq?: number }
  | { type: 'answer'; questionIndex: number; option: OptionIndex; seq?: number }
  | { type: 'vote'; table: TableNo; stage: VoteStage; target: VoteTarget; seq?: number }
  /** TABLE_SUCCESSOR, the banished traitor only. Locked once sent. */
  | { type: 'name_successor'; table: TableNo; target: string; seq?: number }
  | { type: 'final_decision'; choice: FinalChoice; seq?: number }
  | { type: 'jury_picks'; suspectIds: string[]; seq?: number }
  /** TIEBREAK_QUESTION, tied parties only. Finite, |value| <= 1e12. Changeable until the window closes. */
  | { type: 'tiebreak_guess'; value: number; seq?: number }
  /** SPLITSTEAL_CHOOSE, tied parties only. Changeable until the window closes. */
  | { type: 'split_steal_choice'; choice: SplitStealChoice; seq?: number }
  /** Jurors: who a later round table will banish (player id, or NOBODY for the final vote). Changeable until its vote closes. */
  | { type: 'jury_predict'; table: TableNo; target: VoteTarget; seq?: number };

/** Which input slot an action fills (a later input for the same slot replaces an earlier one). */
export type PendingInputKind = 'role' | 'answer' | 'vote' | 'successor' | 'final' | 'splitsteal' | 'tiebreak' | 'jury' | 'predict';

/**
 * A validated player input waiting in the per-player inputs store, folded into the
 * state by applyInputs(). Slot = (playerId, kind, key).
 */
export interface PendingInput {
  playerId: string;
  kind: PendingInputKind;
  /** 'role' | 'q<index>' | 't<table>:<main|revote>' | 'final' | 'splitsteal' | 'tiebreak' | 'jury' | 'p<table>'. */
  key: string;
  /** The validated action as sent (including seq). */
  value: PlayerAction;
  /** Server arrival time; the input is applied as if made at this moment. */
  at: Ms;
  /** action.seq, or 0 when the client sent none. */
  seq: number;
  /** The sending device (seq is only compared between inputs from the same device; otherwise arrival time decides). */
  deviceId?: string | null;
}

export interface PlayerActionRequest {
  action: PlayerAction;
}

export interface PlayerActionResponse {
  ok: true;
  view: PlayerView;
}

/** POST /api/play/claim */
export interface ClaimRequest {
  deviceId: string;
}
export interface ClaimResponse {
  ok: true;
  view: PlayerView;
}

// ---------------------------------------------------------------------------
// Other API bodies
// ---------------------------------------------------------------------------

/** POST /api/host/login */
export interface HostLoginRequest {
  passcode: string;
}
export interface OkResponse {
  ok: true;
}
/** GET /api/host/me */
export interface HostMeResponse {
  authed: boolean;
}

/** GET /api/host/sessions */
export interface SessionsListResponse {
  sessions: SessionSummary[];
  /** Set when the database is behind the code (missing tables, columns or functions). */
  databaseWarning?: string | null;
}

/** POST /api/host/sessions */
export interface CreateSessionRequest {
  name: string;
  /** Default 'teams'. House rehearsals have 5-8 players (default 7). */
  mode?: GameMode;
  /** Copy this set into the pool (default: none; rehearsal always uses 'starter'). */
  questionSetId?: string | null;
  /** Create a rehearsal with simulated players (default 8, range 8-24). */
  rehearsal?: { players?: number } | null;
}
export interface CreateSessionResponse {
  sessionId: string;
}

/** POST /api/host/sessions/[id]/duplicate */
export interface DuplicateSessionRequest {
  name?: string;
}

/** POST /api/play/replay (house host's phone). POST /api/host/sessions/[id]/replay returns CreateSessionResponse. */
export interface PlayReplayResponse {
  /** The host's own personal link in the new game. */
  path: string;
}

/** GET /api/host/question-sets */
export interface QuestionSetsListResponse {
  sets: QuestionSetSummary[];
}
/** GET /api/host/question-sets/[id] */
export interface QuestionSetResponse {
  set: QuestionSet;
}
/** POST /api/host/question-sets: create (from questions, pasted text, or duplicate of fromSetId). */
export interface CreateQuestionSetRequest {
  name: string;
  questions?: QuestionInput[];
  pasteText?: string;
  fromSetId?: string;
}
export interface CreateQuestionSetResponse {
  id: string;
  /** Row-level parse errors when pasteText was given. */
  errors: ImportError[];
}
/** PUT /api/host/question-sets/[id] */
export interface UpdateQuestionSetRequest {
  name?: string;
  questions?: QuestionInput[];
}

export interface ImportError {
  /** 1-based line number in the pasted text. */
  line: number;
  message: string;
}

/** GET /api/join/[code]: public roster for the "pick your name" screen. */
export interface JoinInfoResponse {
  sessionName: string;
  /** true when status is published, lobby or in_game. */
  open: boolean;
  players: { id: string; name: string; teamName: string; teamColour: string; claimed?: boolean }[];
  /** Absent = 'teams'. */
  mode?: GameMode;
  /** House: the party name (same as sessionName). */
  partyName?: string;
  hasHost?: boolean;
  /** House: a new name can join now. */
  canJoinNew?: boolean;
}

/** POST /api/join/[code]/enter (house). */
export interface HouseEnterRequest {
  name: string;
  deviceId: string;
  deviceLabel?: string | null;
  /** The party PIN (4 digits, shown on the console): become the host, or take the host back on a new phone. */
  hostPin?: string;
}
export type HouseEnterResponse = { token: string } | { needsApproval: true; playerId: string };

/** POST /api/play/host (house host only). */
export type HostPhoneAction = Extract<
  HostAction,
  { type: 'start' | 'next' | 'pause' | 'resume' | 'add_time' | 'end_now' | 'close_answers' | 'approve_rejoin' | 'reject_rejoin' | 'remove_player' }
>;
export interface HostPhoneRequest {
  action: HostPhoneAction;
  /** The step the host was looking at (HostPanel.seq and beat). */
  expectSeq?: number;
  expectBeat?: number;
}

/** Public author page (sealed sets). */
export interface AuthorQuestionInput {
  text: string;
  options: [string, string, string, string];
  /** null = the author has not picked one yet (a draft; the set cannot be played). */
  correctIndex: OptionIndex | null;
  tag: QuestionTag;
  funFact: string | null;
}
/** POST /api/author/sets and PUT /api/author/sets/[code]?key= */
export interface AuthorSaveRequest {
  name: string;
  questions: AuthorQuestionInput[];
}
export interface AuthorSaveResponse {
  code: string;
  /** Only on create: the secret for the edit link. Never stored in clear. */
  editKey?: string;
  problems: string[];
}
/** GET /api/author/sets/[code]?key= */
export interface AuthorSetResponse {
  code: string;
  name: string;
  questions: AuthorQuestionInput[];
  problems: string[];
  updatedAt: Ms;
}

/** POST /api/join/[code] */
export interface JoinRequestBody {
  playerId: string;
  deviceId: string;
}
export interface JoinRequestCreated {
  requestId: string;
  requestSecret: string;
}

/** GET /api/join/[code]/request/[requestId]?secret=... */
export interface JoinRequestStatusResponse {
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  /** Present only when approved: the player's personal token. */
  playerToken?: string;
}

/** GET /api/rules and /api/rules/[code] */
export interface RulesResponse {
  /** null for the generic page. */
  sessionName: string | null;
  /** Absent = 'teams'. */
  mode?: GameMode;
  numbers: RulesNumbers;
  /** Placeholders already substituted. */
  rules: RulesTemplate;
}

// ---------------------------------------------------------------------------
// Storage (implemented by A in src/lib/store/)
// ---------------------------------------------------------------------------

export interface StoredSession {
  state: GameState;
  version: number;
}

export interface Store {
  getSession(sessionId: string): Promise<StoredSession | null>;
  /** Writes newState with version = expectedVersion + 1 iff the stored version equals expectedVersion. Returns the new version, or null on conflict. */
  casSession(sessionId: string, expectedVersion: number, newState: GameState): Promise<number | null>;
  /** Inserts with version 1. Throws DuplicateKeyError (name 'DuplicateKeyError') if id, join code or screen token exists. */
  createSession(state: GameState): Promise<void>;
  /** Deletes the session and its player tokens. */
  deleteSession(sessionId: string): Promise<void>;
  listSessions(): Promise<SessionSummary[]>;
  findSessionIdByJoinCode(joinCode: string): Promise<string | null>;
  findSessionIdByScreenToken(screenToken: string): Promise<string | null>;
  findPlayerByToken(token: string): Promise<{ sessionId: string; playerId: string } | null>;
  /** Replaces the session's token rows with exactly these. */
  syncPlayerTokens(sessionId: string, tokens: { token: string; playerId: string }[]): Promise<void>;
  /** User sets only; the starter set is added by the API layer. */
  listQuestionSets(): Promise<QuestionSet[]>;
  getQuestionSet(id: string): Promise<QuestionSet | null>;
  saveQuestionSet(set: QuestionSet): Promise<void>;
  deleteQuestionSet(id: string): Promise<void>;
  /** House blind draw history: question id -> last used time. {} when unavailable. */
  getQuestionUsage?(): Promise<Record<string, Ms>>;
  recordQuestionUsage?(ids: string[], at: Ms): Promise<void>;
}

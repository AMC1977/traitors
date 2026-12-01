import type {
  FinalResults,
  GameState,
  LeaderboardEntry,
  Ms,
  Settings,
  TiebreakBeat,
  TiebreakPartyResult,
  TiebreakQuestion,
  TiebreakState,
} from '@/lib/types';
import { TIEBREAK_QUESTIONS } from '@/lib/questions/tiebreak';
import { hash32, randInt } from './rng';
import type { Rng } from '@/lib/types';

/** Largest accepted absolute guess. */
export const TIEBREAK_LIMIT = 1e12;
export const DEFAULT_TIEBREAK_SECONDS = 30;

export function tiebreakSeconds(settings: Settings): number {
  return settings.tiebreakSeconds ?? DEFAULT_TIEBREAK_SECONDS;
}

/** One TIEBREAK_REVEAL beat: about 4 s (shorter if reveal beats are shorter). */
export function tiebreakBeatSeconds(settings: Settings): number {
  return Math.min(4, settings.revealBeatSeconds);
}

export function partyKey(e: LeaderboardEntry): string {
  return e.kind === 'team' ? `team:${e.teamId}` : `traitor:${e.playerId}`;
}

/** Every number written in a string ("1,843", "3.8", "61 miles" -> 1843, 3.8, 61). */
export function numbersIn(text: string | null | undefined): number[] {
  if (!text) return [];
  return (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((m) => Number(m.replace(/,/g, ''))).filter((n) => Number.isFinite(n));
}

/** Numbers appearing in the session's 11 questions (text, options, fun facts). */
export function sessionNumbers(s: GameState): Set<number> {
  const out = new Set<number>();
  const byId = new Map(s.questionPool.map((q) => [q.id, q] as const));
  const texts: (string | null)[] = [];
  if (s.playQuestions && s.status !== 'setup') {
    for (const q of s.playQuestions) texts.push(q.text, ...q.options, q.funFact);
  } else {
    for (const id of s.slots) {
      const q = id ? byId.get(id) : undefined;
      if (q) texts.push(q.text, ...q.options, q.funFact);
    }
  }
  for (const t of texts) for (const n of numbersIn(t)) out.add(n);
  return out;
}

/** True when the tie-break answer appears as a number in one of the session's questions. */
export function overlapsSession(s: GameState, q: TiebreakQuestion): boolean {
  return sessionNumbers(s).has(q.answer);
}

function usableBank(s: GameState, excludeIds: string[] = []): TiebreakQuestion[] {
  const nums = sessionNumbers(s);
  const ok = TIEBREAK_QUESTIONS.filter((q) => !excludeIds.includes(q.id) && !nums.has(q.answer));
  return ok.length ? ok : TIEBREAK_QUESTIONS.filter((q) => !excludeIds.includes(q.id));
}

/** A random bank question whose answer does not appear in the session's questions. */
export function pickBankQuestion(rng: Rng, s?: GameState): TiebreakQuestion {
  const bank = s ? usableBank(s) : TIEBREAK_QUESTIONS;
  return { ...bank[randInt(rng, bank.length)] };
}

/** Deterministic non-overlapping pick (used when the engine needs a question without an rng). */
function hashedBankQuestion(s: GameState, salt: string, excludeIds: string[] = []): TiebreakQuestion | null {
  const bank = usableBank(s, excludeIds);
  if (bank.length === 0) return null;
  return { ...bank[hash32(`${s.botSeed}:${salt}`) % bank.length] };
}

/** At most this many tie-break rounds in one finale (the first plus follow-ups after crown passes). */
export const MAX_TIEBREAK_ROUNDS = 3;

export function bankQuestion(id: string): TiebreakQuestion | null {
  const q = TIEBREAK_QUESTIONS.find((x) => x.id === id);
  return q ? { ...q } : null;
}

/** The tie-break state when first place is tied, else null. */
export function buildTiebreak(s: GameState, fr: FinalResults): TiebreakState | null {
  return buildTiebreakFor(s, fr.leaderboard.filter((e) => e.rank === 1));
}

/** Number tie-break among the given (tied) entries; null when fewer than two. */
export function buildTiebreakFor(
  s: GameState,
  tied: LeaderboardEntry[],
  usedQuestionIds: string[] = [],
  excludedKeys: string[] = [],
  round = 1,
): TiebreakState | null {
  if (tied.length < 2) return null;
  const preset = s.tiebreakQuestion && !usedQuestionIds.includes(s.tiebreakQuestion.id) ? s.tiebreakQuestion : null;
  const question = preset ?? hashedBankQuestion(s, `tiebreak:${usedQuestionIds.length}`, usedQuestionIds);
  if (!question) return null;
  return {
    history: { round, usedQuestionIds: [...usedQuestionIds, question.id], excludedKeys: excludedKeys.slice() },
    question: { ...question },
    parties: tied.map((e) => ({
      key: partyKey(e),
      kind: e.kind,
      teamId: e.teamId,
      playerId: e.kind === 'traitor' ? e.playerId : null,
      label: e.label,
      colour: e.colour,
      memberIds:
        e.kind === 'traitor'
          ? [e.playerId]
          : s.players.filter((p) => p.teamId === e.teamId && p.status === 'active').map((p) => p.id),
    })),
    guesses: [],
    results: null,
    winnerKeys: null,
  };
}

/** Players allowed to guess (living members of a tied party). */
export function eligibleGuessers(s: GameState): string[] {
  const tb = s.tiebreak;
  if (!tb) return [];
  const active = new Set(s.players.filter((p) => p.status === 'active').map((p) => p.id));
  return tb.parties.flatMap((p) => p.memberIds).filter((id) => active.has(id));
}

export function partyOf(tb: TiebreakState, playerId: string) {
  return tb.parties.find((p) => p.memberIds.includes(playerId)) ?? null;
}

/** Median; even count = mean of the two middle values. */
export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const v = values.slice().sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Close TIEBREAK_QUESTION: each party's guess, the winners, and the updated final results. */
export function resolveTiebreak(s: GameState): void {
  const tb = s.tiebreak;
  if (!tb) return;
  const active = new Set(s.players.filter((p) => p.status === 'active').map((p) => p.id));
  const results: TiebreakPartyResult[] = tb.parties.map((party) => {
    const used = tb.guesses.filter((g) => party.memberIds.includes(g.playerId) && active.has(g.playerId));
    const guess = median(used.map((g) => g.value));
    return {
      key: party.key,
      guess,
      distance: guess == null ? null : Math.abs(guess - tb.question.answer),
      decidedAt: used.length ? Math.max(...used.map((g) => g.at)) : null,
      submissions: used.length,
    };
  });
  tb.results = results;
  const withGuess = results.filter((r) => r.distance != null);
  let winners: TiebreakPartyResult[];
  if (results.length <= 1) {
    // Everyone else left: the remaining party wins outright.
    winners = results;
  } else if (withGuess.length === 0) {
    // Nobody guessed: nobody in the tie wins; the crown passes to the next entry.
    passCrown(s, tb);
    applyTiebreakWinners(s);
    return;
  } else {
    const best = Math.min(...withGuess.map((r) => r.distance!));
    winners = withGuess.filter((r) => r.distance === best);
    if (winners.length > 1) {
      const first = Math.min(...winners.map((r) => r.decidedAt!));
      winners = winners.filter((r) => r.decidedAt === first);
    }
  }
  tb.winnerKeys = winners.map((r) => r.key);
  applyTiebreakWinners(s);
}

/** The tied parties all failed to guess: the next entry (or a new tie-break among a tied next place) takes the crown. */
/**
 * The tied parties all failed to guess: the crown passes to the best entry not yet eliminated
 * or passed over in this finale. Parties are never revisited and questions never reused. If that
 * place is tied, another round is played (at most MAX_TIEBREAK_ROUNDS, while unused questions
 * remain); when the limit or the bank runs out, the tied entries share the win. If no entry is
 * left, nobody wins.
 */
function passCrown(s: GameState, tb: TiebreakState): void {
  const fr = s.finalResults!;
  const hist = tb.history ?? { round: 1, usedQuestionIds: [tb.question.id], excludedKeys: [] };
  const excluded = new Set([...hist.excludedKeys, ...tb.parties.map((p) => p.key)]);
  const rest = fr.leaderboard.filter((e) => !excluded.has(partyKey(e)));
  tb.winnerKeys = [];
  tb.crownPassedTo = null;
  tb.next = null;
  if (rest.length === 0) return;
  const top = rest.filter((e) => e.points.num * rest[0].points.den === rest[0].points.num * e.points.den);
  tb.crownPassedTo = top.map((e) => e.label);
  if (top.length === 1) {
    tb.winnerKeys = [partyKey(top[0])];
    return;
  }
  const next =
    hist.round < MAX_TIEBREAK_ROUNDS ? buildTiebreakFor(s, top, hist.usedQuestionIds, [...excluded], hist.round + 1) : null;
  if (next) tb.next = next;
  else tb.winnerKeys = top.map(partyKey); // out of rounds or questions: shared win
}

export function applyTiebreakWinners(s: GameState): void {
  const fr = s.finalResults;
  const keys = s.tiebreak?.winnerKeys;
  if (!fr || !keys) return;
  // Only the named entries win (a crown pass can go to an entry below the tied ones).
  for (const e of fr.leaderboard) e.winner = keys.includes(partyKey(e));
  for (const pr of fr.players) {
    const e = fr.leaderboard.find((x) => (x.kind === 'team' ? x.memberIds.includes(pr.playerId) : x.playerId === pr.playerId));
    pr.won = e ? e.winner : false;
  }
  fr.decidedByTiebreak = true;
  fr.decidedBy = 'number';
}

export function buildTiebreakBeats(tb: TiebreakState): TiebreakBeat[] {
  return [
    { kind: 'ANSWER', partyKey: null },
    ...tb.parties.map((p) => ({ kind: 'GUESS' as const, partyKey: p.key })),
    { kind: 'WINNER', partyKey: null },
  ];
}

export function recordGuessValue(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.max(-TIEBREAK_LIMIT, Math.min(TIEBREAK_LIMIT, value));
}


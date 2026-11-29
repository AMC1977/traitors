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

export function pickBankQuestion(rng: Rng): TiebreakQuestion {
  return { ...TIEBREAK_QUESTIONS[randInt(rng, TIEBREAK_QUESTIONS.length)] };
}

export function bankQuestion(id: string): TiebreakQuestion | null {
  const q = TIEBREAK_QUESTIONS.find((x) => x.id === id);
  return q ? { ...q } : null;
}

/** The tie-break state when first place is tied, else null. */
export function buildTiebreak(s: GameState, fr: FinalResults): TiebreakState | null {
  return buildTiebreakFor(s, fr.leaderboard.filter((e) => e.rank === 1));
}

/** Number tie-break among the given (tied) entries; null when fewer than two. */
export function buildTiebreakFor(s: GameState, tied: LeaderboardEntry[]): TiebreakState | null {
  if (tied.length < 2) return null;
  const question = s.tiebreakQuestion ?? { ...TIEBREAK_QUESTIONS[hash32(`${s.botSeed}:tiebreak`) % TIEBREAK_QUESTIONS.length] };
  return {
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
  if (withGuess.length === 0) {
    winners = results;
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

function applyTiebreakWinners(s: GameState): void {
  const fr = s.finalResults;
  const keys = s.tiebreak?.winnerKeys;
  if (!fr || !keys) return;
  // Only the entries that took part can win (after a split-or-steal crown pass, stealers may share rank 1 at 0).
  for (const e of fr.leaderboard) e.winner = e.rank === 1 && keys.includes(partyKey(e));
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


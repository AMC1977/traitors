/**
 * MODIFICATIONS 5: question kinds, read from the wording, so a game's 11 questions are spread
 * across kinds and never lean on "In which year".
 */
import type { Question } from '@/lib/types';

export type QuestionKind = 'year' | 'number' | 'person' | 'place' | 'fact' | 'other';

/** At most this many year questions in a game, and never two in a row. */
export const MAX_YEAR_QUESTIONS = 3;

export function questionKind(q: Pick<Question, 'text'>): QuestionKind {
  const t = q.text.trim().toLowerCase();
  if (/^(in )?(which|what) year\b/.test(t) || /\bin which year\b/.test(t)) return 'year';
  if (/^(which|what) of these\b/.test(t)) return 'fact';
  if (/^(how (many|much|long|tall|high|far|heavy|old|deep|wide|fast|big)|roughly|approximately|about how|what percentage)\b/.test(t)) return 'number';
  if (/^who\b/.test(t)) return 'person';
  if (/^(where|in which (country|city|county|town)|which (country|city|county|town|continent|ocean|river|sea|island|planet|mountain))\b/.test(t)) return 'place';
  return 'other';
}

/** True when the slot order breaks the year rules (too many, or two adjacent). */
export function yearRuleBroken(qs: (Pick<Question, 'text'> | null)[]): boolean {
  const years = qs.map((q) => (q ? questionKind(q) === 'year' : false));
  if (years.filter(Boolean).length > MAX_YEAR_QUESTIONS) return true;
  return years.some((y, i) => y && i > 0 && years[i - 1]);
}

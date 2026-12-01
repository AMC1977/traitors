import type { OptionIndex, Question, QuestionSet, QuestionSetSummary, QuestionTag, Store } from '@/lib/types';
import { STARTER_SET } from '@/lib/questions/starter';
import { ApiFailure } from './http';
import { newId } from './session';

export const STARTER_ID = 'starter';

/** Validates and normalises console-submitted questions. Missing ids get fresh ones (or all, with `freshIds`). */
export function normalizeQuestions(input: unknown, opts?: { freshIds?: boolean }): Question[] {
  if (!Array.isArray(input)) throw new ApiFailure('bad_request', '"questions" must be an array.');
  if (input.length > 500) throw new ApiFailure('validation', 'A set can hold at most 500 questions.');
  const seen = new Set<string>();
  return input.map((raw, i) => {
    const n = i + 1;
    if (!raw || typeof raw !== 'object') throw new ApiFailure('bad_request', `Question ${n} is not an object.`);
    const q = raw as Record<string, unknown>;
    const text = typeof q.text === 'string' ? q.text.trim() : '';
    if (!text) throw new ApiFailure('validation', `Question ${n} has no text.`);
    if (text.length > 300) throw new ApiFailure('validation', `Question ${n} is too long.`);
    const opts4 = q.options;
    if (!Array.isArray(opts4) || opts4.length !== 4 || opts4.some((o) => typeof o !== 'string' || !o.trim())) {
      throw new ApiFailure('validation', `Question ${n} needs exactly four non-empty options.`);
    }
    const options = opts4.map((o: string) => o.trim()) as [string, string, string, string];
    if (options.some((o) => o.length > 100)) throw new ApiFailure('validation', `Question ${n} has an option that is too long.`);
    const ci = q.correctIndex;
    if (ci !== 0 && ci !== 1 && ci !== 2 && ci !== 3) {
      throw new ApiFailure('validation', `Question ${n} needs a correct answer (0 to 3).`);
    }
    const tag: QuestionTag = q.tag === 'knowable' ? 'knowable' : 'unknowable';
    const themes = Array.isArray(q.themes)
      ? q.themes.filter((t): t is string => typeof t === 'string' && !!t.trim()).map((t) => t.trim().toLowerCase())
      : [];
    const funFact = typeof q.funFact === 'string' && q.funFact.trim() ? q.funFact.trim() : null;
    let id = !opts?.freshIds && typeof q.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(q.id) ? q.id : newId('q');
    while (seen.has(id)) id = newId('q');
    seen.add(id);
    return { id, text, options, correctIndex: ci as OptionIndex, tag, themes, funFact };
  });
}

export function summarizeSet(set: QuestionSet): QuestionSetSummary {
  return {
    id: set.id,
    name: set.name,
    count: set.questions.length,
    knowableCount: set.questions.filter((q) => q.tag === 'knowable').length,
    christmasCount: set.questions.filter((q) => q.themes.includes('christmas')).length,
    updatedAt: set.updatedAt,
    readOnly: set.readOnly,
  };
}

/** The starter set or a stored user set, or null. */
export async function findQuestionSet(store: Store, id: string): Promise<QuestionSet | null> {
  if (id === STARTER_ID) return STARTER_SET;
  return store.getQuestionSet(id);
}

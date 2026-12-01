import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { AuthorQuestionInput, AuthorSetResponse, Question, QuestionSet } from '@/lib/types';
import { SLOT_COUNT } from '@/lib/types';
import { normSealedCode, sealedProblems, sealedSetId, SEALED_CODE_ALPHABET, SEALED_CODE_LENGTH } from '@/lib/engine';
import { ANSWER_MISSING } from '@/lib/engine/house';
import { ApiFailure } from './http';
import { randomFrom } from './session';
import { SlidingWindow } from './rateLimit';

/** At most 10 saves a minute per address (in memory, per server instance). */
export const authorPerIp = new SlidingWindow(10, 60_000);
export const AUTHOR_MAX_BODY = 32 * 1024;

const TEXT_MAX = 200;
const OPTION_MAX = 80;
const FACT_MAX = 300;
const NAME_MAX = 60;

export function newSealedCode(): string {
  return randomFrom(SEALED_CODE_ALPHABET, SEALED_CODE_LENGTH);
}

export function newEditKey(): string {
  return randomBytes(18).toString('base64url');
}

export function hashKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

export function keyMatches(given: string | null, hash: string): boolean {
  if (!given) return false;
  const a = Buffer.from(hashKey(given), 'hex');
  const b = Buffer.from(hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function requireCode(raw: string): string {
  const code = normSealedCode(raw);
  if (!code) throw new ApiFailure('not_found', 'No sealed set has that code.');
  return code;
}

function str(v: unknown, max: number, what: string): string {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw new ApiFailure('bad_request', `${what} must be text.`);
  const t = v.trim();
  if (t.length > max) throw new ApiFailure('validation', `${what} is longer than ${max} characters.`);
  return t;
}

/**
 * Reads an author's set. Drafts are allowed: empty fields are kept so the author can come back,
 * and the problems list says what still stops the set being played.
 */
export function parseAuthorSet(body: Record<string, unknown>): { name: string; questions: Question[] } {
  const name = str(body.name, NAME_MAX, 'The set name') || 'Sealed set';
  if (!Array.isArray(body.questions)) throw new ApiFailure('bad_request', '"questions" must be a list.');
  if (body.questions.length > SLOT_COUNT) throw new ApiFailure('validation', `A sealed set has ${SLOT_COUNT} questions.`);
  const questions: Question[] = body.questions.map((raw, i) => {
    const q = (raw ?? {}) as Record<string, unknown>;
    const opts = Array.isArray(q.options) ? q.options : [];
    const options = [0, 1, 2, 3].map((k) => str(opts[k], OPTION_MAX, `Question ${i + 1}, option ${'ABCD'[k]}`)) as Question['options'];
    const ci = q.correctIndex;
    const picked = ci === 0 || ci === 1 || ci === 2 || ci === 3;
    const correctIndex = picked ? ci : 0;
    const tag = q.tag === 'knowable' ? 'knowable' : 'unknowable';
    const fact = str(q.funFact, FACT_MAX, `Question ${i + 1}, fun fact`);
    return {
      id: `q_sealed_${String(i + 1).padStart(2, '0')}`,
      text: str(q.text, TEXT_MAX, `Question ${i + 1}`),
      options,
      correctIndex,
      tag,
      // Stored as A but marked, so the set cannot be played until the author picks one.
      themes: picked ? [] : [ANSWER_MISSING],
      funFact: fact || null,
    };
  });
  return { name, questions };
}

export function authorView(set: QuestionSet): AuthorSetResponse {
  const code = set.sealed?.code ?? set.id.replace(/^sealed_/, '');
  return {
    code,
    name: set.name,
    questions: set.questions.map(
      (q): AuthorQuestionInput => ({
        text: q.text,
        options: [...q.options] as AuthorQuestionInput['options'],
        correctIndex: q.themes.includes(ANSWER_MISSING) ? null : q.correctIndex,
        tag: q.tag,
        funFact: q.funFact,
      }),
    ),
    problems: sealedProblems(set.questions),
    updatedAt: set.updatedAt,
  };
}

export { sealedSetId };

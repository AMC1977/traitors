import type { CreateQuestionSetResponse, ImportError, Question, QuestionSet, QuestionSetsListResponse } from '@/lib/types';
import { parseQuestionRows } from '@/lib/engine';
import { STARTER_SET } from '@/lib/questions/starter';
import { getStore } from '@/lib/store';
import { ApiFailure, handle, json, readJsonObject, requireString } from '@/lib/server/http';
import { requireHost } from '@/lib/server/auth';
import { newId } from '@/lib/server/session';
import { findQuestionSet, normalizeQuestions, summarizeSet } from '@/lib/server/questions';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request): Promise<Response> {
  return handle(async () => {
    requireHost(req);
    const user = await getStore().listQuestionSets();
    user.sort((a, b) => b.updatedAt - a.updatedAt);
    const body: QuestionSetsListResponse = { sets: [STARTER_SET, ...user].map(summarizeSet) };
    return json(body);
  });
}

export async function POST(req: Request): Promise<Response> {
  return handle(async () => {
    requireHost(req);
    const store = getStore();
    const body = await readJsonObject(req);
    const name = requireString(body, 'name', { max: 60 });
    let questions: Question[] = [];
    let errors: ImportError[] = [];

    if (typeof body.fromSetId === 'string' && body.fromSetId) {
      const src = await findQuestionSet(store, body.fromSetId);
      if (!src) throw new ApiFailure('not_found', 'Question set not found.');
      questions = normalizeQuestions(src.questions, { freshIds: true });
    } else if (typeof body.pasteText === 'string') {
      const parsed = parseQuestionRows(body.pasteText);
      errors = parsed.errors;
      questions = normalizeQuestions(parsed.questions);
    } else if (body.questions !== undefined) {
      questions = normalizeQuestions(body.questions);
    }

    const set: QuestionSet = { id: newId('qs'), name, questions, updatedAt: Date.now(), readOnly: false };
    await store.saveQuestionSet(set);
    const res: CreateQuestionSetResponse = { id: set.id, errors };
    return json(res);
  });
}

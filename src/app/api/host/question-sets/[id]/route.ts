import type { OkResponse, QuestionSet, QuestionSetResponse } from '@/lib/types';
import { getStore } from '@/lib/store';
import { ApiFailure, handle, json, readJsonObject } from '@/lib/server/http';
import { requireHost } from '@/lib/server/auth';
import { STARTER_ID, findQuestionSet, normalizeQuestions } from '@/lib/server/questions';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx): Promise<Response> {
  return handle(async () => {
    requireHost(req);
    const { id } = await ctx.params;
    const set = await findQuestionSet(getStore(), id);
    if (!set) throw new ApiFailure('not_found', 'Question set not found.');
    const res: QuestionSetResponse = { set };
    return json(res);
  });
}

export async function PUT(req: Request, ctx: Ctx): Promise<Response> {
  return handle(async () => {
    requireHost(req);
    const { id } = await ctx.params;
    if (id === STARTER_ID) throw new ApiFailure('not_allowed', 'The starter bank is read-only. Duplicate it to edit.');
    const store = getStore();
    const existing = await store.getQuestionSet(id);
    if (!existing) throw new ApiFailure('not_found', 'Question set not found.');
    const body = await readJsonObject(req);
    const next: QuestionSet = { ...existing, updatedAt: Date.now(), readOnly: false };
    if (body.name !== undefined) {
      if (typeof body.name !== 'string' || !body.name.trim()) throw new ApiFailure('validation', 'The name must not be empty.');
      if (body.name.trim().length > 60) throw new ApiFailure('validation', 'The name is too long (max 60).');
      next.name = body.name.trim();
    }
    if (body.questions !== undefined) next.questions = normalizeQuestions(body.questions);
    await store.saveQuestionSet(next);
    const ok: OkResponse = { ok: true };
    return json(ok);
  });
}

export async function DELETE(req: Request, ctx: Ctx): Promise<Response> {
  return handle(async () => {
    requireHost(req);
    const { id } = await ctx.params;
    if (id === STARTER_ID) throw new ApiFailure('not_allowed', 'The starter bank cannot be deleted.');
    const store = getStore();
    const existing = await store.getQuestionSet(id);
    if (!existing) throw new ApiFailure('not_found', 'Question set not found.');
    await store.deleteQuestionSet(id);
    const ok: OkResponse = { ok: true };
    return json(ok);
  });
}

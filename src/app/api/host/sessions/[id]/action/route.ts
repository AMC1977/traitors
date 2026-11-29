import type { HostAction, HostActionResponse, QuestionSet } from '@/lib/types';
import { applyHostAction } from '@/lib/engine';
import { STARTER_SET } from '@/lib/questions/starter';
import { getStore } from '@/lib/store';
import { ApiFailure, handle, json, readJsonObject } from '@/lib/server/http';
import { requireHost } from '@/lib/server/auth';
import { mutateSession } from '@/lib/server/session';
import { buildHostView, questionSetsMap } from '@/lib/server/host';
import { STARTER_ID } from '@/lib/server/questions';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, ctx: Ctx): Promise<Response> {
  return handle(async () => {
    const arrivedAt = Date.now();
    requireHost(req);
    const { id } = await ctx.params;
    const store = getStore();
    const body = await readJsonObject(req);
    const action = body.action;
    if (!action || typeof action !== 'object' || typeof (action as { type?: unknown }).type !== 'string') {
      throw new ApiFailure('bad_request', 'Body must be { action: { type, ... } }.');
    }
    const hostAction = action as HostAction;

    let extraSet: QuestionSet | null = null;
    if (hostAction.type === 'load_question_set') {
      const setId = (hostAction as { setId?: unknown }).setId;
      if (typeof setId !== 'string' || !setId) throw new ApiFailure('bad_request', '"setId" is required.');
      if (setId !== STARTER_ID) {
        extraSet = await store.getQuestionSet(setId);
        if (!extraSet) throw new ApiFailure('not_found', 'Question set not found.');
      }
    }
    const questionSets = questionSetsMap(STARTER_SET, extraSet);

    const { state, now } = await mutateSession(
      id,
      'host',
      (s, engineCtx) => applyHostAction(s, hostAction, engineCtx, { questionSets }),
      store,
      arrivedAt,
    );
    const res: HostActionResponse = { ok: true, view: await buildHostView(state, now, store) };
    return json(res);
  });
}

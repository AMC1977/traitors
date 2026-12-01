import type { HostAction, HostActionResponse, QuestionSet } from '@/lib/types';
import { getStore } from '@/lib/store';
import { ApiFailure, handle, json, readJsonObject } from '@/lib/server/http';
import { requireHost } from '@/lib/server/auth';
import { withViewRev } from '@/lib/server/session';
import { checkHostActionSizes } from '@/lib/server/hostInput';
import { buildHostView } from '@/lib/server/host';
import { executeHostAction } from '@/lib/server/hostActions';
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
    checkHostActionSizes(hostAction);
    // Optional guard against repeated clicks: the console sends the phase seq (and
    // beat) it was showing. If the game has already moved on, the action is a no-op.
    const expectSeq = typeof body.expectSeq === 'number' ? body.expectSeq : null;
    const expectBeat = typeof body.expectBeat === 'number' ? body.expectBeat : null;

    let extraSet: QuestionSet | null = null;
    if (hostAction.type === 'load_question_set') {
      const setId = (hostAction as { setId?: unknown }).setId;
      if (typeof setId !== 'string' || !setId) throw new ApiFailure('bad_request', '"setId" is required.');
      if (setId !== STARTER_ID) {
        extraSet = await store.getQuestionSet(setId);
        if (!extraSet) throw new ApiFailure('not_found', 'Question set not found.');
      }
    }
    const { live, inputsRev, now, stale: extra } = await executeHostAction(store, id, hostAction, {
      actor: 'host',
      arrivedAt,
      expectSeq,
      expectBeat,
      extraSet,
    });
    // `stale: true` = ignored because the game had already moved past `expectSeq`.
    const res: HostActionResponse & { stale?: true } = {
      ok: true,
      view: withViewRev(await buildHostView(live, now, store), live, inputsRev),
    };
    if (extra) res.stale = true;
    return json(res);
  });
}

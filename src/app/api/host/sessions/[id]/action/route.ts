import type { HostAction, HostActionResponse, QuestionSet } from '@/lib/types';
import { applyHostAction } from '@/lib/engine';
import { STARTER_SET } from '@/lib/questions/starter';
import { getStore } from '@/lib/store';
import { ApiFailure, handle, json, readJsonObject } from '@/lib/server/http';
import { requireHost } from '@/lib/server/auth';
import { makeCtx, runSession, withViewRev } from '@/lib/server/session';
import { STEP_ACTIONS, checkHostActionSizes } from '@/lib/server/hostInput';
import { buildHostView, questionSetsMap } from '@/lib/server/host';
import { STARTER_ID } from '@/lib/server/questions';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

/** After a deadline, how long a host step waits for taps that arrived before it to be saved. */
const HOST_DEADLINE_SETTLE_MS = 1500;
/** Short settle before a host step during a timed step. */
const HOST_STEP_SETTLE_MS = 250;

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
    const questionSets = questionSetsMap(STARTER_SET, extraSet);

    // Let taps that arrived before this click land first, so they count rather than
    // being refused by the post-save check. Two cases:
    // - a deadline passed within the last moments: wait until every input that arrived
    //   before it has had time to be saved;
    // - a step action during play (next, end now, ...): a short settle.
    if (STEP_ACTIONS.has(hostAction.type)) {
      const meta = await store.getSessionMeta(id);
      let waitMs = 0;
      if (meta?.wakeAt && meta.wakeAt > 0 && meta.wakeAt <= arrivedAt && arrivedAt - meta.wakeAt < HOST_DEADLINE_SETTLE_MS) {
        waitMs = HOST_DEADLINE_SETTLE_MS - (arrivedAt - meta.wakeAt);
      }
      if (meta?.wakeAt !== null && meta?.wakeAt !== undefined) waitMs = Math.max(waitMs, HOST_STEP_SETTLE_MS);
      if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
    }

    // The action takes effect when it runs (after any settle wait).
    const effectiveAt = Math.max(arrivedAt, Date.now());
    const { live, inputsRev, now, extra } = await runSession<boolean>(
      id,
      (s, t) => {
        if (expectSeq !== null && STEP_ACTIONS.has(hostAction.type)) {
          const seq = s.phase?.seq ?? null;
          const beat = s.phase?.beatIndex ?? null;
          if (seq !== expectSeq || (expectBeat !== null && beat !== expectBeat)) return { ok: true, state: s, extra: true };
        }
        const r = applyHostAction(s, hostAction, makeCtx(t, 'host'), { questionSets });
        return r.ok ? { ok: true, state: r.state, extra: false } : r;
      },
      store,
      { now: effectiveAt, forceSync: true, persistTo: 'now' },
    );
    // `stale: true` = ignored because the game had already moved past `expectSeq`.
    const res: HostActionResponse & { stale?: true } = {
      ok: true,
      view: withViewRev(await buildHostView(live, now, store), live, inputsRev),
    };
    if (extra) res.stale = true;
    return json(res);
  });
}

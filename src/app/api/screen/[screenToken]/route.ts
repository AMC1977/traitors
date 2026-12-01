import type { UnchangedResponse } from '@/lib/types';
import { screenView } from '@/lib/engine';
import { getStore, PRESENCE_WRITE_MS } from '@/lib/store';
import { ApiFailure, handle, json, parseSince } from '@/lib/server/http';
import { cursorOf, runSession, unchangedOk, viewRev, withViewRev } from '@/lib/server/session';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ screenToken: string }> };

export async function GET(req: Request, ctx: Ctx): Promise<Response> {
  return handle(async () => {
    const now0 = Date.now();
    const { screenToken } = await ctx.params;
    const store = getStore();
    const sessionId = await store.findSessionIdByScreenToken(screenToken);
    if (!sessionId) throw new ApiFailure('not_found', 'Screen link not found.');
    const since = parseSince(req);

    // Fast path: cheap columns only. Screen presence goes to its own column.
    const meta = await store.getSessionMeta(sessionId);
    if (meta && (meta.screenSeenAt == null || now0 - meta.screenSeenAt > PRESENCE_WRITE_MS)) {
      await store.touchScreenPresence(sessionId, now0);
    }
    if (since !== null && meta && cursorOf(meta.rev, meta.inputsRev) === since && (meta.wakeAt === null || now0 < meta.wakeAt)) {
      const unchanged: UnchangedResponse = { unchanged: true, rev: since, serverNow: now0 };
      return json(unchanged);
    }

    const { live, inputsRev, now } = await runSession(sessionId, (s) => ({ ok: true, state: s, extra: undefined }), store, {
      readOnly: true,
      persist: 'lagging',
    });
    const rev = viewRev(live, inputsRev);
    if (unchangedOk(since, rev, live)) {
      const unchanged: UnchangedResponse = { unchanged: true, rev, serverNow: now };
      return json(unchanged);
    }
    return json(withViewRev(screenView(live, now), live, inputsRev));
  });
}

import type { UnchangedResponse } from '@/lib/types';
import { screenView, touchScreen } from '@/lib/engine';
import { getStore } from '@/lib/store';
import { ApiFailure, handle, json, parseSince } from '@/lib/server/http';
import { runSession } from '@/lib/server/session';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ screenToken: string }> };

export async function GET(req: Request, ctx: Ctx): Promise<Response> {
  return handle(async () => {
    const { screenToken } = await ctx.params;
    const store = getStore();
    const sessionId = await store.findSessionIdByScreenToken(screenToken);
    if (!sessionId) throw new ApiFailure('not_found', 'Screen link not found.');
    const since = parseSince(req);
    const { state, now } = await runSession(
      sessionId,
      (s, t) => ({ ok: true, state: touchScreen(s, t) ?? s, extra: undefined }),
      store,
    );
    if (since !== null && since === state.rev) {
      const unchanged: UnchangedResponse = { unchanged: true, rev: state.rev, serverNow: now };
      return json(unchanged);
    }
    return json(screenView(state, now));
  });
}

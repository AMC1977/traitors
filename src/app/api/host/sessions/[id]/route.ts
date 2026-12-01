import type { OkResponse, UnchangedResponse } from '@/lib/types';
import { getStore } from '@/lib/store';
import { ApiFailure, handle, json, parseSince } from '@/lib/server/http';
import { forgetState } from '@/lib/server/stateCache';
import { requireHost } from '@/lib/server/auth';
import { cursorOf, loadTicked, unchangedOk, viewRev, withViewRev } from '@/lib/server/session';
import { buildHostView } from '@/lib/server/host';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx): Promise<Response> {
  return handle(async () => {
    requireHost(req);
    const now0 = Date.now();
    const { id } = await ctx.params;
    const store = getStore();
    // Optional `?since=` fast path, as for phones (two cheap columns, no state).
    // Presence is merged only on full loads.
    const since = parseSince(req);
    if (since !== null) {
      const meta = await store.getSessionMeta(id);
      if (!meta) throw new ApiFailure('not_found', 'Session not found.');
      if (cursorOf(meta.rev, meta.inputsRev) === since && (meta.wakeAt === null || now0 < meta.wakeAt)) {
        const unchanged: UnchangedResponse = { unchanged: true, rev: since, serverNow: now0 };
        return json(unchanged);
      }
    }
    const { live, inputsRev, now } = await loadTicked(id, store);
    if (unchangedOk(since, viewRev(live, inputsRev), live)) {
      const unchanged: UnchangedResponse = { unchanged: true, rev: since as number, serverNow: now };
      return json(unchanged);
    }
    return json(withViewRev(await buildHostView(live, now, store), live, inputsRev));
  });
}

export async function DELETE(req: Request, ctx: Ctx): Promise<Response> {
  return handle(async () => {
    requireHost(req);
    const { id } = await ctx.params;
    const store = getStore();
    const existing = await store.getSession(id);
    if (!existing) throw new ApiFailure('not_found', 'Session not found.');
    await store.deleteSession(id);
    forgetState(store, id);
    const ok: OkResponse = { ok: true };
    return json(ok);
  });
}

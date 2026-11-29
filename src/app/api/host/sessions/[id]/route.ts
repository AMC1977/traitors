import type { OkResponse } from '@/lib/types';
import { getStore } from '@/lib/store';
import { ApiFailure, handle, json } from '@/lib/server/http';
import { requireHost } from '@/lib/server/auth';
import { loadTicked } from '@/lib/server/session';
import { buildHostView } from '@/lib/server/host';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx): Promise<Response> {
  return handle(async () => {
    requireHost(req);
    const { id } = await ctx.params;
    const store = getStore();
    const { state, now } = await loadTicked(id, store);
    return json(await buildHostView(state, now, store));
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
    const ok: OkResponse = { ok: true };
    return json(ok);
  });
}

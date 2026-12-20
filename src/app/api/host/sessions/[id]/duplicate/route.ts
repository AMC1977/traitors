import type { CreateSessionResponse } from '@/lib/types';
import { duplicateSession } from '@/lib/engine';
import { getStore } from '@/lib/store';
import { ApiFailure, handle, json, readJsonObject } from '@/lib/server/http';
import { requireHost } from '@/lib/server/auth';
import { requestOrigin } from '@/lib/server/origin';
import { withCreatorOrigin } from '@/lib/engine';
import { insertNewSession, makeCtx } from '@/lib/server/session';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, ctx: Ctx): Promise<Response> {
  return handle(async () => {
    requireHost(req);
    const { id } = await ctx.params;
    const store = getStore();
    const body = await readJsonObject(req);
    let name: string | undefined;
    if (body.name !== undefined && body.name !== null) {
      if (typeof body.name !== 'string') throw new ApiFailure('bad_request', '"name" must be a string.');
      const t = body.name.trim();
      if (t.length > 60) throw new ApiFailure('validation', 'The name is too long (max 60).');
      if (t) name = t;
    }
    const src = await store.getSession(id);
    if (!src) throw new ApiFailure('not_found', 'Session not found.');
    const state = duplicateSession(src.state, name ? { name } : {}, makeCtx(Date.now(), 'host'));
    const saved = await insertNewSession(withCreatorOrigin(state, requestOrigin(req, Date.now())), store);
    const res: CreateSessionResponse = { sessionId: saved.id };
    return json(res);
  });
}

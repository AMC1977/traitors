import type { JoinRequestStatusResponse } from '@/lib/types';
import { getStore } from '@/lib/store';
import { ApiFailure, handle, json } from '@/lib/server/http';
import { secretsEqual, sessionIdForJoinCode } from '@/lib/server/join';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ code: string; requestId: string }> };

export async function GET(req: Request, ctx: Ctx): Promise<Response> {
  return handle(async () => {
    const { code, requestId } = await ctx.params;
    const secret = new URL(req.url).searchParams.get('secret') ?? '';
    const store = getStore();
    const sessionId = await sessionIdForJoinCode(store, code);
    const stored = await store.getSession(sessionId);
    if (!stored) throw new ApiFailure('not_found', 'Request not found.');
    const jr = stored.state.joinRequests.find((r) => r.id === requestId);
    if (!jr || !secret || !secretsEqual(secret, jr.secret)) throw new ApiFailure('not_found', 'Request not found.');
    const body: JoinRequestStatusResponse = { status: jr.status };
    if (jr.status === 'approved') {
      const p = stored.state.players.find((x) => x.id === jr.playerId);
      if (p && p.token && p.status !== 'removed') body.playerToken = p.token;
      else body.status = 'rejected';
    }
    return json(body);
  });
}

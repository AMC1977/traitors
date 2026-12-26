import type { CreateSessionResponse } from '@/lib/types';
import { getStore } from '@/lib/store';
import { handle, json } from '@/lib/server/http';
import { requireHost } from '@/lib/server/auth';
import { requestOrigin } from '@/lib/server/origin';
import { replayGame } from '@/lib/server/replay';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

/** Console: a new game with the same players. */
export async function POST(req: Request, ctx: Ctx): Promise<Response> {
  return handle(async () => {
    requireHost(req);
    const { id } = await ctx.params;
    const run = await replayGame(getStore(), id, { actor: 'host', origin: requestOrigin(req, Date.now()) });
    const res: CreateSessionResponse = { sessionId: run.sessionId };
    return json(res);
  });
}

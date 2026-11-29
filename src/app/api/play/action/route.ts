import type { PlayerAction, PlayerActionResponse } from '@/lib/types';
import { applyPlayerAction, playerView } from '@/lib/engine';
import { ApiFailure, handle, json, readJsonObject } from '@/lib/server/http';
import { healRowIfStale, mutateAsPlayer, resolvePlayerRequest } from '@/lib/server/player';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request): Promise<Response> {
  return handle(async () => {
    const pr = await resolvePlayerRequest(req);
    const body = await readJsonObject(req);
    const action = body.action;
    if (!action || typeof action !== 'object' || typeof (action as { type?: unknown }).type !== 'string') {
      throw new ApiFailure('bad_request', 'Body must be { action: { type, ... } }.');
    }
    const { state, now } = await mutateAsPlayer(pr, (s, ctx) =>
      applyPlayerAction(s, pr.playerId, pr.deviceId, action as PlayerAction, ctx),
    );
    await healRowIfStale(pr, state);
    const res: PlayerActionResponse = { ok: true, view: playerView(state, pr.playerId, now) };
    return json(res);
  });
}

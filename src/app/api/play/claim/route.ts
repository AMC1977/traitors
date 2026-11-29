import type { ClaimResponse } from '@/lib/types';
import { claimDevice, playerView } from '@/lib/engine';
import { handle, json, readJsonObject } from '@/lib/server/http';
import { mutateAsPlayer, requireDeviceId, resolvePlayerRequest } from '@/lib/server/player';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request): Promise<Response> {
  return handle(async () => {
    const pr = await resolvePlayerRequest(req);
    const body = await readJsonObject(req);
    const deviceId = requireDeviceId(body.deviceId);
    const { state, now } = await mutateAsPlayer(
      { ...pr, deviceId },
      (s, ctx) => claimDevice(s, pr.playerId, deviceId, ctx),
      { skipDeviceCheck: true, forceSync: true },
    );
    const res: ClaimResponse = { ok: true, view: playerView(state, pr.playerId, now) };
    return json(res);
  });
}

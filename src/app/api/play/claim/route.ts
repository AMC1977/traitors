import type { ClaimResponse } from '@/lib/types';
import { claimDevice, playerView } from '@/lib/engine';
import { handle, json, readJsonObject } from '@/lib/server/http';
import { withViewRev } from '@/lib/server/session';
import { mutateAsPlayer, requireDeviceId, resolvePlayerRequest } from '@/lib/server/player';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request): Promise<Response> {
  return handle(async () => {
    const pr = await resolvePlayerRequest(req);
    const body = await readJsonObject(req);
    const deviceId = requireDeviceId(body.deviceId);
    const { live, inputsRev, now } = await mutateAsPlayer(
      { ...pr, deviceId },
      (s, ctx) => claimDevice(s, pr.playerId, deviceId, ctx),
      // Everyone claims at once when the lobby opens: allow a longer CAS queue.
      { skipDeviceCheck: true, forceSync: true, maxAttempts: 30 },
    );
    const res: ClaimResponse = { ok: true, view: withViewRev(playerView(live, pr.playerId, now), live, inputsRev) };
    return json(res);
  });
}

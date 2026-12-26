import type { PlayReplayResponse } from '@/lib/types';
import { ApiFailure, handle, json } from '@/lib/server/http';
import { requestOrigin } from '@/lib/server/origin';
import { isMoved } from '@/lib/server/session';
import { playerExists, resolvePlayerRequest } from '@/lib/server/player';
import { replayGame } from '@/lib/server/replay';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** A house host's phone: a new game with the same players. Returns the host's own new link. */
export async function POST(req: Request): Promise<Response> {
  return handle(async () => {
    const pr = await resolvePlayerRequest(req);
    const run = await replayGame(pr.store, pr.sessionId, {
      actor: `player:${pr.playerId}`,
      origin: requestOrigin(req, pr.arrivedAt),
      check: (s) => {
        if (!playerExists(s, pr.playerId)) return 'This link is no longer valid.';
        if (isMoved(s, pr.playerId, pr.deviceId)) return 'This player is now using another device.';
        if (s.settings.mode !== 'house') return 'Only a house party is hosted from a phone.';
        const me = s.players.find((p) => p.id === pr.playerId)!;
        return me.isHost && me.status !== 'removed' ? null : 'Only the host can do that.';
      },
    });
    const token = run.tokens[pr.playerId];
    if (!token) throw new ApiFailure('not_found', 'Your link to the new game is missing. Open it from the console.');
    const res: PlayReplayResponse = { path: `/play/${token}` };
    return json(res);
  });
}

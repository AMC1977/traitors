import type { HostAction, PlayerActionResponse } from '@/lib/types';
import { playerView } from '@/lib/engine';
import { ApiFailure, handle, json, readJsonObject } from '@/lib/server/http';
import { checkHostActionSizes } from '@/lib/server/hostInput';
import { executeHostAction } from '@/lib/server/hostActions';
import { isMoved, withViewRev } from '@/lib/server/session';
import { playerExists, resolvePlayerRequest } from '@/lib/server/player';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** What a house host may do from their phone (TECH_SPEC 17.7). */
const HOST_PHONE_ACTIONS = new Set(['start', 'next', 'pause', 'resume', 'add_time', 'end_now', 'close_answers', 'approve_rejoin', 'reject_rejoin', 'remove_player']);

export async function POST(req: Request): Promise<Response> {
  return handle(async () => {
    const pr = await resolvePlayerRequest(req);
    const body = await readJsonObject(req);
    const action = body.action;
    if (!action || typeof action !== 'object' || typeof (action as { type?: unknown }).type !== 'string') {
      throw new ApiFailure('bad_request', 'Body must be { action: { type, ... } }.');
    }
    const hostAction = action as HostAction;
    if (!HOST_PHONE_ACTIONS.has(hostAction.type)) throw new ApiFailure('not_allowed', 'The host cannot do that from a phone.');
    checkHostActionSizes(hostAction);
    const { live, inputsRev, now } = await executeHostAction(pr.store, pr.sessionId, hostAction, {
      actor: `player:${pr.playerId}`,
      arrivedAt: pr.arrivedAt,
      expectSeq: typeof body.expectSeq === 'number' ? body.expectSeq : null,
      expectBeat: typeof body.expectBeat === 'number' ? body.expectBeat : null,
      check: (s) => {
        if (!playerExists(s, pr.playerId)) return 'This link is no longer valid.';
        if (isMoved(s, pr.playerId, pr.deviceId)) return 'This player is now using another device.';
        if (s.settings.mode !== 'house') return 'Only a house party is hosted from a phone.';
        const me = s.players.find((p) => p.id === pr.playerId)!;
        if (!me.isHost || me.status === 'removed') return 'Only the host can do that.';
        if (hostAction.type === 'remove_player' && hostAction.playerId === me.id) return 'The host cannot remove themselves.';
        return null;
      },
    });
    const res: PlayerActionResponse = { ok: true, view: withViewRev(playerView(live, pr.playerId, now), live, inputsRev) };
    return json(res);
  });
}

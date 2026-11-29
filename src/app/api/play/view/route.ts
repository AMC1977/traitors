import type { MovedResponse, UnchangedResponse } from '@/lib/types';
import { playerView, touchPlayer } from '@/lib/engine';
import { handle, json, parseSince } from '@/lib/server/http';
import { isMoved, runSession } from '@/lib/server/session';
import { playerExists, resolvePlayerRequest } from '@/lib/server/player';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request): Promise<Response> {
  return handle(async () => {
    const pr = await resolvePlayerRequest(req);
    const since = parseSince(req);
    const { state, now, extra } = await runSession<'moved' | 'ok'>(
      pr.sessionId,
      (s, t) => {
        if (!playerExists(s, pr.playerId)) return { ok: false, error: 'unauthorized', message: 'This link is no longer valid.' };
        if (isMoved(s, pr.playerId, pr.deviceId)) return { ok: true, state: s, extra: 'moved' };
        return { ok: true, state: touchPlayer(s, pr.playerId, t) ?? s, extra: 'ok' };
      },
      pr.store,
    );
    if (extra === 'moved') {
      const moved: MovedResponse = { movedToAnotherDevice: true, serverNow: now };
      return json(moved);
    }
    if (since !== null && since === state.rev) {
      const unchanged: UnchangedResponse = { unchanged: true, rev: state.rev, serverNow: now };
      return json(unchanged);
    }
    return json(playerView(state, pr.playerId, now));
  });
}

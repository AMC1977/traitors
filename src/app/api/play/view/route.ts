import type { MovedResponse, UnchangedResponse } from '@/lib/types';
import { playerView, touchPlayer } from '@/lib/engine';
import { presenceInState } from '@/lib/store';
import { handle, json, parseSince } from '@/lib/server/http';
import { isMoved, cursorOf, runSession, unchangedOk, viewRev, withViewRev } from '@/lib/server/session';
import { healRowIfStale, playerExists, resolvePlayerRequest, rowMatchesDevice, touchPresence } from '@/lib/server/player';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request): Promise<Response> {
  return handle(async () => {
    const pr = await resolvePlayerRequest(req);
    const since = parseSince(req);
    const now0 = pr.arrivedAt;

    // Fast path (requester is the device the token row names): token row + two
    // session columns; the state is not read. A row mismatch is never trusted as
    // "moved": it falls through to the state below.
    const rowOk = rowMatchesDevice(pr);
    if (rowOk) await touchPresence(pr, now0);
    if (rowOk && since !== null) {
      const meta = await pr.store.getSessionMeta(pr.sessionId);
      if (meta && cursorOf(meta.rev, meta.inputsRev) === since && (meta.wakeAt === null || now0 < meta.wakeAt)) {
        const unchanged: UnchangedResponse = { unchanged: true, rev: since, serverNow: now0 };
        return json(unchanged);
      }
    }

    // Slow path: load, tick, build the view.
    const { state, live, inputsRev, now, extra } = await runSession<'moved' | 'ok'>(
      pr.sessionId,
      (s, t) => {
        if (!playerExists(s, pr.playerId)) return { ok: false, error: 'unauthorized', message: 'This link is no longer valid.' };
        if (isMoved(s, pr.playerId, pr.deviceId)) return { ok: true, state: s, extra: 'moved' };
        const p = s.players.find((x) => x.id === pr.playerId)!;
        // Presence is kept on the token row. The state is only touched to record the
        // first briefing open, or in bot sessions (bots read presence from the state).
        const needsState = (s.status === 'published' && p.briefingOpenedAt == null) || presenceInState(s);
        return { ok: true, state: needsState ? touchPlayer(s, pr.playerId, t) ?? s : s, extra: 'ok' };
      },
      pr.store,
      { readOnly: true, persist: 'lagging' },
    );
    await healRowIfStale(pr, state);
    if (extra === 'moved') {
      const moved: MovedResponse = { movedToAnotherDevice: true, serverNow: now };
      return json(moved);
    }
    const rev = viewRev(live, inputsRev);
    if (unchangedOk(since, rev, live)) {
      const unchanged: UnchangedResponse = { unchanged: true, rev, serverNow: now };
      return json(unchanged);
    }
    return json(withViewRev(playerView(live, pr.playerId, now), live, inputsRev));
  });
}

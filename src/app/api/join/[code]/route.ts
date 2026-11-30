import type { JoinInfoResponse, JoinRequestCreated } from '@/lib/types';
import { createJoinRequest } from '@/lib/engine';
import { getStore } from '@/lib/store';
import { ApiFailure, handle, json, readJsonObject } from '@/lib/server/http';
import { loadTicked, makeCtx, runSession } from '@/lib/server/session';
import { sessionIdForJoinCode } from '@/lib/server/join';
import { requireDeviceId } from '@/lib/server/player';
import { clientIp } from '@/lib/server/rateLimit';
import { deviceLabel, joinPerIp, joinPerSession } from '@/lib/server/joinLimit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ code: string }> };

export async function GET(_req: Request, ctx: Ctx): Promise<Response> {
  return handle(async () => {
    const { code } = await ctx.params;
    const store = getStore();
    const sessionId = await sessionIdForJoinCode(store, code);
    const { state } = await loadTicked(sessionId, store);
    // Public roster only: names and team names/colours. Built field by field.
    const teams = new Map(state.teams.map((t) => [t.id, t]));
    const body: JoinInfoResponse = {
      sessionName: state.name,
      open: state.status === 'published' || state.status === 'lobby' || state.status === 'in_game',
      players: state.players
        .filter((p) => p.status !== 'removed' && p.status !== 'watcher')
        .map((p) => ({
          id: p.id,
          name: p.name,
          teamName: teams.get(p.teamId)?.name ?? '',
          teamColour: teams.get(p.teamId)?.colour ?? '#888888',
        })),
    };
    return json(body);
  });
}

export async function POST(req: Request, ctx: Ctx): Promise<Response> {
  return handle(async () => {
    const { code } = await ctx.params;
    const store = getStore();
    const ip = clientIp(req);
    if (!joinPerIp.take(ip)) throw new ApiFailure('not_allowed', 'Too many join requests. Wait a minute and try again.', 429);
    const sessionId = await sessionIdForJoinCode(store, code);
    if (!joinPerSession.take(sessionId)) {
      throw new ApiFailure('not_allowed', 'This game is getting too many join requests. Wait a minute and try again.', 429);
    }
    // TODO(engine): pass `label` to createJoinRequest once it accepts a device label.
    const label = deviceLabel(req.headers.get('user-agent'));
    void label;
    const body = await readJsonObject(req);
    if (typeof body.playerId !== 'string' || !body.playerId) throw new ApiFailure('bad_request', '"playerId" is required.');
    const playerId = body.playerId;
    const deviceId = requireDeviceId(body.deviceId);
    const { extra } = await runSession<{ requestId: string; secret: string }>(
      sessionId,
      (s, now) => {
        const out = createJoinRequest(s, playerId, deviceId, makeCtx(now, `player:${playerId}`));
        if (!out.result.ok) return out.result;
        if (!out.requestId || !out.secret) return { ok: false, error: 'server_error', message: 'Join request was not created.' };
        return { ok: true, state: out.result.state, extra: { requestId: out.requestId, secret: out.secret } };
      },
      store,
    );
    const res: JoinRequestCreated = { requestId: extra.requestId, requestSecret: extra.secret };
    return json(res);
  });
}

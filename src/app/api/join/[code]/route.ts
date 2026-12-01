import type { JoinInfoResponse, JoinRequestCreated } from '@/lib/types';
import { createJoinRequest } from '@/lib/engine';
import { getStore } from '@/lib/store';
import { ApiFailure, handle, json, readJsonObject } from '@/lib/server/http';
import { loadTicked, makeCtx, runSession } from '@/lib/server/session';
import { loadStored } from '@/lib/server/stateCache';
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
          claimed: p.joinedAt != null || p.activeDeviceId != null,
        })),
    };
    if (state.settings.mode === 'house') {
      body.mode = 'house';
      body.partyName = state.name;
      body.open = state.status === 'lobby' || state.status === 'in_game';
      body.hasHost = state.players.some((p) => p.isHost && p.status !== 'removed');
      // A table of 8 is full; after the first eyes down newcomers can only watch.
      const seated = state.players.filter((p) => p.status !== 'removed' && p.status !== 'watcher').length;
      body.canJoinNew = (state.status === 'lobby' || state.status === 'in_game') && seated < 8;
    }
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
    const body = await readJsonObject(req);
    const rawDevice = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
    // The per-session cap stops a flood of fake requests; a device already active in
    // this session (a real guest reconnecting) is never held back by it.
    const loaded = await loadStored(store, sessionId);
    const knownDevice =
      !!rawDevice &&
      !!loaded &&
      (loaded.stored.state.players.some((p) => p.activeDeviceId === rawDevice) ||
        loaded.stored.state.joinRequests.some((j) => j.deviceId === rawDevice && j.status === 'approved'));
    if (!knownDevice && !joinPerSession.take(sessionId)) {
      throw new ApiFailure('not_allowed', 'This game is getting too many join requests. Wait a minute and try again.', 429);
    }
    const label = deviceLabel(req.headers.get('user-agent'));
    if (typeof body.playerId !== 'string' || !body.playerId) throw new ApiFailure('bad_request', '"playerId" is required.');
    const playerId = body.playerId;
    const deviceId = requireDeviceId(body.deviceId);
    const { extra } = await runSession<{ requestId: string; secret: string }>(
      sessionId,
      (s, now) => {
        const out = createJoinRequest(s, playerId, deviceId, makeCtx(now, `player:${playerId}`), label);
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

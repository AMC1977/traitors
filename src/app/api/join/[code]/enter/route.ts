import type { HouseEnterResponse } from '@/lib/types';
import { houseEnter, withHostOrigin } from '@/lib/engine';
import { requestOrigin } from '@/lib/server/origin';
import { getStore } from '@/lib/store';
import { ApiFailure, handle, json, readJsonObject } from '@/lib/server/http';
import { makeCtx, runSession } from '@/lib/server/session';
import { sessionIdForJoinCode } from '@/lib/server/join';
import { requireDeviceId } from '@/lib/server/player';
import { clientIp } from '@/lib/server/rateLimit';
import { joinPerIp, joinPerSession, pinFailures } from '@/lib/server/joinLimit';
import { failureDelay, isLockedOut, recordFailure } from '@/lib/server/loginLimit';
import { loadStored } from '@/lib/server/stateCache';
import { secretsEqual } from '@/lib/server/join';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ code: string }> };

/** House party: join by name, or as the host with the party PIN (TECH_SPEC 17.7). */
export async function POST(req: Request, ctx: Ctx): Promise<Response> {
  return handle(async () => {
    const { code } = await ctx.params;
    const store = getStore();
    const ip = clientIp(req);
    if (!joinPerIp.take(ip)) throw new ApiFailure('not_allowed', 'Too many tries. Wait a minute and try again.', 429);
    const sessionId = await sessionIdForJoinCode(store, code);
    if (!joinPerSession.take(sessionId)) throw new ApiFailure('not_allowed', 'This party is getting too many join requests. Wait a minute and try again.', 429);
    const body = await readJsonObject(req);
    const deviceId = requireDeviceId(body.deviceId);
    const name = typeof body.name === 'string' ? body.name : '';
    let asHost = false;
    if (body.hostPin !== undefined && body.hostPin !== null && body.hostPin !== '') {
      if (typeof body.hostPin !== 'string') throw new ApiFailure('bad_request', 'hostPin must be text.');
      const pin = (await loadStored(store, sessionId))?.stored.state.hostPin ?? null;
      if (!pin) throw new ApiFailure('validation', 'This party has no PIN. Set one on the console.');
      const key = `${sessionId}:${pin}`;
      if (isLockedOut(ip) || pinFailures.isOver(key)) {
        throw new ApiFailure('not_allowed', 'Too many wrong PINs. Wait a few minutes, or change the PIN on the console.', 429);
      }
      if (!secretsEqual(body.hostPin.trim(), pin)) {
        recordFailure(ip);
        pinFailures.record(key);
        await failureDelay();
        throw new ApiFailure('unauthorized', 'That PIN is not right. It is on the console, on the Join tab.');
      }
      asHost = true;
    }
    const { extra } = await runSession<HouseEnterResponse>(
      sessionId,
      (s, now) => {
        const out = houseEnter(s, { name, deviceId, asHost }, makeCtx(now, 'system'));
        if (!out.result.ok) return out.result;
        if (out.needsApproval) return { ok: true, state: s, extra: { needsApproval: true, playerId: out.playerId! } };
        // The host's own join is recorded for the console (where the party is hosted from).
        const next = asHost && out.playerId ? withHostOrigin(out.result.state, requestOrigin(req, now), out.playerId) : out.result.state;
        return { ok: true, state: next, extra: { token: out.token! } };
      },
      store,
      { forceSync: true },
    );
    return json(extra);
  });
}

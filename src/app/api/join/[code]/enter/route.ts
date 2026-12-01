import type { HouseEnterResponse } from '@/lib/types';
import { houseEnter } from '@/lib/engine';
import { getStore } from '@/lib/store';
import { ApiFailure, handle, json, readJsonObject } from '@/lib/server/http';
import { makeCtx, runSession } from '@/lib/server/session';
import { sessionIdForJoinCode } from '@/lib/server/join';
import { requireDeviceId } from '@/lib/server/player';
import { clientIp } from '@/lib/server/rateLimit';
import { joinPerIp, joinPerSession } from '@/lib/server/joinLimit';
import { passcodeMatches } from '@/lib/server/auth';
import { failureDelay, isLockedOut, recordFailure } from '@/lib/server/loginLimit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ code: string }> };

/** House party: join by name, or as the host with the console passcode (TECH_SPEC 17.7). */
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
    if (body.hostPasscode !== undefined && body.hostPasscode !== null && body.hostPasscode !== '') {
      if (typeof body.hostPasscode !== 'string') throw new ApiFailure('bad_request', 'hostPasscode must be text.');
      if (isLockedOut(ip)) throw new ApiFailure('not_allowed', 'Too many wrong passcodes. Wait a few minutes and try again.', 429);
      if (!passcodeMatches(body.hostPasscode)) {
        recordFailure(ip);
        await failureDelay();
        throw new ApiFailure('unauthorized', 'That passcode is not right.');
      }
      asHost = true;
    }
    const { extra } = await runSession<HouseEnterResponse>(
      sessionId,
      (s, now) => {
        const out = houseEnter(s, { name, deviceId, asHost }, makeCtx(now, 'system'));
        if (!out.result.ok) return out.result;
        if (out.needsApproval) return { ok: true, state: s, extra: { needsApproval: true, playerId: out.playerId! } };
        return { ok: true, state: out.result.state, extra: { token: out.token! } };
      },
      store,
      { forceSync: true },
    );
    return json(extra);
  });
}

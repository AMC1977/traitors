import type { OkResponse } from '@/lib/types';
import { apiError, handle, json, readJsonObject } from '@/lib/server/http';
import { hostCookieHeader, isHost, passcodeMatches } from '@/lib/server/auth';
import { clientIp, failureDelay, isLockedOut, recordFailure } from '@/lib/server/loginLimit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request): Promise<Response> {
  return handle(async () => {
    const ip = clientIp(req);
    // A request already carrying a valid host cookie is never locked out.
    const trusted = isHost(req);
    if (!trusted && isLockedOut(ip)) {
      await failureDelay();
      return apiError('unauthorized', 'Too many wrong passcodes. Wait a minute and try again.');
    }
    const body = await readJsonObject(req);
    const passcode = typeof body.passcode === 'string' ? body.passcode : '';
    if (!passcode || !passcodeMatches(passcode)) {
      if (!trusted) recordFailure(ip);
      await failureDelay();
      return apiError('unauthorized', 'Wrong passcode.');
    }
    const ok: OkResponse = { ok: true };
    return json(ok, 200, { 'Set-Cookie': hostCookieHeader() });
  });
}

import type { OkResponse } from '@/lib/types';
import { apiError, handle, json, readJsonObject } from '@/lib/server/http';
import { hostCookieHeader, passcodeMatches } from '@/lib/server/auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request): Promise<Response> {
  return handle(async () => {
    const body = await readJsonObject(req);
    const passcode = typeof body.passcode === 'string' ? body.passcode : '';
    if (!passcode || !passcodeMatches(passcode)) return apiError('unauthorized', 'Wrong passcode.');
    const ok: OkResponse = { ok: true };
    return json(ok, 200, { 'Set-Cookie': hostCookieHeader() });
  });
}

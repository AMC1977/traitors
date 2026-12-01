import type { OkResponse } from '@/lib/types';
import { handle, json } from '@/lib/server/http';
import { clearHostCookieHeader } from '@/lib/server/auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(): Promise<Response> {
  return handle(async () => {
    const ok: OkResponse = { ok: true };
    return json(ok, 200, { 'Set-Cookie': clearHostCookieHeader() });
  });
}

import type { HostMeResponse } from '@/lib/types';
import { handle, json } from '@/lib/server/http';
import { isHost } from '@/lib/server/auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request): Promise<Response> {
  return handle(async () => {
    const body: HostMeResponse = { authed: isHost(req) };
    return json(body);
  });
}

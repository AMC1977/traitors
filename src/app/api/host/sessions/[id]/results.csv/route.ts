import { resultsCsv } from '@/lib/engine';
import { ApiFailure, handle, text } from '@/lib/server/http';
import { requireHost } from '@/lib/server/auth';
import { loadTicked } from '@/lib/server/session';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx): Promise<Response> {
  return handle(async () => {
    requireHost(req);
    const { id } = await ctx.params;
    const { live: state } = await loadTicked(id);
    // A real house game's console sees no hidden data until the end (TECH_SPEC 17.5).
    if (state.settings.mode === 'house' && !state.isRehearsal && state.status !== 'ended') {
      throw new ApiFailure('wrong_status', 'The results unlock when the game ends.');
    }
    const filename = `traitors-${state.joinCode}-results.csv`;
    return text(resultsCsv(state), 'text/csv; charset=utf-8', {
      'Content-Disposition': `attachment; filename="${filename}"`,
    });
  });
}

import type { RulesResponse } from '@/lib/types';
import { defaultRulesFor, renderRules, rulesNumbers } from '@/lib/rules';
import { getStore } from '@/lib/store';
import { ApiFailure, handle, json } from '@/lib/server/http';
import { sessionIdForJoinCode } from '@/lib/server/join';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ code: string }> };

export async function GET(_req: Request, ctx: Ctx): Promise<Response> {
  return handle(async () => {
    const { code } = await ctx.params;
    const store = getStore();
    const sessionId = await sessionIdForJoinCode(store, code);
    const stored = await store.getSession(sessionId);
    if (!stored) throw new ApiFailure('not_found', 'No game with that code.');
    const state = stored.state;
    const numbers = rulesNumbers(state);
    const body: RulesResponse = {
      sessionName: state.name,
      mode: state.settings.mode ?? 'teams',
      numbers,
      rules: renderRules(state.rulesTemplate ?? defaultRulesFor(state), numbers),
    };
    return json(body);
  });
}

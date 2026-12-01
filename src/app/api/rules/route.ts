import type { RulesResponse } from '@/lib/types';
import { DEFAULT_HOUSE_RULES_TEMPLATE, DEFAULT_RULES_TEMPLATE, renderRules, rulesNumbers } from '@/lib/rules';
import { DEFAULT_SETTINGS, HOUSE_SETTINGS } from '@/lib/engine/defaults';
import { handle, json } from '@/lib/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** `?mode=house` gives the generic house party rules. */
export async function GET(req?: Request): Promise<Response> {
  return handle(async () => {
    const house = req != null && new URL(req.url).searchParams.get('mode') === 'house';
    if (house) {
      const settings = { ...DEFAULT_SETTINGS, ...HOUSE_SETTINGS };
      const numbers = { ...rulesNumbers(null), mode: 'house' as const, discussSeconds: settings.discussSeconds, potTarget: settings.potTarget, eyesDownSeconds: settings.eyesDownSeconds };
      const body: RulesResponse = { sessionName: null, mode: 'house', numbers, rules: renderRules(DEFAULT_HOUSE_RULES_TEMPLATE, numbers) };
      return json(body);
    }
    const numbers = rulesNumbers(null);
    const body: RulesResponse = { sessionName: null, numbers, rules: renderRules(DEFAULT_RULES_TEMPLATE, numbers) };
    return json(body);
  });
}

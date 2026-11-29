import type { RulesResponse } from '@/lib/types';
import { DEFAULT_RULES_TEMPLATE, renderRules, rulesNumbers } from '@/lib/rules';
import { handle, json } from '@/lib/server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(): Promise<Response> {
  return handle(async () => {
    const numbers = rulesNumbers(null);
    const body: RulesResponse = { sessionName: null, numbers, rules: renderRules(DEFAULT_RULES_TEMPLATE, numbers) };
    return json(body);
  });
}

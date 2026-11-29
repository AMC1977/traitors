import type { GameState, HostView, Ms, QuestionSet, Store } from '@/lib/types';
import { hostView } from '@/lib/engine';
import { getStore } from '@/lib/store';

/**
 * Whether any rehearsal session has ended (for the coach checklist). The checklist
 * only exists in setup/published, so other statuses skip the session scan.
 */
export async function rehearsalDoneFor(state: GameState, store: Store = getStore()): Promise<boolean> {
  if (state.status !== 'setup' && state.status !== 'published') return false;
  const all = await store.listSessions();
  return all.some((s) => s.isRehearsal && s.status === 'ended');
}

export async function buildHostView(state: GameState, now: Ms, store: Store = getStore()): Promise<HostView> {
  return hostView(state, now, { rehearsalDone: await rehearsalDoneFor(state, store) });
}

/** Question sets an action may need (load_question_set); starter is always included. */
export function questionSetsMap(starter: QuestionSet, extra: QuestionSet | null): Record<string, QuestionSet> {
  const map: Record<string, QuestionSet> = { [starter.id]: starter };
  if (extra) map[extra.id] = extra;
  return map;
}

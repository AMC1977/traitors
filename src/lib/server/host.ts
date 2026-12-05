import type { GameState, HostView, Ms, QuestionSet } from '@/lib/types';
import { hostView } from '@/lib/engine';
import { schemaMessage, schemaReport } from './schemaStatus';
import { getStore, type ServerStore } from '@/lib/store';

/**
 * Whether any rehearsal has ended (coach checklist). The checklist exists only in
 * setup/published, so other statuses skip the query. Reads summaries, never states.
 */
export async function rehearsalDoneFor(state: GameState, store: ServerStore = getStore()): Promise<boolean> {
  if (state.status !== 'setup' && state.status !== 'published') return false;
  try {
    return await store.hasEndedRehearsal();
  } catch (e) {
    console.error('[api] rehearsal lookup failed:', e instanceof Error ? e.message : e);
    return false;
  }
}

/**
 * Presence lives outside the state (player_tokens.last_seen_at, sessions.screen_seen_at).
 * Returns a copy of `state` with the newer of the two values for each player and the
 * screen, for building the host view only (never saved).
 */
export async function withPresence(state: GameState, store: ServerStore = getStore()): Promise<GameState> {
  let rows: Awaited<ReturnType<ServerStore['listPlayerPresence']>>;
  let meta: Awaited<ReturnType<ServerStore['getSessionMeta']>>;
  try {
    [rows, meta] = await Promise.all([store.listPlayerPresence(state.id), store.getSessionMeta(state.id)]);
  } catch (e) {
    // Presence is decoration: a failed read must not fail a committed action's response.
    console.error('[api] presence read failed:', e instanceof Error ? e.message : e);
    return state;
  }
  const seen = new Map(rows.map((r) => [r.playerId, r.lastSeenAt]));
  const newer = (a: Ms | null, b: Ms | null | undefined): Ms | null => (b != null && (a == null || b > a) ? b : a);
  return {
    ...state,
    players: state.players.map((p) => {
      const ls = newer(p.lastSeenAt, seen.get(p.id));
      return ls === p.lastSeenAt ? p : { ...p, lastSeenAt: ls };
    }),
    screenLastSeenAt: newer(state.screenLastSeenAt, meta?.screenSeenAt),
  };
}

export async function buildHostView(state: GameState, now: Ms, store: ServerStore = getStore()): Promise<HostView> {
  const [merged, rehearsalDone, schema] = await Promise.all([withPresence(state, store), rehearsalDoneFor(state, store), schemaReport(store)]);
  const view = hostView(merged, now, { rehearsalDone });
  // A database behind the code: say so at the top of the coach, before anyone plays.
  const msg = schemaMessage(schema);
  return msg ? { ...view, coach: { ...view.coach, messages: [msg, ...view.coach.messages] } } : view;
}

/** Question sets an action may need (load_question_set); starter is always included. */
export function questionSetsMap(starter: QuestionSet, extra: QuestionSet | null): Record<string, QuestionSet> {
  const map: Record<string, QuestionSet> = { [starter.id]: starter };
  if (extra) map[extra.id] = extra;
  return map;
}

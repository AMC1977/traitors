import type { Actor, GameState, OriginRecord } from '@/lib/types';
import { buildReplay, markReplayed, replayLink, replayProblem, withCreatorOrigin } from '@/lib/engine';
import type { ServerStore } from '@/lib/store';
import { insertNewSession, makeCtx, runSession } from './session';

export interface ReplayRun {
  sessionId: string;
  /** Old player id -> personal link token in the new game. */
  tokens: Record<string, string>;
}

/**
 * Sets up a new game with the same players (from the console, or a house host's phone).
 * Safe to press twice: a finished game leads to one new game, whoever asked first. If that
 * new game has since been deleted, asking again makes another.
 */
export async function replayGame(
  store: ServerStore,
  sessionId: string,
  o: { actor: Actor; origin: OriginRecord; check?: (s: GameState) => string | null },
): Promise<ReplayRun> {
  const { live } = await runSession<undefined>(
    sessionId,
    (s) => {
      const refused = o.check?.(s);
      if (refused) return { ok: false, error: 'not_allowed', message: refused };
      const problem = replayProblem(s);
      return problem ? { ok: false, error: 'wrong_status', message: problem } : { ok: true, state: s, extra: undefined };
    },
    store,
    { persistTo: 'now' },
  );
  const existing = live.replay ?? null;
  if (existing && (await store.getSessionMeta(existing.sessionId))) return { sessionId: existing.sessionId, tokens: existing.tokens };

  let usage = {};
  try {
    usage = await store.getQuestionUsage();
  } catch {
    // No history: the 11 questions just played are left out all the same.
  }
  const now = Date.now();
  const built = buildReplay(live, makeCtx(now, o.actor), { usage });
  const saved = await insertNewSession(withCreatorOrigin(built.state, o.origin), store);
  const link = replayLink(built, saved, now);
  try {
    const { extra: winner } = await runSession(
      sessionId,
      (s, t) => {
        // Someone else got there first (a double tap, or the console and the phone together).
        if (s.replay && s.replay.sessionId !== existing?.sessionId) return { ok: true, state: s, extra: s.replay };
        const r = markReplayed(s, link, makeCtx(t, o.actor));
        return r.ok ? { ok: true, state: r.state, extra: link } : r;
      },
      store,
    );
    if (winner.sessionId !== saved.id) {
      await store.deleteSession(saved.id);
      return { sessionId: winner.sessionId, tokens: winner.tokens };
    }
  } catch (e) {
    // Never leave a new game that nothing leads to.
    await store.deleteSession(saved.id).catch(() => undefined);
    throw e;
  }
  if (saved.status === 'published') {
    // Team party: its questions are locked in, so later games pick others.
    try {
      await store.recordQuestionUsage((saved.playQuestions ?? []).map((q) => q.questionId), now);
    } catch {
      // History is a nicety: a failed write never fails the replay.
    }
  }
  return { sessionId: saved.id, tokens: link.tokens };
}

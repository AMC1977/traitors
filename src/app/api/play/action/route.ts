import type { GameState, PendingInput, PlayerAction, PlayerActionResponse } from '@/lib/types';
import { playerView, validateInput } from '@/lib/engine';
import { ApiFailure, handle, json, readJsonObject } from '@/lib/server/http';
import { isMoved, runSession, settle, withViewRev } from '@/lib/server/session';
import { healRowIfStale, playerExists, resolvePlayerRequest } from '@/lib/server/player';
import { loadInputs, loadStored } from '@/lib/server/stateCache';
import { inputCounted, latestStoredAt } from '@/lib/server/inputCheck';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** The stored inputs plus `input` (append; the engine decides which input of a slot wins). */
function withInput(inputs: PendingInput[], input: PendingInput): PendingInput[] {
  return [...inputs, input];
}

/**
 * Player inputs (answers, votes, picks) never compare-and-swap the session row:
 * validate against the live state at the request's arrival time, append the input
 * and bump inputs_rev (one atomic statement), then confirm it counts before saying so.
 *
 * Why the confirmation: every state write is a CAS on version AND inputs_rev, so each
 * input is ordered either before a write (the write fails and refolds it) or after
 * it. In the second case a host action may already have closed the window, or an
 * input still in flight may have ended it early. Folding the latest stored state with
 * every stored input shows exactly what any later write will do with this input, so
 * a 200 is only ever sent for an input that is counted (or replaced by the same
 * player's later tap).
 */
export async function POST(req: Request): Promise<Response> {
  return handle(async () => {
    const pr = await resolvePlayerRequest(req);
    const body = await readJsonObject(req);
    const action = body.action;
    if (!action || typeof action !== 'object' || typeof (action as { type?: unknown }).type !== 'string') {
      throw new ApiFailure('bad_request', 'Body must be { action: { type, ... } }.');
    }
    const arrivedAt = pr.arrivedAt;
    const loaded = await runSession(
      pr.sessionId,
      (s) => {
        if (!playerExists(s, pr.playerId)) return { ok: false, error: 'unauthorized', message: 'This link is no longer valid.' };
        if (isMoved(s, pr.playerId, pr.deviceId)) {
          return { ok: false, error: 'moved', message: 'This player is now using another device.' };
        }
        return { ok: true, state: s, extra: undefined };
      },
      pr.store,
      { now: arrivedAt, readOnly: true, persist: 'lagging' },
    );
    await healRowIfStale(pr, loaded.state);

    const v = validateInput(loaded.live, pr.playerId, action as PlayerAction, arrivedAt, pr.deviceId);
    if (!v.ok) throw new ApiFailure(v.error, v.message);
    if (v.ignored) {
      // Older than what is already stored for this slot (a late duplicate of an earlier
      // tap): nothing to save. Not an error for the client.
      const res: PlayerActionResponse & { ignored: true } = {
        ok: true,
        ignored: true,
        view: withViewRev(playerView(loaded.live, pr.playerId, arrivedAt), loaded.live, loaded.inputsRev),
      };
      return json(res);
    }

    // Ordering may move a first input later, but never past its window's deadline.
    const saved = await pr.store.submitInput(pr.sessionId, v.input, latestStoredAt(loaded.live, v.input));
    const inputsRev = saved.inputsRev;
    // The store may have moved `at` forward a little to keep inputs in commit order.
    const input: PendingInput = { ...v.input, at: saved.at };

    let live: GameState;
    let viewInputsRev = inputsRev;
    const meta = await pr.store.getSessionMeta(pr.sessionId);
    if (meta && meta.version === loaded.state.version && inputsRev === loaded.inputsRev + 1) {
      // Nothing was written or submitted in between: fold the loaded inputs plus this one.
      live = settle(loaded.state, withInput(loaded.inputs, input), Math.max(arrivedAt, input.at));
    } else {
      // Something interleaved: fold the latest stored state with every stored input.
      const fresh = await loadStored(pr.store, pr.sessionId);
      if (!fresh) throw new ApiFailure('not_found', 'Session not found.');
      const inputs = await loadInputs(pr.store, pr.sessionId, fresh.meta.inputsRev);
      const all = inputs.some((i) => i.playerId === input.playerId && i.at === input.at && i.seq === input.seq && i.key === input.key)
        ? inputs
        : withInput(inputs, input);
      const t = Math.max(Date.now(), arrivedAt, input.at);
      live = settle(fresh.stored.state, all, t);
      viewInputsRev = Math.max(inputsRev, fresh.meta.inputsRev);
    }
    if (!inputCounted(live, input)) {
      throw new ApiFailure('too_late', 'That came in just after this closed, so it did not count.');
    }

    const view = withViewRev(playerView(live, pr.playerId, arrivedAt), live, viewInputsRev);
    const res: PlayerActionResponse = { ok: true, view };
    return json(res);
  });
}

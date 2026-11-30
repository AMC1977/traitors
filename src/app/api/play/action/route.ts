import type { PendingInput, PlayerAction, PlayerActionResponse } from '@/lib/types';
import { playerView, validateInput } from '@/lib/engine';
import { inputWins, slotKey } from '@/lib/store';
import { ApiFailure, handle, json, readJsonObject } from '@/lib/server/http';
import { INPUT_ACK_LIMIT_MS, isMoved, runSession, settle, withViewRev } from '@/lib/server/session';
import { healRowIfStale, playerExists, resolvePlayerRequest } from '@/lib/server/player';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Pending inputs with `input` placed in its slot by the store's upsert rule. */
function withInput(inputs: PendingInput[], input: PendingInput): PendingInput[] {
  const k = slotKey(input);
  const cur = inputs.find((i) => slotKey(i) === k);
  if (cur && !inputWins(input, cur)) return inputs;
  return [...inputs.filter((i) => slotKey(i) !== k), input];
}

/**
 * Player inputs (answers, votes, picks) never compare-and-swap the session row:
 * validate against the live state at the request's arrival time, then upsert the
 * input into its own slot (atomic, latest tap wins) and bump inputs_rev. Every
 * later load folds it into the state (engine applyInputs) before ticking.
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

    const v = validateInput(loaded.live, pr.playerId, action as PlayerAction, arrivedAt);
    if (!v.ok) throw new ApiFailure(v.error, v.message);
    const inputsRev = await pr.store.submitInput(pr.sessionId, v.input);
    if (Date.now() - arrivedAt > INPUT_ACK_LIMIT_MS) {
      // Too slow to be sure a concurrent fold saw it before its window closed: do not acknowledge.
      throw new ApiFailure('conflict', 'The network was too slow to be sure that counted. Please tap again.');
    }

    // Same fold every other viewer will compute (stored state + all pending inputs), so
    // the actor's view and cursor match what the next poll returns.
    const live = settle(loaded.state, withInput(loaded.inputs, v.input), arrivedAt);
    const view = withViewRev(playerView(live, pr.playerId, arrivedAt), live, inputsRev);
    const res: PlayerActionResponse = { ok: true, view };
    return json(res);
  });
}

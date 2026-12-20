import type { Actor, GameState, HostAction, Ms, QuestionSet } from '@/lib/types';
import { applyHostAction, normSealedCode, sealedSetId } from '@/lib/engine';
import type { HostActionOpts } from '@/lib/engine';
import { STARTER_SET } from '@/lib/questions/starter';
import { StoreConfigError, type ServerStore } from '@/lib/store';
import { ApiFailure } from './http';
import { questionSetsMap } from './host';
import { STEP_ACTIONS } from './hostInput';
import { makeCtx, runSession } from './session';
import { loadStored } from './stateCache';

/** After a deadline, how long a host step waits for taps that arrived before it to be saved. */
const HOST_DEADLINE_SETTLE_MS = 1500;
/** Short settle before a host step during a timed step. */
const HOST_STEP_SETTLE_MS = 250;

/** A sealed set by code, or null. A store that was never migrated for sealed sets is a `config` error. */
export async function sealedSetByCode(store: ServerStore, code: string): Promise<QuestionSet | null> {
  try {
    return await store.getSealedSet(code);
  } catch (e) {
    if (e instanceof StoreConfigError) throw new ApiFailure('config', e.message);
    throw e;
  }
}

/**
 * House extras the engine needs for some actions: the sealed set named by a code, and at
 * START the blind-draw history plus the latest copy of the sealed set (TECH_SPEC 17.6).
 */
async function houseOpts(store: ServerStore, sessionId: string, action: HostAction): Promise<{ opts: HostActionOpts; startingHouse: boolean }> {
  const opts: HostActionOpts = {};
  if (action.type === 'set_house_source' && action.kind === 'sealed') {
    const code = normSealedCode(action.code);
    if (code) {
      const set = await sealedSetByCode(store, code);
      if (set) opts.questionSets = { [sealedSetId(code)]: set };
    }
    return { opts, startingHouse: false };
  }
  if (action.type === 'auto_fill_slots') {
    // Team parties: pick questions this console has not played, or played longest ago.
    try {
      opts.questionUsage = await store.getQuestionUsage();
    } catch {
      // No history: auto-fill falls back to bank order.
    }
    return { opts, startingHouse: false };
  }
  if (action.type !== 'start' && action.type !== 'next') return { opts, startingHouse: false };
  const loaded = await loadStored(store, sessionId);
  const s = loaded?.stored.state;
  if (!s || s.settings.mode !== 'house' || s.status !== 'lobby') return { opts, startingHouse: false };
  const src = s.houseSource ?? { kind: 'blind', sealed: null };
  if (src.kind === 'blind') opts.questionUsage = await store.getQuestionUsage();
  if (src.kind === 'sealed' && src.sealed) {
    const set = await sealedSetByCode(store, src.sealed.code);
    if (set) opts.questionSets = { [sealedSetId(src.sealed.code)]: set };
  }
  return { opts, startingHouse: true };
}

export interface HostActionRun {
  live: GameState;
  inputsRev: number;
  now: Ms;
  /** Ignored because the game had already moved past `expectSeq`. */
  stale: boolean;
}

/**
 * Runs a host action on a session, from the console or a house host's phone. Step actions
 * first let taps that arrived before them land, so they count.
 */
export async function executeHostAction(
  store: ServerStore,
  sessionId: string,
  hostAction: HostAction,
  o: {
    actor: Actor;
    arrivedAt: Ms;
    expectSeq?: number | null;
    expectBeat?: number | null;
    extraSet?: QuestionSet | null;
    /** House host phone: the acting player must still be the host. */
    check?: (s: GameState) => string | null;
  },
): Promise<HostActionRun> {
  const { opts: house, startingHouse } = await houseOpts(store, sessionId, hostAction);
  const questionSets = { ...questionSetsMap(STARTER_SET, o.extraSet ?? null), ...(house.questionSets ?? {}) };
  const opts: HostActionOpts = { ...house, questionSets };

  if (STEP_ACTIONS.has(hostAction.type)) {
    const meta = await store.getSessionMeta(sessionId);
    let waitMs = 0;
    if (meta?.wakeAt && meta.wakeAt > 0 && meta.wakeAt <= o.arrivedAt && o.arrivedAt - meta.wakeAt < HOST_DEADLINE_SETTLE_MS) {
      waitMs = HOST_DEADLINE_SETTLE_MS - (o.arrivedAt - meta.wakeAt);
    }
    if (meta?.wakeAt !== null && meta?.wakeAt !== undefined) waitMs = Math.max(waitMs, HOST_STEP_SETTLE_MS);
    if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
  }

  const effectiveAt = Math.max(o.arrivedAt, Date.now());
  const expectSeq = o.expectSeq ?? null;
  const expectBeat = o.expectBeat ?? null;
  const { live, inputsRev, now, extra } = await runSession<boolean>(
    sessionId,
    (s, t) => {
      const refused = o.check?.(s);
      if (refused) return { ok: false, error: 'not_allowed', message: refused };
      if (expectSeq !== null && STEP_ACTIONS.has(hostAction.type)) {
        const seq = s.phase?.seq ?? null;
        const beat = s.phase?.beatIndex ?? null;
        if (seq !== expectSeq || (expectBeat !== null && beat !== expectBeat)) return { ok: true, state: s, extra: true };
      }
      const r = applyHostAction(s, hostAction, makeCtx(t, o.actor), opts);
      return r.ok ? { ok: true, state: r.state, extra: false } : r;
    },
    store,
    { now: effectiveAt, forceSync: true, persistTo: 'now' },
  );

  // A blind draw just happened: remember its questions so the next party gets fresh ones.
  if (startingHouse && !extra && live.status === 'in_game' && !live.isRehearsal && (live.houseSource?.kind ?? 'blind') === 'blind') {
    const ids = (live.playQuestions ?? []).map((q) => q.questionId);
    try {
      await store.recordQuestionUsage(ids, now);
    } catch {
      // History is a nicety: a failed write never fails the start.
    }
  }
  // Team party: once the questions are locked in (published) or played (started), remember
  // them, so the next game's auto-fill picks different ones.
  const teamsLocked = hostAction.type === 'publish' || hostAction.type === 'start' || hostAction.type === 'next';
  if (teamsLocked && !extra && !startingHouse && live.settings.mode !== 'house' && !live.isRehearsal && (live.status === 'published' || live.status === 'in_game')) {
    const ids = (live.playQuestions ?? []).map((q) => q.questionId);
    try {
      await store.recordQuestionUsage(ids, now);
    } catch {
      // History is a nicety: a failed write never fails the action.
    }
  }
  return { live, inputsRev, now, stale: extra };
}

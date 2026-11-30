import type { GameState, PendingInput, StoredSession } from '@/lib/types';
import type { ServerStore, SessionMeta } from '@/lib/store';

/**
 * Per-instance cache of parsed session states keyed by (store, sessionId, version).
 * A load reads only the cheap `version` column; the ~100 KB state is fetched (once,
 * even for concurrent requests) only when the stored version differs from the cached
 * one. Cached states are shared and must be treated as immutable (the engine clones
 * before changing anything).
 */
const MAX_ENTRIES = 64;

interface Entry {
  version: number;
  state: GameState;
}

const caches = new WeakMap<ServerStore, Map<string, Entry>>();
const inflight = new WeakMap<ServerStore, Map<string, Promise<StoredSession | null>>>();

function cacheFor(store: ServerStore): Map<string, Entry> {
  let c = caches.get(store);
  if (!c) caches.set(store, (c = new Map()));
  return c;
}

export function rememberState(store: ServerStore, sessionId: string, version: number, state: GameState): void {
  const c = cacheFor(store);
  c.delete(sessionId);
  c.set(sessionId, { version, state });
  if (c.size > MAX_ENTRIES) c.delete(c.keys().next().value as string);
}

export function forgetState(store: ServerStore, sessionId: string): void {
  cacheFor(store).delete(sessionId);
}

export interface Loaded {
  stored: StoredSession;
  meta: SessionMeta;
}

/** Loads a session, served from the cache when the stored version matches. */
export async function loadStored(store: ServerStore, sessionId: string): Promise<Loaded | null> {
  const meta = await store.getSessionMeta(sessionId);
  if (!meta) return null;
  const hit = cacheFor(store).get(sessionId);
  if (hit && hit.version === meta.version) return { stored: { state: hit.state, version: hit.version }, meta };

  let pending = inflight.get(store);
  if (!pending) inflight.set(store, (pending = new Map()));
  const key = `${sessionId}:${meta.version}`;
  let p = pending.get(key);
  if (!p) {
    p = store
      .getSession(sessionId)
      .then((s) => {
        if (s) rememberState(store, sessionId, s.version, s.state);
        return s;
      })
      .finally(() => pending!.delete(key));
    pending.set(key, p);
  }
  const stored = await p;
  return stored ? { stored, meta } : null;
}

/**
 * Pending inputs, cached per (session, inputsRev). Every submitted input bumps
 * inputsRev in the same statement, so a meta read that shows inputsRev = n means
 * every input counted up to n is committed and the cached list for n is complete.
 * A stale list may still hold folded inputs; folding is idempotent, so that is harmless.
 */
const inputCaches = new WeakMap<ServerStore, Map<string, { inputsRev: number; inputs: PendingInput[] }>>();
const inputInflight = new WeakMap<ServerStore, Map<string, Promise<PendingInput[]>>>();

export async function loadInputs(store: ServerStore, sessionId: string, inputsRev: number): Promise<PendingInput[]> {
  let c = inputCaches.get(store);
  if (!c) inputCaches.set(store, (c = new Map()));
  const hit = c.get(sessionId);
  if (hit && hit.inputsRev === inputsRev) return hit.inputs;
  let pending = inputInflight.get(store);
  if (!pending) inputInflight.set(store, (pending = new Map()));
  const key = `${sessionId}:${inputsRev}`;
  let p = pending.get(key);
  if (!p) {
    const cache = c;
    p = store
      .listInputs(sessionId)
      .then((inputs) => {
        const cur = cache.get(sessionId);
        if (!cur || cur.inputsRev <= inputsRev) {
          cache.delete(sessionId);
          cache.set(sessionId, { inputsRev, inputs });
          if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
        }
        return inputs;
      })
      .finally(() => pending!.delete(key));
    pending.set(key, p);
  }
  return p;
}

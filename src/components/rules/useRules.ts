'use client';

import { useEffect, useState } from 'react';
import type { RulesResponse } from '@/lib/types';

export type RulesState =
  | { status: 'loading' }
  | { status: 'ready'; rules: RulesResponse }
  | { status: 'error' };

const cache = new Map<string, RulesResponse>();

async function fetchRules(code: string | null): Promise<RulesResponse> {
  const url = code ? `/api/rules/${encodeURIComponent(code.toUpperCase())}` : '/api/rules';
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    // Unknown code: fall back to the generic rules.
    if (code && res.status === 404) return fetchRules(null);
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) as RulesResponse;
}

/** Fetch the rendered rules once (per code) from the API. `enabled` false = do not fetch yet. */
export function useRules(code: string | null, enabled = true): RulesState {
  const key = code ? code.toUpperCase() : '';
  const [state, setState] = useState<RulesState>(() => {
    const hit = cache.get(key);
    return hit ? { status: 'ready', rules: hit } : { status: 'loading' };
  });
  useEffect(() => {
    if (!enabled) return;
    const hit = cache.get(key);
    if (hit) {
      setState({ status: 'ready', rules: hit });
      return;
    }
    let cancelled = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = () => {
      fetchRules(key || null)
        .then((rules) => {
          cache.set(key, rules);
          if (!cancelled) setState({ status: 'ready', rules });
        })
        .catch(() => {
          if (cancelled) return;
          attempt++;
          if (attempt >= 3) setState({ status: 'error' });
          timer = setTimeout(run, Math.min(2000 * attempt, 6000));
        });
    };
    setState({ status: 'loading' });
    run();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [key, enabled]);
  return state;
}

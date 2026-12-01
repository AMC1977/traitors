'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiError } from '@/lib/types';
import { Poller, type PollSnapshot } from './pollCore';

export interface PollResult<T> {
  data: T | null;
  error: ApiError | null;
  online: boolean;
  moved: boolean;
  serverOffsetMs: number;
  refresh: () => void;
  replace: (view: T) => void;
}

const INITIAL: PollSnapshot<never> = { data: null, error: null, online: true, moved: false, serverOffsetMs: 0 };

/**
 * Poll a view endpoint every second with ?since=<rev> (TECH_SPEC 7.3).
 * url null = paused. refresh() polls now and clears the moved flag.
 */
export function usePoll<T extends { rev: number; serverNow: number }>(
  url: string | null,
  options?: { intervalMs?: number; headers?: Record<string, string>; since?: boolean },
): PollResult<T> {
  const [snap, setSnap] = useState<PollSnapshot<T>>(INITIAL);
  const pollerRef = useRef<Poller<T> | null>(null);
  const headersKey = JSON.stringify(options?.headers ?? {});
  const intervalMs = options?.intervalMs;
  const since = options?.since ?? true;

  useEffect(() => {
    if (!url) {
      pollerRef.current = null;
      return;
    }
    const poller = new Poller<T>({
      url,
      headers: JSON.parse(headersKey) as Record<string, string>,
      intervalMs,
      since,
      onChange: setSnap,
    });
    pollerRef.current = poller;
    setSnap(INITIAL);
    poller.start();
    const wake = () => {
      if (document.visibilityState === 'visible') poller.pollNow();
    };
    const onOnline = () => poller.pollNow();
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', onOnline);
    window.addEventListener('focus', onOnline);
    window.addEventListener('pageshow', onOnline);
    return () => {
      poller.stop();
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('focus', onOnline);
      window.removeEventListener('pageshow', onOnline);
      if (pollerRef.current === poller) pollerRef.current = null;
    };
  }, [url, headersKey, intervalMs, since]);

  const refresh = useCallback(() => pollerRef.current?.resume(), []);
  const replace = useCallback((view: T) => {
    if (pollerRef.current) pollerRef.current.replace(view);
    else setSnap((s) => ({ ...s, data: view, error: null, moved: false }));
  }, []);

  return { ...snap, refresh, replace };
}

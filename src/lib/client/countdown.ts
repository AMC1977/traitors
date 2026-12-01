import { useEffect, useState } from 'react';
import type { PhaseTimer } from '@/lib/types';

/**
 * Server clock offset from one request: serverNow minus the midpoint of the
 * request's send and receive times on the client clock.
 * serverTime ~= Date.now() + offset.
 */
export function estimateOffset(serverNow: number, sentAt: number, receivedAt: number): number {
  return serverNow - (sentAt + receivedAt) / 2;
}

/**
 * Keeps the offset sample with the smallest round trip among the last
 * `size` samples (smaller round trip = tighter bound on the true offset).
 */
export class OffsetEstimator {
  private samples: { offset: number; rtt: number }[] = [];
  constructor(private readonly size = 10) {}

  add(serverNow: number, sentAt: number, receivedAt: number): number {
    const rtt = Math.max(0, receivedAt - sentAt);
    this.samples.push({ offset: estimateOffset(serverNow, sentAt, receivedAt), rtt });
    if (this.samples.length > this.size) this.samples.shift();
    return this.value;
  }

  get value(): number {
    if (this.samples.length === 0) return 0;
    let best = this.samples[0];
    for (const s of this.samples) if (s.rtt < best.rtt) best = s;
    return best.offset;
  }

  get count(): number {
    return this.samples.length;
  }
}

/**
 * Milliseconds left on a timer, on the server clock.
 * null = untimed (or no timer). Paused = frozen remaining. Waiting for host = 0.
 */
export function remainingMs(timer: PhaseTimer | null, serverOffsetMs: number, clientNow: number = Date.now()): number | null {
  if (!timer) return null;
  if (timer.paused) {
    if (timer.remainingMsAtPause != null) return Math.max(0, timer.remainingMsAtPause);
    return timer.endsAt == null ? null : 0;
  }
  if (timer.waitingForHost) return 0;
  if (timer.endsAt == null) return null;
  return Math.max(0, timer.endsAt - (clientNow + serverOffsetMs));
}

/** "1:05", "0:09", "" for null. Rounds up so 0:00 shows only when time is up. */
export function formatClock(ms: number | null): string {
  if (ms == null || !Number.isFinite(ms)) return '';
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

/** Remaining ms, re-rendering every `tickMs` (default 250). */
export function useCountdown(timer: PhaseTimer | null, serverOffsetMs: number, tickMs: number = 250): number | null {
  const [, setTick] = useState(0);
  const live = timer != null && !timer.paused && !timer.waitingForHost && timer.endsAt != null;
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setTick((t) => (t + 1) % 1_000_000), tickMs);
    return () => clearInterval(id);
  }, [live, tickMs]);
  return remainingMs(timer, serverOffsetMs);
}

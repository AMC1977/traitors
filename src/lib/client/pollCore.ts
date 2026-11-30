/**
 * Framework-free polling engine behind usePoll (TECH_SPEC 7.3). Kept separate
 * so the schedule can be tested in node with fake timers.
 */
import type { ApiError } from '@/lib/types';
import { OffsetEstimator } from './countdown';

export const POLL_INTERVAL_MS = 1000;
/** Abort a request that has not answered after this long (counts as a failure). */
export const REQUEST_TIMEOUT_MS = 5000;
/** Offline after this long without a successful response. */
export const OFFLINE_AFTER_MS = 4000;
/** Offline after this many consecutive failures. */
export const OFFLINE_AFTER_FAILURES = 2;

/** Delay before the next poll: interval after success; 1 s after the first failure, then 2 s (cap). */
export function retryDelayMs(consecutiveFailures: number, intervalMs: number = POLL_INTERVAL_MS): number {
  if (consecutiveFailures <= 0) return intervalMs;
  if (consecutiveFailures === 1) return 1000;
  return 2000;
}

/** Online unless 2 consecutive failures, or 4 s since the last success (or since start). */
export function computeOnline(consecutiveFailures: number, lastSuccessAt: number, now: number): boolean {
  if (consecutiveFailures >= OFFLINE_AFTER_FAILURES) return false;
  return now - lastSuccessAt <= OFFLINE_AFTER_MS;
}

export function withSince(url: string, rev: number | null): string {
  if (rev == null) return url;
  return `${url}${url.includes('?') ? '&' : '?'}since=${rev}`;
}

export type PollBody<T> =
  | { kind: 'view'; view: T }
  | { kind: 'unchanged'; rev: number; serverNow: number }
  | { kind: 'moved'; serverNow: number };

export function classifyPollBody<T>(body: unknown): PollBody<T> | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (b.movedToAnotherDevice === true) return { kind: 'moved', serverNow: Number(b.serverNow) };
  if (b.unchanged === true) return { kind: 'unchanged', rev: Number(b.rev), serverNow: Number(b.serverNow) };
  if (typeof b.rev === 'number' && typeof b.serverNow === 'number') return { kind: 'view', view: body as T };
  return null;
}

export interface PollSnapshot<T> {
  data: T | null;
  error: ApiError | null;
  online: boolean;
  moved: boolean;
  serverOffsetMs: number;
}

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export interface PollerOptions<T> {
  url: string;
  headers?: Record<string, string>;
  intervalMs?: number;
  since?: boolean;
  onChange: (snap: PollSnapshot<T>) => void;
  fetchFn?: FetchFn;
}

function isApiError(x: unknown): x is ApiError {
  return !!x && typeof x === 'object' && typeof (x as ApiError).error === 'string';
}

export class Poller<T extends { rev: number; serverNow: number }> {
  private snap: PollSnapshot<T> = { data: null, error: null, online: true, moved: false, serverOffsetMs: 0 };
  private offsets = new OffsetEstimator(10);
  private rev: number | null = null;
  private failures = 0;
  private lastSuccessAt = Date.now();
  private inFlight = false;
  private queued = false;
  private stopped = true;
  private gen = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private readonly intervalMs: number;
  private readonly since: boolean;
  private readonly fetchFn: FetchFn;

  constructor(private readonly opts: PollerOptions<T>) {
    this.intervalMs = opts.intervalMs ?? POLL_INTERVAL_MS;
    this.since = opts.since ?? true;
    this.fetchFn = opts.fetchFn ?? ((u, i) => fetch(u, i));
  }

  get snapshot(): PollSnapshot<T> {
    return this.snap;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.gen++;
    this.lastSuccessAt = Date.now();
    this.watchdog = setInterval(() => this.checkOnline(), 1000);
    this.pollNow();
  }

  stop(): void {
    this.stopped = true;
    this.gen++;
    this.inFlight = false;
    this.queued = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.watchdog) clearInterval(this.watchdog);
    this.watchdog = null;
  }

  /** Poll immediately (or right after the request in flight). */
  pollNow(): void {
    if (this.stopped) return;
    if (this.inFlight) {
      this.queued = true;
      return;
    }
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    void this.doPoll();
  }

  /** Clear the moved flag (after a re-claim) and poll now. */
  resume(): void {
    if (this.snap.moved) this.emit({ moved: false });
    this.pollNow();
  }

  /** Install a full view returned by a POST. */
  replace(view: T): void {
    if (this.snap.data && view.rev < this.snap.data.rev) return; // older than what we show
    this.rev = view.rev;
    this.failures = 0;
    this.lastSuccessAt = Date.now();
    if (!this.stopped && this.inFlight) {
      // A poll sent before this POST may carry older state (or a stale "moved"): drop it.
      this.gen++;
      this.inFlight = false;
      this.queued = false;
    }
    this.emit({ data: view, error: null, online: true, moved: false });
    if (!this.stopped) this.schedule();
  }

  private emit(patch: Partial<PollSnapshot<T>>): void {
    this.snap = { ...this.snap, ...patch };
    this.opts.onChange(this.snap);
  }

  private checkOnline(): void {
    if (this.stopped || this.snap.moved) return;
    const online = computeOnline(this.failures, this.lastSuccessAt, Date.now());
    if (online !== this.snap.online) this.emit({ online });
  }

  private schedule(): void {
    if (this.stopped || this.snap.moved) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.doPoll();
    }, retryDelayMs(this.failures, this.intervalMs));
  }

  private async doPoll(): Promise<void> {
    const gen = this.gen;
    this.inFlight = true;
    const url = this.since ? withSince(this.opts.url, this.rev) : this.opts.url;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const abortTimer = setTimeout(() => controller?.abort(), REQUEST_TIMEOUT_MS);
    const sentAt = Date.now();
    let ok = false;
    let patch: Partial<PollSnapshot<T>> = {};
    try {
      const res = await this.fetchFn(url, {
        method: 'GET',
        headers: this.opts.headers,
        cache: 'no-store',
        signal: controller?.signal,
      });
      const receivedAt = Date.now();
      const body: unknown = await res.json().catch(() => null);
      if (gen !== this.gen) return;
      if (res.status >= 500 || body == null) {
        patch = { error: isApiError(body) ? body : this.snap.error };
      } else if (!res.ok) {
        ok = true;
        patch = { error: isApiError(body) ? body : { error: 'server_error', message: `HTTP ${res.status}` } };
      } else {
        const c = classifyPollBody<T>(body);
        if (c) {
          ok = true;
          if (Number.isFinite(c.kind === 'view' ? c.view.serverNow : c.serverNow)) {
            const serverNow = c.kind === 'view' ? c.view.serverNow : c.serverNow;
            patch.serverOffsetMs = this.offsets.add(serverNow, sentAt, receivedAt);
          }
          patch.error = null;
          if (c.kind === 'moved') patch.moved = true;
          else if (c.kind === 'view') {
            // rev only moves forward; an older view (e.g. overtaken by a POST) is ignored.
            if (!this.snap.data || c.view.rev >= this.snap.data.rev) {
              this.rev = c.view.rev;
              patch.data = c.view;
            }
            patch.moved = false;
          } else {
            patch.moved = false;
          }
        }
      }
    } catch {
      // network failure or abort
    } finally {
      clearTimeout(abortTimer);
    }
    if (gen !== this.gen) return;
    this.inFlight = false;
    if (ok) {
      this.failures = 0;
      this.lastSuccessAt = Date.now();
    } else {
      this.failures++;
    }
    patch.online = computeOnline(this.failures, this.lastSuccessAt, Date.now());
    this.emit(patch);
    if (this.snap.moved) return;
    if (this.queued) {
      this.queued = false;
      void this.doPoll();
      return;
    }
    this.schedule();
  }
}
